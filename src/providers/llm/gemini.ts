import { z } from 'zod';
import {
  ProviderAuthError,
  ProviderRequestError,
  type ConnectionTestResult,
  type FetchLike,
  type LLMProvider,
  type StructuredGenerationRequest,
} from '../types';

export const GEMINI_INTERACTIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/interactions';
export const GEMINI_API_REVISION = '2026-05-20';

export type GeminiAuth =
  | { mode: 'api_key'; apiKey: string }
  | { mode: 'oauth'; accessToken: string };

export function buildGeminiHeaders(auth: GeminiAuth): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Api-Revision': GEMINI_API_REVISION,
  };
  if (auth.mode === 'api_key') {
    if (!auth.apiKey.trim()) {
      throw new ProviderAuthError('gemini', 'Gemini API 키가 설정되어 있지 않습니다.');
    }
    headers['x-goog-api-key'] = auth.apiKey.trim();
  } else {
    if (!auth.accessToken.trim()) {
      throw new ProviderAuthError('gemini', 'Google OAuth 액세스 토큰이 없습니다. 다시 로그인해 주세요.');
    }
    headers.Authorization = `Bearer ${auth.accessToken.trim()}`;
  }
  return headers;
}

interface InteractionContentBlock {
  type?: string;
  text?: string;
  data?: string;
  mime_type?: string;
}

interface InteractionResponse {
  output_text?: string;
  output_image?: { data?: string; mime_type?: string };
  output_audio?: { data?: string; mime_type?: string };
  steps?: Array<{
    type?: string;
    content?: InteractionContentBlock[];
  }>;
  outputs?: InteractionContentBlock[];
  error?: { message?: string };
}

export function extractInteractionBlock(
  payload: InteractionResponse,
  kind: 'text' | 'image' | 'audio',
): InteractionContentBlock | null {
  if (kind === 'text' && typeof payload.output_text === 'string' && payload.output_text.length > 0) {
    return { type: 'text', text: payload.output_text };
  }
  if (kind === 'image' && payload.output_image?.data) {
    return {
      type: 'image',
      data: payload.output_image.data,
      mime_type: payload.output_image.mime_type ?? 'image/png',
    };
  }
  if (kind === 'audio' && payload.output_audio?.data) {
    return {
      type: 'audio',
      data: payload.output_audio.data,
      mime_type: payload.output_audio.mime_type ?? 'audio/wav',
    };
  }

  const matchedBlocks: InteractionContentBlock[] = [];

  if (Array.isArray(payload.steps)) {
    for (const step of payload.steps) {
      if (step.type && step.type !== 'model_output') continue;
      if (!Array.isArray(step.content)) continue;
      for (const block of step.content) {
        if (block.type === kind) {
          matchedBlocks.push(block);
        }
      }
    }
  }

  if (matchedBlocks.length === 0 && Array.isArray(payload.outputs)) {
    for (const block of payload.outputs) {
      if (block.type === kind) {
        matchedBlocks.push(block);
      }
    }
  }

  return matchedBlocks.length > 0 ? matchedBlocks[matchedBlocks.length - 1] : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function postGeminiInteraction(
  auth: GeminiAuth,
  body: Record<string, unknown>,
  fetchImpl: FetchLike = fetch,
  providerLabel = 'gemini',
  maxRetries = 2,
): Promise<InteractionResponse> {
  const headers = buildGeminiHeaders(auth);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 50_000);
    let response: Response;
    let rawText: string;
    try {
      response = await fetchImpl(GEMINI_INTERACTIONS_ENDPOINT, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      rawText = await response.text();
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderRequestError(
          providerLabel,
          'Gemini 응답 시간이 초과되었습니다(50초). 잠시 후 다시 시도해 주세요.',
        );
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }

    // Auto-retry transient 503 (high demand) / 429 (rate limit) spikes
    if ((response.status === 503 || response.status === 429) && attempt < maxRetries) {
      await sleep(1100 * (attempt + 1));
      continue;
    }

    let json: InteractionResponse;
    try {
      json = rawText ? (JSON.parse(rawText) as InteractionResponse) : {};
    } catch {
      throw new ProviderRequestError(
        providerLabel,
        `Gemini 응답 JSON 파싱 실패 (HTTP ${response.status}): ${rawText.slice(0, 200)}`,
        response.status,
      );
    }

    if (!response.ok) {
      const errMsg = json.error?.message || rawText.slice(0, 240);
      if (response.status === 401 || response.status === 403) {
        throw new ProviderAuthError(providerLabel, `인증 오류 (${response.status}): ${errMsg}`);
      }
      throw new ProviderRequestError(
        providerLabel,
        `요청 실패 (${response.status}): ${errMsg}`,
        response.status,
      );
    }

    return json;
  }

  throw new ProviderRequestError(providerLabel, 'Gemini 요청 재시도 한도를 초과했습니다.');
}

export class GeminiLLMProvider implements LLMProvider {
  readonly id: 'gemini_api' | 'gemini_oauth';
  readonly model: string;
  private readonly auth: GeminiAuth;
  private readonly fetchImpl: FetchLike;

  constructor(options: { auth: GeminiAuth; model?: string; fetchImpl?: FetchLike }) {
    this.auth = options.auth;
    this.id = options.auth.mode === 'oauth' ? 'gemini_oauth' : 'gemini_api';
    this.model = options.model?.trim() || 'gemini-3.8-flash';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T> {
    const payload = await postGeminiInteraction(
      this.auth,
      {
        model: this.model,
        system_instruction: request.systemInstruction,
        input: request.prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: request.jsonSchema,
        },
        ...(request.temperature !== undefined
          ? { generation_config: { temperature: request.temperature } }
          : {}),
      },
      this.fetchImpl,
      this.id,
    );

    const textBlock = extractInteractionBlock(payload, 'text');
    if (!textBlock?.text) {
      throw new ProviderRequestError(this.id, 'Gemini 응답에 텍스트 출력이 비어 있습니다.');
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(textBlock.text);
    } catch {
      throw new ProviderRequestError(
        this.id,
        `구조화 JSON 파싱 실패: ${textBlock.text.slice(0, 200)}`,
      );
    }

    return request.schema.parse(parsedJson);
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const result = await this.generateStructured({
        systemInstruction: 'Return strict JSON.',
        prompt: 'Respond with {"status":"ok"}.',
        jsonSchema: {
          type: 'object',
          properties: { status: { type: 'string' } },
          required: ['status'],
        },
        schema: z.object({ status: z.string() }),
      });
      return {
        ok: result.status.toLowerCase() === 'ok',
        latencyMs: Date.now() - started,
        detail: `${this.model} 연결 성공`,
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
