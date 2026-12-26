import {
  extractInteractionBlock,
  postGeminiInteraction,
  type GeminiAuth,
} from '../llm/gemini';
import {
  ProviderRequestError,
  type BinaryMediaResult,
  type ConnectionTestResult,
  type FetchLike,
  type ImageGenerationRequest,
  type ImageProvider,
} from '../types';

export class GeminiImageProvider implements ImageProvider {
  readonly id = 'gemini_image' as const;
  readonly model: string;
  private readonly auth: GeminiAuth;
  private readonly fetchImpl: FetchLike;

  constructor(options: { auth: GeminiAuth; model?: string; fetchImpl?: FetchLike }) {
    this.auth = options.auth;
    this.model = options.model?.trim() || 'gemini-nano-banana-2.1';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generateImage(request: ImageGenerationRequest): Promise<BinaryMediaResult> {
    const aspectHint = request.aspectRatio ? ` Aspect ratio: ${request.aspectRatio}.` : '';
    const prompt = `${request.prompt.trim()}.${aspectHint} Clean vivid illustration, no embedded text or watermarks.`;

    const payload = await postGeminiInteraction(
      this.auth,
      {
        model: this.model,
        input: [{ type: 'text', text: prompt }],
      },
      this.fetchImpl,
      this.id,
    );

    const imageBlock = extractInteractionBlock(payload, 'image');
    if (!imageBlock?.data) {
      throw new ProviderRequestError(this.id, 'Gemini 이미지 응답에서 이미지 데이터를 찾지 못했습니다.');
    }

    return {
      base64: imageBlock.data,
      mimeType: imageBlock.mime_type || 'image/png',
    };
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const result = await this.generateImage({
        prompt: 'A minimalist sunny window with a small green plant on a wooden sill',
        aspectRatio: '1:1',
      });
      return {
        ok: result.base64.length > 0,
        latencyMs: Date.now() - started,
        detail: `${this.model} 이미지 생성 성공 (${result.mimeType})`,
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
