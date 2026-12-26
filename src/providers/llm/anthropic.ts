import { z } from 'zod';
import {
  ProviderAuthError,
  ProviderRequestError,
  type ConnectionTestResult,
  type FetchLike,
  type LLMProvider,
  type StructuredGenerationRequest,
} from '../types';

const ANTHROPIC_MESSAGES_ENDPOINT = 'https://api.anthropic.com/v1/messages';

export class AnthropicLLMProvider implements LLMProvider {
  readonly id = 'anthropic_api' as const;
  readonly model: string;
  private readonly apiKey: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: { apiKey: string; model?: string; fetchImpl?: FetchLike }) {
    this.apiKey = options.apiKey.trim();
    this.model = options.model?.trim() || 'claude-sonnet-5-6';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T> {
    if (!this.apiKey) {
      throw new ProviderAuthError(this.id, 'Anthropic API 키가 설정되어 있지 않습니다.');
    }

    const response = await this.fetchImpl(ANTHROPIC_MESSAGES_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        temperature: request.temperature ?? 0.4,
        system: request.systemInstruction,
        messages: [{ role: 'user', content: request.prompt }],
        tools: [
          {
            name: 'emit_structured_output',
            description: 'Return the final response matching the required JSON schema.',
            input_schema: request.jsonSchema,
          },
        ],
        tool_choice: { type: 'tool', name: 'emit_structured_output' },
      }),
    });

    const rawText = await response.text();
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ProviderAuthError(this.id, `Anthropic 인증 오류 (${response.status})`);
      }
      throw new ProviderRequestError(
        this.id,
        `Anthropic 요청 실패 (${response.status}): ${rawText.slice(0, 200)}`,
        response.status,
      );
    }

    const data = JSON.parse(rawText) as {
      content?: Array<{ type?: string; name?: string; input?: unknown }>;
    };
    const toolBlock = data.content?.find(
      (b) => b.type === 'tool_use' && b.name === 'emit_structured_output',
    );
    if (!toolBlock || toolBlock.input === undefined) {
      throw new ProviderRequestError(this.id, 'Anthropic 구조화 출력 블록을 찾지 못했습니다.');
    }

    return request.schema.parse(toolBlock.input);
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const res = await this.generateStructured({
        systemInstruction: 'Use emit_structured_output.',
        prompt: 'Return status "ok".',
        jsonSchema: {
          type: 'object',
          properties: { status: { type: 'string' } },
          required: ['status'],
        },
        schema: z.object({ status: z.string() }),
      });
      return {
        ok: res.status.toLowerCase() === 'ok',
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
