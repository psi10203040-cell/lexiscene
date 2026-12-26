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
  type TTSProvider,
  type TTSRequest,
} from '../types';

export const GEMINI_TTS_VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Leda'] as const;

export class GeminiTtsProvider implements TTSProvider {
  readonly id = 'gemini_tts' as const;
  readonly model: string;
  readonly defaultVoice: string;
  private readonly auth: GeminiAuth;
  private readonly fetchImpl: FetchLike;

  constructor(options: {
    auth: GeminiAuth;
    model?: string;
    defaultVoice?: string;
    fetchImpl?: FetchLike;
  }) {
    this.auth = options.auth;
    this.model = options.model?.trim() || 'gemini-3.8-flash-tts';
    this.defaultVoice = options.defaultVoice?.trim() || 'Kore';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async synthesizeSpeech(request: TTSRequest): Promise<BinaryMediaResult> {
    const voice = request.voice?.trim() || this.defaultVoice;
    const style = request.style?.trim() || 'clear, natural native English pronunciation';

    const payload = await postGeminiInteraction(
      this.auth,
      {
        model: this.model,
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text: request.text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style,
                  },
                ],
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice }],
        },
      },
      this.fetchImpl,
      this.id,
    );

    const audioBlock = extractInteractionBlock(payload, 'audio');
    if (!audioBlock?.data) {
      throw new ProviderRequestError(this.id, 'Gemini TTS 응답에서 오디오 데이터를 찾지 못했습니다.');
    }

    return {
      base64: audioBlock.data,
      mimeType: audioBlock.mime_type || 'audio/wav',
    };
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const result = await this.synthesizeSpeech({
        text: 'Hello, ready to learn.',
      });
      return {
        ok: result.base64.length > 0,
        latencyMs: Date.now() - started,
        detail: `${this.model} (${this.defaultVoice}) 음성 생성 성공`,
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
