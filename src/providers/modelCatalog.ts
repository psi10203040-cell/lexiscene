import type {
  ImageProviderId,
  LLMProviderId,
  ProviderConfig,
  TTSProviderId,
} from '@/types/domain';
import type { CredentialsSnapshot } from './credentials';
import { buildGeminiHeaders } from './llm/gemini';
import type { FetchLike } from './types';

export interface ModelOption {
  id: string;
  label: string;
  badge?: string;
  description?: string;
  source: 'preset' | 'account';
}

export const LLM_MODEL_PRESETS: Record<LLMProviderId, ModelOption[]> = {
  openai_oauth: [
    {
      id: 'gpt-6.2-sol',
      label: 'GPT-6.2 Sol',
      badge: '추천',
      description: '지능·속도 균형이 가장 좋은 최신 주력 모델',
      source: 'preset',
    },
    {
      id: 'gpt-6.3-astra',
      label: 'GPT-6.3 Astra',
      badge: '최고 성능',
      description: '깊은 어원·인지언어학 해설에 강한 플래그십 모델',
      source: 'preset',
    },
    {
      id: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
      badge: '구조화',
      description: '구조화 JSON·시각적 문맥 구성에 최적화',
      source: 'preset',
    },
    {
      id: 'gpt-6-luna',
      label: 'GPT-6 Luna',
      badge: '초고속',
      description: '구독 한도를 아끼는 빠르고 가벼운 모델',
      source: 'preset',
    },
  ],
  openai_api: [
    {
      id: 'gpt-6.2-sol',
      label: 'GPT-6.2 Sol',
      badge: '추천',
      description: '지능·비용 균형 주력 모델',
      source: 'preset',
    },
    {
      id: 'gpt-6.3-astra',
      label: 'GPT-6.3 Astra',
      badge: '최고 성능',
      description: '최고 수준의 추론·해설 품질',
      source: 'preset',
    },
    {
      id: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
      description: '구조화 출력 최적화 중급 모델',
      source: 'preset',
    },
    {
      id: 'gpt-6-luna',
      label: 'GPT-6 Luna',
      badge: '저비용',
      description: '빠르고 저렴한 경량 모델',
      source: 'preset',
    },
  ],
  gemini_api: [
    {
      id: 'gemini-3.8-flash',
      label: 'Gemini 3.8 Flash',
      badge: '추천',
      description: '빠르고 정확한 기본 단어·어원 생성 모델',
      source: 'preset',
    },
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen',
      badge: '최신 고속',
      description: '차세대 Gemini 4 고속 모델',
      source: 'preset',
    },
    {
      id: 'gemini-4-neon',
      label: 'Gemini 4 Neon',
      badge: '최고 성능',
      description: '고난도 어원·뉘앙스 설명에 강한 플래그십',
      source: 'preset',
    },
    {
      id: 'gemini-4-carbon',
      label: 'Gemini 4 Carbon',
      description: 'Gemini 4 고급 추론 모델',
      source: 'preset',
    },
  ],
  gemini_oauth: [
    {
      id: 'gemini-3.8-flash',
      label: 'Gemini 3.8 Flash',
      badge: '추천',
      description: '빠르고 정확한 기본 단어·어원 생성 모델',
      source: 'preset',
    },
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen',
      badge: '최신 고속',
      description: '차세대 Gemini 4 고속 모델',
      source: 'preset',
    },
    {
      id: 'gemini-4-neon',
      label: 'Gemini 4 Neon',
      badge: '최고 성능',
      description: '플래그십 고품질 모델',
      source: 'preset',
    },
  ],
  anthropic_api: [
    {
      id: 'claude-sonnet-5-6',
      label: 'Claude Sonnet 5.6',
      badge: '추천',
      description: '속도와 자연스러운 한국어 해설의 균형',
      source: 'preset',
    },
    {
      id: 'claude-opus-5-6',
      label: 'Claude Opus 5.6',
      badge: '최고 성능',
      description: '깊이 있는 어원·예문 작성 최상위 모델',
      source: 'preset',
    },
    {
      id: 'claude-fable-5-2',
      label: 'Claude Fable 5.2',
      description: '창의적 장면 스토리텔링 및 추론 특화',
      source: 'preset',
    },
    {
      id: 'claude-haiku-5-5',
      label: 'Claude Haiku 5.5',
      badge: '초고속',
      description: '빠르고 경제적인 경량 모델',
      source: 'preset',
    },
  ],
};

