import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ProviderConfig } from '@/types/domain';
import type { CredentialsSnapshot } from '../credentials';
import { CloudflareImageProvider } from '../image/cloudflareImage';
import { GeminiImageProvider } from '../image/geminiImage';
import { OpenAiImageProvider } from '../image/openaiImage';
import { AnthropicLLMProvider } from '../llm/anthropic';
import { GEMINI_API_REVISION, GeminiLLMProvider } from '../llm/gemini';
import { OPENAI_RESPONSES_ENDPOINT, OpenAiLLMProvider } from '../llm/openai';
import { fetchAvailableModels, getDefaultModelForLLM } from '../modelCatalog';
import { hasChatGptPlanScope, parseChatGptTokenBundle } from '../oauthConfig';
import { createProviderBundle, getProviderReadiness } from '../registry';
import { FreesoundProvider } from '../sound/freesound';
import { GeminiTtsProvider } from '../tts/geminiTts';
import { ProviderAuthError } from '../types';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Gemini Interactions API adapters', () => {
  it('sends Api-Revision header and x-goog-api-key for Gemini API structured output', async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: '{"word":"extract","score":95}' }],
          },
        ],
      }),
    );

    const provider = new GeminiLLMProvider({
      auth: { mode: 'api_key', apiKey: 'test-gemini-key' },
      model: 'gemini-3.8-flash',
      fetchImpl: fetchMock,
    });

    const out = await provider.generateStructured({
      systemInstruction: 'Be precise.',
      prompt: 'Analyze extract',
      jsonSchema: {
        type: 'object',
        properties: { word: { type: 'string' }, score: { type: 'number' } },
        required: ['word', 'score'],
      },
      schema: z.object({ word: z.string(), score: z.number() }),
    });

    expect(out).toEqual({ word: 'extract', score: 95 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Api-Revision']).toBe(GEMINI_API_REVISION);
    expect(headers['x-goog-api-key']).toBe('test-gemini-key');
    const body = JSON.parse(String(init.body));
    expect(body.response_format.type).toBe('text');
    expect(body.response_format.mime_type).toBe('application/json');
  });

  it('uses Bearer Authorization header for Gemini OAuth mode', async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({ output_text: '{"status":"ok"}' }),
    );
    const provider = new GeminiLLMProvider({
      auth: { mode: 'oauth', accessToken: 'oauth-token-123' },
      fetchImpl: fetchMock,
    });

    const res = await provider.testConnection();
    expect(res.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer oauth-token-123');
    expect(headers['x-goog-api-key']).toBeUndefined();
  });

  it('extracts base64 image from Gemini Nano Banana Interactions response', async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'image', data: 'iVBORw0KGgo=', mime_type: 'image/png' }],
          },
        ],
      }),
    );

    const imgProvider = new GeminiImageProvider({
      auth: { mode: 'api_key', apiKey: 'key' },
      fetchImpl: fetchMock,
    });
    const img = await imgProvider.generateImage({ prompt: 'A glowing compass', aspectRatio: '1:1' });
    expect(img).toEqual({ base64: 'iVBORw0KGgo=', mimeType: 'image/png' });
  });

  it('synthesizes WAV audio using Gemini 3.8 Flash TTS speech_config', async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'audio', data: 'UklGRg==', mime_type: 'audio/wav' }],
          },
        ],
      }),
    );

    const tts = new GeminiTtsProvider({
      auth: { mode: 'api_key', apiKey: 'key' },
      defaultVoice: 'Kore',
      fetchImpl: fetchMock,
    });
    const audio = await tts.synthesizeSpeech({ text: 'serendipity' });
    expect(audio).toEqual({ base64: 'UklGRg==', mimeType: 'audio/wav' });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('gemini-3.8-flash-tts');
    expect(body.response_format).toEqual({ type: 'audio' });
    expect(body.generation_config.speech_config).toEqual([{ voice: 'Kore' }]);
  });
});

