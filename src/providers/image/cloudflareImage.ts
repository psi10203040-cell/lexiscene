import {
  ProviderAuthError,
  ProviderRequestError,
  type BinaryMediaResult,
  type ConnectionTestResult,
  type FetchLike,
  type ImageGenerationRequest,
  type ImageProvider,
} from '../types';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i] ?? 0;
    const b2 = bytes[i + 1] ?? 0;
    const b3 = bytes[i + 2] ?? 0;
    const triplet = (b1 << 16) | (b2 << 8) | b3;
    output += chars[(triplet >> 18) & 0x3f];
    output += chars[(triplet >> 12) & 0x3f];
    output += i + 1 < bytes.length ? chars[(triplet >> 6) & 0x3f] : '=';
    output += i + 2 < bytes.length ? chars[triplet & 0x3f] : '=';
  }
  return output;
}

function detectImageMimeFromBase64(base64: string): string {
  if (base64.startsWith('iVBOR')) return 'image/png';
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}

export class CloudflareImageProvider implements ImageProvider {
  readonly id = 'cloudflare_image' as const;
  readonly model: string;
  private readonly accountId: string;
  private readonly apiToken: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: {
    accountId: string;
    apiToken: string;
    model?: string;
    fetchImpl?: FetchLike;
  }) {
    this.accountId = options.accountId.trim();
    this.apiToken = options.apiToken.trim();
    this.model = options.model?.trim() || '@cf/black-forest-labs/flux-1-schnell';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generateImage(request: ImageGenerationRequest): Promise<BinaryMediaResult> {
    if (!this.accountId) {
      throw new ProviderAuthError(
        this.id,
        'Cloudflare Account ID가 설정되어 있지 않습니다. 설정 탭에서 입력해 주세요.',
      );
    }
    if (!this.apiToken) {
      throw new ProviderAuthError(
        this.id,
        'Cloudflare Workers AI API 토큰이 설정되어 있지 않습니다. 설정 탭에서 입력해 주세요.',
      );
    }

    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
      this.accountId,
    )}/ai/run/${this.model}`;

    const isFlux = this.model.toLowerCase().includes('flux');
    const prompt = `${request.prompt.trim()}. Clean vivid illustration, no embedded text or watermarks.`;
    const dimensions =
      request.aspectRatio === '16:9'
        ? { width: 1024, height: 576 }
        : request.aspectRatio === '4:3'
          ? { width: 1024, height: 768 }
          : { width: 768, height: 768 };

    const bodyPayload: Record<string, unknown> = isFlux
      ? { prompt, steps: 4 }
      : { prompt, ...dimensions };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 50_000);

    let response: Response;
    try {
      response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderRequestError(
          this.id,
          'Cloudflare 이미지 생성 시간이 초과되었습니다(50초). 잠시 후 다시 시도해 주세요.',
        );
      }
      throw err;
    }

    const contentType = response.headers.get('content-type') ?? '';

    try {
      if (!response.ok) {
        const errText = await response.text();
        if (response.status === 401 || response.status === 403) {
          throw new ProviderAuthError(
            this.id,
            `Cloudflare 인증 오류 (${response.status}): Account ID와 Workers AI 토큰 권한을 확인해 주세요.`,
          );
        }
        throw new ProviderRequestError(
          this.id,
          `Cloudflare Workers AI 이미지 생성 실패 (${response.status}): ${errText.slice(0, 220)}`,
          response.status,
        );
      }

      // Some models (e.g. SDXL) return raw binary PNG/JPEG directly
      if (contentType.startsWith('image/')) {
        const buffer = await response.arrayBuffer();
        return {
          base64: arrayBufferToBase64(buffer),
          mimeType: contentType.split(';')[0].trim(),
        };
      }

      // FLUX models return JSON envelope: { success: true, result: { image: "<base64>" } }
      const json = (await response.json()) as {
        success?: boolean;
        errors?: Array<{ message?: string }>;
        result?: { image?: string };
      };
      const b64 = json.result?.image;
      if (!b64) {
        const msg = json.errors?.[0]?.message || 'Cloudflare 응답에서 result.image 데이터를 찾지 못했습니다.';
        throw new ProviderRequestError(this.id, msg);
      }

      return {
        base64: b64,
        mimeType: detectImageMimeFromBase64(b64),
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderRequestError(
          this.id,
          'Cloudflare 이미지 수신 시간이 초과되었습니다(50초). 잠시 후 다시 시도해 주세요.',
        );
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const res = await this.generateImage({
        prompt: 'A minimalist sunny window with a small green plant on a wooden sill',
        aspectRatio: '1:1',
      });
      return {
        ok: res.base64.length > 0,
        latencyMs: Date.now() - started,
        detail: `Cloudflare Workers AI (${this.model}) 이미지 생성 성공`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
