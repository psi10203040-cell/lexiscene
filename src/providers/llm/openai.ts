import { z } from 'zod';
import {
  ProviderAuthError,
  ProviderRequestError,
  type ConnectionTestResult,
  type FetchLike,
  type LLMProvider,
  type StructuredGenerationRequest,
} from '../types';

export const OPENAI_RESPONSES_ENDPOINT = 'https://api.openai.com/v1/responses';

export type OpenAiAuth =
  | { mode: 'api_key'; apiKey: string }
  | { mode: 'oauth'; accessToken: string };

export function buildOpenAiBearerHeader(auth: OpenAiAuth, providerLabel: string): string {
  const token = auth.mode === 'api_key' ? auth.apiKey.trim() : auth.accessToken.trim();
  if (!token) {
    throw new ProviderAuthError(
      providerLabel,
      auth.mode === 'oauth'
        ? 'ChatGPT OAuth 로그인이 필요합니다. 설정에서 토큰을 적용해 주세요.'
        : 'OpenAI API 키가 설정되어 있지 않습니다.',
    );
  }
  return `Bearer ${token}`;
}

interface ResponsesApiOutputItem {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
  result?: string;
}

export interface OpenAiResponsesPayload {
  output_text?: string;
  output?: ResponsesApiOutputItem[];
  error?: { message?: string };
}

export function extractResponsesOutputText(data: OpenAiResponsesPayload): string | null {
  if (typeof data.output_text === 'string' && data.output_text.trim().length > 0) {
    return data.output_text;
  }
  if (Array.isArray(data.output)) {
    for (const item of data.output) {
      if (!Array.isArray(item.content)) continue;
      for (const block of item.content) {
        if ((block.type === 'output_text' || block.type === 'text') && typeof block.text === 'string') {
          return block.text;
        }
      }
    }
  }
  return null;
}

/**
 * Parses OpenAI Responses API output whether returned as plain JSON or Server-Sent Events (SSE).
 * ChatGPT subscription OAuth (`chatgpt.tokens.use.direct`) requires `stream: true`.
 */
export function parseResponsesBody(
  rawText: string,
  contentType: string,
): { text: string | null; payload: OpenAiResponsesPayload | null } {
  const trimmed = rawText.trim();
  const isSse =
    contentType.includes('text/event-stream') ||
    trimmed.startsWith('event:') ||
    trimmed.startsWith('data:');

  if (!isSse) {
    const json = JSON.parse(trimmed) as OpenAiResponsesPayload;
    return { text: extractResponsesOutputText(json), payload: json };
  }

  let deltaAccumulator = '';
  let completedPayload: OpenAiResponsesPayload | null = null;
  let errorMessage: string | null = null;

  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    if (!line.startsWith('data:')) continue;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') continue;

    try {
      const evt = JSON.parse(dataStr) as {
        type?: string;
        delta?: string;
        text?: string;
        response?: OpenAiResponsesPayload;
        error?: { message?: string };
      };

      if (evt.type === 'response.output_text.delta' && typeof evt.delta === 'string') {
        deltaAccumulator += evt.delta;
      } else if (evt.type === 'response.output_text.done' && typeof evt.text === 'string') {
        if (!deltaAccumulator) deltaAccumulator = evt.text;
      } else if (evt.type === 'response.completed' && evt.response) {
        completedPayload = evt.response;
      } else if ((evt.type === 'error' || evt.type === 'response.failed') && evt.error?.message) {
        errorMessage = evt.error.message;
      }
    } catch {
      // Ignore partial or non-JSON comment frames
    }
  }

  if (errorMessage) {
    throw new Error(errorMessage);
  }

  const fromCompleted = completedPayload ? extractResponsesOutputText(completedPayload) : null;
  const text = (fromCompleted && fromCompleted.trim()) || deltaAccumulator.trim() || null;
  return { text, payload: completedPayload };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function supportsLowReasoningEffort(model: string): boolean {
  const lower = model.toLowerCase();
  return (
    lower.startsWith('gpt-6') ||
    lower.startsWith('gpt-5') ||
    lower.startsWith('o3') ||
    lower.startsWith('o4')
  );
}

export class OpenAiLLMProvider implements LLMProvider {
  readonly id: 'openai_api' | 'openai_oauth';
  readonly model: string;
  private readonly auth: OpenAiAuth;
  private readonly fetchImpl: FetchLike;

