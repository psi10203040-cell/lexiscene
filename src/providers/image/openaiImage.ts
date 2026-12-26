import {
  buildOpenAiBearerHeader,
  OPENAI_RESPONSES_ENDPOINT,
  parseResponsesBody,
  type OpenAiAuth,
} from '../llm/openai';
import {
  ProviderAuthError,
  ProviderRequestError,
  type BinaryMediaResult,
  type ConnectionTestResult,
  type FetchLike,
  type ImageGenerationRequest,
  type ImageProvider,
} from '../types';

const OPENAI_IMAGES_ENDPOINT = 'https://api.openai.com/v1/images/generations';

export class OpenAiImageProvider implements ImageProvider {
  readonly id = 'openai_image' as const;
  readonly model: string;
  private readonly auth: OpenAiAuth;
  private readonly responsesModel: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: {
    auth?: OpenAiAuth;
    apiKey?: string;
    model?: string;
    responsesModel?: string;
    fetchImpl?: FetchLike;
  }) {
    this.auth = options.auth ?? { mode: 'api_key', apiKey: options.apiKey ?? '' };
    this.model = options.model?.trim() || 'gpt-image-2.6-flare';
    this.responsesModel = options.responsesModel?.trim() || 'gpt-6.2-sol';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generateImage(request: ImageGenerationRequest): Promise<BinaryMediaResult> {
    const authHeader = buildOpenAiBearerHeader(this.auth, this.id);
    const size =
      request.aspectRatio === '16:9' || request.aspectRatio === '4:3'
        ? '1536x1024'
        : '1024x1024';
    const prompt = `${request.prompt.trim()}. Clean vivid illustration, no embedded text or watermarks.`;

    // ChatGPT OAuth Plan Sharing runs through the unified /v1/responses image_generation tool
    if (this.auth.mode === 'oauth') {
      const response = await this.fetchImpl(OPENAI_RESPONSES_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          model: this.responsesModel,
          input: [{ role: 'user', content: `Generate an image: ${prompt}` }],
          store: false,
          stream: true,
          tools: [
            {
              type: 'image_generation',
              model: this.model,
              output_format: 'png',
              size,
            },
          ],
          tool_choice: { type: 'image_generation' },
        }),
      });

      const rawText = await response.text();
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new ProviderAuthError(
            this.id,
            `ChatGPT OAuth 이미지 권한 오류 (${response.status})`,
          );
        }
        throw new ProviderRequestError(
          this.id,
          `ChatGPT OAuth 이미지 생성 실패 (${response.status}): ${rawText.slice(0, 220)}`,
          response.status,
        );
      }

      const contentType = response.headers.get('content-type') ?? '';
      const { payload } = parseResponsesBody(rawText, contentType);
      const imageCall = payload?.output?.find(
        (item) => item.type === 'image_generation_call' && typeof item.result === 'string',
      );
      if (!imageCall?.result) {
        throw new ProviderRequestError(
          this.id,
          'Responses API 응답에서 image_generation_call 결과를 찾지 못했습니다.',
        );
      }

      return {
        base64: imageCall.result,
        mimeType: 'image/png',
      };
    }

    // Standard API Key mode uses /v1/images/generations directly
    const response = await this.fetchImpl(OPENAI_IMAGES_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({
        model: this.model,
        prompt,
        size,
      }),
    });

    const rawText = await response.text();
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ProviderAuthError(this.id, `OpenAI 이미지 인증 오류 (${response.status})`);
      }
      throw new ProviderRequestError(
        this.id,
        `OpenAI 이미지 생성 실패 (${response.status}): ${rawText.slice(0, 200)}`,
        response.status,
      );
    }

    const json = JSON.parse(rawText) as { data?: Array<{ b64_json?: string }> };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) {
      throw new ProviderRequestError(this.id, 'OpenAI 이미지 응답에 b64_json 데이터가 없습니다.');
    }

    return {
      base64: b64,
      mimeType: 'image/png',
    };
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const result = await this.generateImage({
        prompt: 'A minimalist sunny window with a small green plant',
        aspectRatio: '1:1',
      });
      return {
        ok: result.base64.length > 0,
        latencyMs: Date.now() - started,
        detail:
          this.auth.mode === 'oauth'
            ? `ChatGPT 구독 OAuth 이미지 생성 성공`
            : `${this.model} 이미지 생성 성공`,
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
