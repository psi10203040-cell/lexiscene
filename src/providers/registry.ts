import type { ProviderConfig } from '@/types/domain';
import type { CredentialsSnapshot } from './credentials';
import { CloudflareImageProvider } from './image/cloudflareImage';
import { GeminiImageProvider } from './image/geminiImage';
import { OpenAiImageProvider } from './image/openaiImage';
import { AnthropicLLMProvider } from './llm/anthropic';
import { GeminiLLMProvider, type GeminiAuth } from './llm/gemini';
import { OpenAiLLMProvider, type OpenAiAuth } from './llm/openai';
import { FreesoundProvider } from './sound/freesound';
import { GeminiTtsProvider } from './tts/geminiTts';
import type {
  FetchLike,
  ImageProvider,
  LLMProvider,
  SoundProvider,
  TTSProvider,
} from './types';

export interface ActiveProviderBundle {
  llm: LLMProvider;
  image: ImageProvider;
  tts: TTSProvider;
  sound: SoundProvider;
}

function resolveGeminiAuth(config: ProviderConfig, creds: CredentialsSnapshot): GeminiAuth {
  if (config.llmProvider === 'gemini_oauth' && creds.geminiOAuthAccessToken) {
    return { mode: 'oauth', accessToken: creds.geminiOAuthAccessToken };
  }
  if (creds.geminiApiKey) {
    return { mode: 'api_key', apiKey: creds.geminiApiKey };
  }
  if (creds.geminiOAuthAccessToken) {
    return { mode: 'oauth', accessToken: creds.geminiOAuthAccessToken };
  }
  return config.llmProvider === 'gemini_oauth'
    ? { mode: 'oauth', accessToken: '' }
    : { mode: 'api_key', apiKey: '' };
}

function resolveOpenAiAuth(config: ProviderConfig, creds: CredentialsSnapshot): OpenAiAuth {
  if (config.llmProvider === 'openai_oauth' && creds.openaiOAuthAccessToken) {
    return { mode: 'oauth', accessToken: creds.openaiOAuthAccessToken };
  }
  if (creds.openaiApiKey) {
    return { mode: 'api_key', apiKey: creds.openaiApiKey };
  }
  if (creds.openaiOAuthAccessToken) {
    return { mode: 'oauth', accessToken: creds.openaiOAuthAccessToken };
  }
  return config.llmProvider === 'openai_oauth'
    ? { mode: 'oauth', accessToken: '' }
    : { mode: 'api_key', apiKey: '' };
}

export function createLLMProvider(
  config: ProviderConfig,
  creds: CredentialsSnapshot,
  fetchImpl?: FetchLike,
): LLMProvider {
  switch (config.llmProvider) {
    case 'gemini_api':
      return new GeminiLLMProvider({
        auth: { mode: 'api_key', apiKey: creds.geminiApiKey },
        model: config.llmModel,
        fetchImpl,
      });
    case 'gemini_oauth':
      return new GeminiLLMProvider({
        auth: { mode: 'oauth', accessToken: creds.geminiOAuthAccessToken },
        model: config.llmModel,
        fetchImpl,
      });
    case 'openai_api':
      return new OpenAiLLMProvider({
        auth: { mode: 'api_key', apiKey: creds.openaiApiKey },
        model: config.llmModel,
        fetchImpl,
      });
    case 'openai_oauth':
      return new OpenAiLLMProvider({
        auth: { mode: 'oauth', accessToken: creds.openaiOAuthAccessToken },
        model: config.llmModel,
        fetchImpl,
      });
    case 'anthropic_api':
      return new AnthropicLLMProvider({
        apiKey: creds.anthropicApiKey,
        model: config.llmModel,
        fetchImpl,
      });
  }
}

export function createImageProvider(
  config: ProviderConfig,
  creds: CredentialsSnapshot,
  fetchImpl?: FetchLike,
): ImageProvider {
  switch (config.imageProvider) {
    case 'cloudflare_image':
      return new CloudflareImageProvider({
        accountId: config.cloudflareAccountId,
        apiToken: creds.cloudflareApiToken,
        model: config.imageModel,
        fetchImpl,
      });
    case 'gemini_image':
      return new GeminiImageProvider({
        auth: resolveGeminiAuth(config, creds),
        model: config.imageModel,
        fetchImpl,
      });
    case 'openai_image':
      return new OpenAiImageProvider({
        auth: resolveOpenAiAuth(config, creds),
        model: config.imageModel,
        responsesModel:
          config.llmProvider === 'openai_oauth' || config.llmProvider === 'openai_api'
            ? config.llmModel
            : 'gpt-6.2-sol',
        fetchImpl,
      });
  }
}

/**
 * TTS exclusively uses Gemini TTS with a Gemini API Key (free tier eligible).
 */
export function createTTSProvider(
  config: ProviderConfig,
  creds: CredentialsSnapshot,
  fetchImpl?: FetchLike,
): TTSProvider {
  return new GeminiTtsProvider({
    auth: { mode: 'api_key', apiKey: creds.geminiApiKey },
    model: config.ttsModel,
    defaultVoice: config.ttsVoice,
    fetchImpl,
  });
}

export function createSoundProvider(
  _config: ProviderConfig,
  creds: CredentialsSnapshot,
  fetchImpl?: FetchLike,
): SoundProvider {
  return new FreesoundProvider({
    apiKey: creds.freesoundApiKey,
    fetchImpl,
  });
}

export function createProviderBundle(
  config: ProviderConfig,
  creds: CredentialsSnapshot,
  fetchImpl?: FetchLike,
): ActiveProviderBundle {
  return {
    llm: createLLMProvider(config, creds, fetchImpl),
    image: createImageProvider(config, creds, fetchImpl),
    tts: createTTSProvider(config, creds, fetchImpl),
    sound: createSoundProvider(config, creds, fetchImpl),
  };
}

export function getProviderReadiness(config: ProviderConfig, creds: CredentialsSnapshot): {
  llmReady: boolean;
  imageReady: boolean;
  ttsReady: boolean;
  soundReady: boolean;
  allReady: boolean;
} {
  const hasGemini = Boolean(creds.geminiApiKey || creds.geminiOAuthAccessToken);
  const hasOpenAi = Boolean(creds.openaiApiKey || creds.openaiOAuthAccessToken);
  const hasCloudflare = Boolean(config.cloudflareAccountId.trim() && creds.cloudflareApiToken.trim());

  const llmReady =
    config.llmProvider === 'gemini_api'
      ? Boolean(creds.geminiApiKey)
      : config.llmProvider === 'gemini_oauth'
        ? Boolean(creds.geminiOAuthAccessToken)
        : config.llmProvider === 'openai_api'
          ? Boolean(creds.openaiApiKey)
          : config.llmProvider === 'openai_oauth'
            ? Boolean(creds.openaiOAuthAccessToken)
            : Boolean(creds.anthropicApiKey);

  const imageReady =
    config.imageProvider === 'cloudflare_image'
      ? hasCloudflare
      : config.imageProvider === 'gemini_image'
        ? hasGemini
        : hasOpenAi;

  // TTS strictly requires Gemini API Key
  const ttsReady = Boolean(creds.geminiApiKey);
  const soundReady = Boolean(creds.freesoundApiKey);

  return {
    llmReady,
    imageReady,
    ttsReady,
    soundReady,
    allReady: llmReady && imageReady && ttsReady && soundReady,
  };
}