  constructor(options: {
    auth?: OpenAiAuth;
    apiKey?: string;
    model?: string;
    fetchImpl?: FetchLike;
  }) {
    this.auth = options.auth ?? { mode: 'api_key', apiKey: options.apiKey ?? '' };
    this.id = this.auth.mode === 'oauth' ? 'openai_oauth' : 'openai_api';
    this.model = options.model?.trim() || 'gpt-6.2-sol';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T> {
    const authHeader = buildOpenAiBearerHeader(this.auth, this.id);
    const isOAuth = this.auth.mode === 'oauth';
    let includeReasoning = supportsLowReasoningEffort(this.model);
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const body: Record<string, unknown> = {
        model: this.model,
        instructions: request.systemInstruction,
        input: [
          {
            role: 'user',
            content: request.prompt,
          },
        ],
        store: false,
        stream: isOAuth,
        text: {
          format: {
            type: 'json_schema',
            name: 'lexiscene_structured_output',
            strict: true,
            schema: request.jsonSchema,
          },
        },
      };

      if (includeReasoning) {
        body.reasoning = { effort: 'low' };
      }
      if (!isOAuth && !includeReasoning && request.temperature !== undefined) {
        body.temperature = request.temperature;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 50_000);

      let response: Response;
      let rawText: string;
      try {
        response = await this.fetchImpl(OPENAI_RESPONSES_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: authHeader,
            ...(isOAuth ? { Accept: 'text/event-stream' } : {}),
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        rawText = await response.text();
      } catch (err) {
        clearTimeout(timeoutId);
        const msg = err instanceof Error ? err.message : String(err);
        const isTransientStreamReset =
          msg.includes('StreamResetException') ||
          msg.includes('CANCEL') ||
          msg.includes('Network request failed');
        if (isTransientStreamReset && attempt < maxAttempts - 1) {
          await sleep(800 * (attempt + 1));
          continue;
        }
        if (err instanceof Error && err.name === 'AbortError') {
          throw new ProviderRequestError(
            this.id,
            'OpenAI 응답 시간이 초과되었습니다(50초). 더 빠른 모델(예: gpt-6-luna)로 변경하거나 다시 시도해 주세요.',
          );
        }
        throw err;
      } finally {
        clearTimeout(timeoutId);
      }

      if (!response.ok) {
        // If a 400 occurs while `reasoning` is attached (even generic "Bad Request"), retry once without it
        if (response.status === 400 && includeReasoning) {
          includeReasoning = false;
          continue;
        }
        if ((response.status === 429 || response.status === 502 || response.status === 503) && attempt < maxAttempts - 1) {
          await sleep(1000 * (attempt + 1));
          continue;
        }
        if (response.status === 401 || response.status === 403) {
          throw new ProviderAuthError(
            this.id,
            isOAuth
              ? `ChatGPT OAuth 인증/권한 오류 [${this.model}] (${response.status}): 구독 연결 상태를 확인해 주세요.`
              : `OpenAI 인증 오류 [${this.model}] (${response.status})`,
          );
        }
        throw new ProviderRequestError(
          this.id,
          `OpenAI Responses 요청 실패 [${this.id} / ${this.model}] (${response.status}): ${rawText.slice(0, 240)}`,
          response.status,
        );
      }

      const contentType = response.headers.get('content-type') ?? '';
      let content: string | null = null;
      try {
        content = parseResponsesBody(rawText, contentType).text;
      } catch (err) {
        throw new ProviderRequestError(
          this.id,
          `OpenAI Responses 스트림/JSON 파싱 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      if (!content) {
        throw new ProviderRequestError(this.id, 'OpenAI Responses 출력 텍스트가 비어 있습니다.');
      }

      const cleaned = content
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      return request.schema.parse(JSON.parse(cleaned));
    }

    throw new ProviderRequestError(this.id, 'OpenAI 요청 재시도 한도를 초과했습니다.');
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const res = await this.generateStructured({
        systemInstruction: 'Return strict JSON.',
        prompt: 'Return {"status":"ok"}.',
        jsonSchema: {
          type: 'object',
          properties: { status: { type: 'string' } },
          required: ['status'],
          additionalProperties: false,
        },
        schema: z.object({ status: z.string() }),
      });
      return {
        ok: res.status.toLowerCase() === 'ok',
        latencyMs: Date.now() - started,
        detail:
          this.auth.mode === 'oauth'
            ? `ChatGPT 구독 OAuth (${this.model}) 연결 성공`
            : `${this.model} 연결 성공`,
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