export const IMAGE_MODEL_PRESETS: Record<ImageProviderId, ModelOption[]> = {
  cloudflare_image: [
    {
      id: '@cf/black-forest-labs/flux-1-schnell',
      label: 'FLUX.1 Schnell (Cloudflare)',
      badge: '무료 추천 · 고속',
      description: 'Cloudflare Workers AI 일일 무료 Neurons로 빠르게 생성',
      source: 'preset',
    },
    {
      id: '@cf/leonardo/lucid-origin',
      label: 'Leonardo Lucid Origin',
      badge: '고품질 일러스트',
      description: '풍부한 색감과 선명한 장면 묘사',
      source: 'preset',
    },
    {
      id: '@cf/stabilityai/stable-diffusion-xl-base-1.0',
      label: 'Stable Diffusion XL',
      description: '안정적인 표준 일러스트 모델',
      source: 'preset',
    },
    {
      id: '@cf/bytedance/stable-diffusion-xl-lightning',
      label: 'SDXL Lightning',
      badge: '초고속',
      description: '최소 Neurons 소모 초고속 생성',
      source: 'preset',
    },
  ],
  gemini_image: [
    {
      id: 'gemini-nano-banana-2.1',
      label: 'Nano Banana 2.1',
      badge: '유료 API',
      description: '선명한 심상·장면 일러스트 (Gemini 유료 티어 필요)',
      source: 'preset',
    },
    {
      id: 'gemini-3-pro-image',
      label: 'Gemini 3 Pro Image',
      badge: '유료 고화질',
      description: '정교한 장면 묘사 (Gemini 유료 티어 필요)',
      source: 'preset',
    },
  ],
  openai_image: [
    {
      id: 'gpt-image-2.6-flare',
      label: 'GPT-Image 2.6 Flare',
      badge: '유료/구독',
      description: 'OpenAI 고속 이미지 생성 모델',
      source: 'preset',
    },
    {
      id: 'gpt-image-2.6-sunburst',
      label: 'GPT-Image 2.6 Sunburst',
      badge: '유료 고정밀',
      description: '디테일과 구도 정확도가 뛰어난 상위 이미지 모델',
      source: 'preset',
    },
  ],
};

export const TTS_MODEL_PRESETS: Record<TTSProviderId, ModelOption[]> = {
  gemini_tts: [
    {
      id: 'gemini-3.8-flash-tts',
      label: 'Gemini 3.8 Flash TTS',
      badge: '추천 · 무료 티어',
      description: '자연스러운 억양과 감정 표현의 원어민 TTS (Gemini API 키 필요)',
      source: 'preset',
    },
    {
      id: 'gemini-3.8-flash-lite-tts',
      label: 'Gemini 3.8 Flash-Lite TTS',
      badge: '초고속 · 저비용',
      description: '빠르고 가벼운 단어·예문 발음 생성',
      source: 'preset',
    },
  ],
};

export function getDefaultModelForLLM(provider: LLMProviderId): string {
  return LLM_MODEL_PRESETS[provider][0]?.id ?? 'gpt-6.2-sol';
}

export function getDefaultModelForImage(provider: ImageProviderId): string {
  return IMAGE_MODEL_PRESETS[provider][0]?.id ?? '@cf/black-forest-labs/flux-1-schnell';
}

export function getDefaultModelForTTS(_provider: TTSProviderId = 'gemini_tts'): string {
  return TTS_MODEL_PRESETS.gemini_tts[0]?.id ?? 'gemini-3.8-flash-tts';
}

export function mergeModelOptions(presets: ModelOption[], discovered: ModelOption[]): ModelOption[] {
  const seen = new Set(presets.map((p) => p.id));
  const extras = discovered.filter((d) => !seen.has(d.id));
  return [...presets, ...extras];
}