describe('OpenAI (API & ChatGPT OAuth), Anthropic, and Freesound adapters', () => {
  it('sends list input, store=false, stream=true and parses SSE for ChatGPT OAuth Responses API', async () => {
    const sseBody = [
      'event: response.output_text.delta',
      'data: {"type":"response.output_text.delta","delta":"{\\"ok\\":"}',
      '',
      'event: response.output_text.delta',
      'data: {"type":"response.output_text.delta","delta":"true}"}',
      '',
      'event: response.completed',
      'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"{\\"ok\\":true}"}]}]}}',
      '',
    ].join('\n');

    const fetchMock = vi.fn(
      async () =>
        new Response(sseBody, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
    );

    const oauthProvider = new OpenAiLLMProvider({
      auth: { mode: 'oauth', accessToken: 'chatgpt-plan-token' },
      model: 'gpt-6.2-sol',
      fetchImpl: fetchMock,
    });
    const data = await oauthProvider.generateStructured({
      systemInstruction: 'sys',
      prompt: 'hi',
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      schema: z.object({ ok: z.boolean() }),
    });
    expect(oauthProvider.id).toBe('openai_oauth');
    expect(data.ok).toBe(true);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENAI_RESPONSES_ENDPOINT);
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer chatgpt-plan-token',
    );
    const body = JSON.parse(String(init.body));
    expect(Array.isArray(body.input)).toBe(true);
    expect(body.store).toBe(false);
    expect(body.stream).toBe(true);
    expect(body.text.format.type).toBe('json_schema');
  });

  it('generates images via OpenAI Responses API image_generation tool in ChatGPT OAuth mode', async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({
        output: [{ type: 'image_generation_call', result: 'iVBORw0KGgoOAuth==' }],
      }),
    );
    const imgProvider = new OpenAiImageProvider({
      auth: { mode: 'oauth', accessToken: 'chatgpt-plan-token' },
      model: 'gpt-image-2.6-flare',
      responsesModel: 'gpt-6.2-sol',
      fetchImpl: fetchMock,
    });

    const img = await imgProvider.generateImage({
      prompt: 'Rainy subway window',
      aspectRatio: '16:9',
    });
    expect(img).toEqual({ base64: 'iVBORw0KGgoOAuth==', mimeType: 'image/png' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENAI_RESPONSES_ENDPOINT);
    const body = JSON.parse(String(init.body));
    expect(body.tools[0].type).toBe('image_generation');
    expect(body.tools[0].model).toBe('gpt-image-2.6-flare');
  });

  it('fetches live models from OpenAI /v1/models using ChatGPT OAuth token', async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({
        data: [
          { id: 'gpt-6.3-astra' },
          { id: 'gpt-6.2-sol' },
          { id: 'gpt-image-2.6-sunburst' },
          { id: 'text-embedding-3-large' },
        ],
      }),
    );

    const llmModels = await fetchAvailableModels({
      modality: 'llm',
      config: {
        llmProvider: 'openai_oauth',
        llmModel: getDefaultModelForLLM('openai_oauth'),
        imageProvider: 'openai_image',
        imageModel: 'gpt-image-2.6-flare',
        ttsProvider: 'gemini_tts',
        ttsModel: 'gemini-3.8-flash-tts',
        ttsVoice: 'Kore',
        soundProvider: 'freesound',
        cloudflareAccountId: '',
        googleOAuthClientId: '',
        openaiOAuthClientId: '',
        updatedAt: '2026-12-26T00:00:00.000Z',
      },
      creds: {
        geminiApiKey: '',
        geminiOAuthAccessToken: '',
        geminiOAuthRefreshToken: '',
        geminiOAuthExpiresAt: 0,
        openaiApiKey: '',
        openaiOAuthAccessToken: 'plan-token',
        openaiOAuthRefreshToken: '',
        openaiOAuthExpiresAt: 0,
        openaiOAuthGrantedScope: 'openid chatgpt.tokens.use.direct',
        anthropicApiKey: '',
        cloudflareApiToken: '',
        freesoundApiKey: '',
      },
      fetchImpl: fetchMock,
    });

    expect(llmModels.map((m) => m.id)).toEqual(['gpt-6.3-astra', 'gpt-6.2-sol']);
  });

  it('generates images via Cloudflare Workers AI JSON base64 envelope and raw binary responses', async () => {
    const jsonFetch = vi.fn(async () =>
      mockJsonResponse({
        success: true,
        result: { image: '/9j/4AAQSkZJRg==' },
      }),
    );

    const cfFlux = new CloudflareImageProvider({
      accountId: 'acc123',
      apiToken: 'cf-secret',
      model: '@cf/black-forest-labs/flux-1-schnell',
      fetchImpl: jsonFetch,
    });
    const fluxImg = await cfFlux.generateImage({ prompt: 'A glowing lighthouse', aspectRatio: '1:1' });
    expect(fluxImg).toEqual({ base64: '/9j/4AAQSkZJRg==', mimeType: 'image/jpeg' });
    const [url, init] = jsonFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc123/ai/run/@cf/black-forest-labs/flux-1-schnell',
    );
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer cf-secret');

    const binFetch = vi.fn(
      async () =>
        new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        }),
    );
    const cfSdxl = new CloudflareImageProvider({
      accountId: 'acc123',
      apiToken: 'cf-secret',
      model: '@cf/stabilityai/stable-diffusion-xl-base-1.0',
      fetchImpl: binFetch,
    });
    const sdxlImg = await cfSdxl.generateImage({ prompt: 'Forest trail', aspectRatio: '16:9' });
    expect(sdxlImg.mimeType).toBe('image/png');
    expect(sdxlImg.base64.length).toBeGreaterThan(0);
  });

  it('parses ChatGPT OAuth token bundles from PC login helper', () => {
    const bundle = parseChatGptTokenBundle(
      '{"accessToken":"at_1","refreshToken":"rt_1","expiresInSec":3600,"scope":"openid chatgpt.tokens.use.direct","clientId":"oaiapp_123"}',
    );
    expect(bundle.accessToken).toBe('at_1');
    expect(bundle.refreshToken).toBe('rt_1');
    expect(bundle.clientId).toBe('oaiapp_123');
    expect(() => parseChatGptTokenBundle('{}')).toThrow();
  });

  it('detects chatgpt.tokens.use.direct plan sharing scope', () => {
    expect(hasChatGptPlanScope('openid profile chatgpt.tokens.use.direct')).toBe(true);
    expect(hasChatGptPlanScope('openid profile email')).toBe(false);
  });

  it('parses Anthropic tool_use structured output', async () => {
    const fetchMock = vi.fn(async () =>
      mockJsonResponse({
        content: [{ type: 'tool_use', name: 'emit_structured_output', input: { label: 'root' } }],
      }),
    );
    const provider = new AnthropicLLMProvider({ apiKey: 'sk-ant-test', fetchImpl: fetchMock });
    const data = await provider.generateStructured({
      systemInstruction: 'sys',
      prompt: 'hi',
      jsonSchema: { type: 'object', properties: { label: { type: 'string' } } },
      schema: z.object({ label: z.string() }),
    });
    expect(data.label).toBe('root');
  });

  it('falls back across Freesound queries until a preview sound matches', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(mockJsonResponse({ count: 0, results: [] }))
      .mockResolvedValueOnce(
        mockJsonResponse({
          count: 1,
          results: [
            {
              id: 101,
              name: 'Soft Rain Cafe',
              username: 'ambient_maker',
              license: 'http://creativecommons.org/publicdomain/zero/1.0/',
              duration: 18.5,
              previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/previews/101-hq.mp3' },
            },
          ],
        }),
      );

    const sound = new FreesoundProvider({ apiKey: 'fs-key', fetchImpl: fetchMock });
    const match = await sound.searchSound({ queries: ['obscure query', 'rain cafe'] });
    expect(match.queryUsed).toBe('rain cafe');
    expect(match.audioUrl).toBe('https://cdn.freesound.org/previews/101-hq.mp3');
    expect(match.attribution).toContain('ambient_maker');
  });

  it('throws ProviderAuthError when required key is missing', async () => {
    const sound = new FreesoundProvider({ apiKey: '' });
    await expect(sound.searchSound({ queries: ['wind'] })).rejects.toBeInstanceOf(
      ProviderAuthError,
    );
  });
});