export async function fetchAvailableModels(params: {
  modality: 'llm' | 'image' | 'tts';
  config: ProviderConfig;
  creds: CredentialsSnapshot;
  fetchImpl?: FetchLike;
}): Promise<ModelOption[]> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const { modality, config, creds } = params;

  if (modality === 'image' && config.imageProvider === 'cloudflare_image') {
    if (!config.cloudflareAccountId.trim() || !creds.cloudflareApiToken.trim()) {
      throw new Error('먼저 Cloudflare Account ID와 API 토큰을 입력해 주세요.');
    }
    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
      config.cloudflareAccountId.trim(),
    )}/ai/models/search?task=Text-to-Image`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${creds.cloudflareApiToken.trim()}` },
    });
    if (!res.ok) {
      throw new Error(`Cloudflare 모델 목록 조회 실패 (HTTP ${res.status})`);
    }
    const json = (await res.json()) as {
      result?: Array<{ name?: string; description?: string }>;
    };
    return (json.result ?? [])
      .filter((m) => Boolean(m.name))
      .map((m) => ({
        id: m.name ?? '',
        label: m.name?.split('/').pop() || (m.name ?? ''),
        badge: 'Cloudflare',
        description: m.description,
        source: 'account' as const,
      }));
  }

  const isOpenAi =
    (modality === 'llm' &&
      (config.llmProvider === 'openai_oauth' || config.llmProvider === 'openai_api')) ||
    (modality === 'image' && config.imageProvider === 'openai_image');

  if (isOpenAi) {
    const token =
      config.llmProvider === 'openai_oauth' && creds.openaiOAuthAccessToken
        ? creds.openaiOAuthAccessToken
        : creds.openaiApiKey || creds.openaiOAuthAccessToken;
    if (!token.trim()) {
      throw new Error('먼저 ChatGPT OAuth 로그인 또는 OpenAI API 키를 입력해 주세요.');
    }

    const res = await fetchImpl('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token.trim()}` },
    });
    if (!res.ok) {
      throw new Error(`OpenAI 모델 목록 조회 실패 (HTTP ${res.status})`);
    }
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = (json.data ?? [])
      .map((item) => item.id?.trim() ?? '')
      .filter(Boolean)
      .filter((id) => {
        const lower = id.toLowerCase();
        if (modality === 'image') return lower.includes('image');
        return (
          (lower.startsWith('gpt-') || lower.startsWith('o3') || lower.startsWith('o4')) &&
          !lower.includes('image') &&
          !lower.includes('tts') &&
          !lower.includes('transcribe') &&
          !lower.includes('embedding') &&
          !lower.includes('moderation')
        );
      })
      .sort((a, b) => b.localeCompare(a));

    return ids.map((id) => ({
      id,
      label: id,
      badge: '내 계정',
      source: 'account',
    }));
  }

  const isGemini =
    (modality === 'llm' && (config.llmProvider === 'gemini_api' || config.llmProvider === 'gemini_oauth')) ||
    (modality === 'image' && config.imageProvider === 'gemini_image') ||
    (modality === 'tts' && config.ttsProvider === 'gemini_tts');

  if (isGemini) {
    const auth =
      modality === 'tts'
        ? ({ mode: 'api_key', apiKey: creds.geminiApiKey } as const)
        : config.llmProvider === 'gemini_oauth' && creds.geminiOAuthAccessToken
          ? ({ mode: 'oauth', accessToken: creds.geminiOAuthAccessToken } as const)
          : ({ mode: 'api_key', apiKey: creds.geminiApiKey } as const);
    const headers = buildGeminiHeaders(auth);

    const res = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
      method: 'GET',
      headers,
    });
    if (!res.ok) {
      throw new Error(`Gemini 모델 목록 조회 실패 (HTTP ${res.status})`);
    }
    const json = (await res.json()) as { models?: Array<{ name?: string; displayName?: string }> };
    const items = (json.models ?? [])
      .map((m) => ({
        id: (m.name ?? '').replace(/^models\//, ''),
        label: m.displayName || (m.name ?? '').replace(/^models\//, ''),
      }))
      .filter((m) => {
        const lower = m.id.toLowerCase();
        if (!lower.includes('gemini')) return false;
        if (modality === 'image') return lower.includes('image') || lower.includes('banana');
        if (modality === 'tts') return lower.includes('tts');
        return !lower.includes('embedding') && !lower.includes('tts') && !lower.includes('image') && !lower.includes('banana');
      });

    return items.map((m) => ({
      id: m.id,
      label: m.label,
      badge: '내 계정',
      source: 'account',
    }));
  }

  if (modality === 'llm' && config.llmProvider === 'anthropic_api') {
    if (!creds.anthropicApiKey.trim()) {
      throw new Error('먼저 Anthropic API 키를 입력해 주세요.');
    }
    const res = await fetchImpl('https://api.anthropic.com/v1/models', {
      method: 'GET',
      headers: {
        'x-api-key': creds.anthropicApiKey.trim(),
        'anthropic-version': '2023-06-01',
      },
    });
    if (!res.ok) {
      throw new Error(`Anthropic 모델 목록 조회 실패 (HTTP ${res.status})`);
    }
    const json = (await res.json()) as { data?: Array<{ id?: string; display_name?: string }> };
    return (json.data ?? [])
      .filter((m) => Boolean(m.id))
      .map((m) => ({
        id: m.id ?? '',
        label: m.display_name || (m.id ?? ''),
        badge: '내 계정',
        source: 'account' as const,
      }));
  }

  return [];
}