describe('ProviderRegistry & readiness', () => {
  const baseConfig: ProviderConfig = {
    llmProvider: 'openai_oauth',
    llmModel: 'gpt-6.2-sol',
    imageProvider: 'cloudflare_image',
    imageModel: '@cf/black-forest-labs/flux-1-schnell',
    ttsProvider: 'gemini_tts',
    ttsModel: 'gemini-3.8-flash-tts',
    ttsVoice: 'Kore',
    soundProvider: 'freesound',
    cloudflareAccountId: 'acc123',
    googleOAuthClientId: '',
    openaiOAuthClientId: 'oaiapp_1',
    updatedAt: '2026-12-26T00:00:00.000Z',
  };

  const fullCreds: CredentialsSnapshot = {
    geminiApiKey: 'gem-key',
    geminiOAuthAccessToken: '',
    geminiOAuthRefreshToken: '',
    geminiOAuthExpiresAt: 0,
    openaiApiKey: '',
    openaiOAuthAccessToken: 'plan-token',
    openaiOAuthRefreshToken: 'rt-token',
    openaiOAuthExpiresAt: 0,
    openaiOAuthGrantedScope: 'openid chatgpt.tokens.use.direct',
    anthropicApiKey: '',
    cloudflareApiToken: 'cf-token',
    freesoundApiKey: 'fs-key',
  };

  it('computes readiness and instantiates ChatGPT OAuth + Cloudflare Image + Gemini TTS + Freesound', () => {
    expect(getProviderReadiness(baseConfig, fullCreds).allReady).toBe(true);
    const bundle = createProviderBundle(baseConfig, fullCreds);
    expect(bundle.llm.id).toBe('openai_oauth');
    expect(bundle.image.id).toBe('cloudflare_image');
    expect(bundle.tts.id).toBe('gemini_tts');
    expect(bundle.sound.id).toBe('freesound');

    // TTS strictly requires Gemini API key (not ready without it)
    const noGeminiKeyCreds = { ...fullCreds, geminiApiKey: '' };
    expect(getProviderReadiness(baseConfig, noGeminiKeyCreds).ttsReady).toBe(false);
    expect(getProviderReadiness(baseConfig, noGeminiKeyCreds).allReady).toBe(false);
  });
});
