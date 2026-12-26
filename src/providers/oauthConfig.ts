export const GOOGLE_OAUTH_DISCOVERY = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

export const GEMINI_OAUTH_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/generative-language.retriever',
];

export const OPENAI_OAUTH_ISSUER = 'https://auth.openai.com';

export const OPENAI_OAUTH_DISCOVERY_FALLBACK = {
  authorizationEndpoint: 'https://auth.openai.com/api/accounts/authorize',
  tokenEndpoint: 'https://auth.openai.com/api/accounts/oauth/token',
  revocationEndpoint: 'https://auth.openai.com/oauth/revoke',
};

export const CHATGPT_PLAN_SCOPE = 'chatgpt.tokens.use.direct';

export const CHATGPT_OAUTH_SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'resource.invoke',
  CHATGPT_PLAN_SCOPE,
];

export const CHATGPT_OAUTH_RESOURCE = 'https://api.openai.com/v1';

export function hasChatGptPlanScope(scopeString: string): boolean {
  return scopeString
    .split(/\s+/)
    .map((s) => s.trim())
    .includes(CHATGPT_PLAN_SCOPE);
}

export interface ChatGptImportedTokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresInSec?: number;
  scope?: string;
  clientId?: string;
}

export function parseChatGptTokenBundle(raw: string): ChatGptImportedTokenBundle {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('토큰 JSON이 비어 있습니다.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new Error('올바른 JSON 형식이 아닙니다. PC 스크립트가 출력한 JSON 전체를 복사해 붙여넣어 주세요.');
  }

  const accessToken =
    typeof parsed.accessToken === 'string'
      ? parsed.accessToken.trim()
      : typeof parsed.access_token === 'string'
        ? parsed.access_token.trim()
        : '';

  if (!accessToken) {
    throw new Error('토큰 JSON에 accessToken이 없습니다.');
  }

  const refreshToken =
    typeof parsed.refreshToken === 'string'
      ? parsed.refreshToken.trim()
      : typeof parsed.refresh_token === 'string'
        ? parsed.refresh_token.trim()
        : undefined;

  const expiresRaw = parsed.expiresInSec ?? parsed.expires_in;
  const expiresInSec =
    typeof expiresRaw === 'number' && Number.isFinite(expiresRaw) ? expiresRaw : undefined;

  const scope = typeof parsed.scope === 'string' ? parsed.scope.trim() : undefined;
  const clientId =
    typeof parsed.clientId === 'string'
      ? parsed.clientId.trim()
      : typeof parsed.client_id === 'string'
        ? parsed.client_id.trim()
        : undefined;

  return {
    accessToken,
    refreshToken: refreshToken || undefined,
    expiresInSec,
    scope,
    clientId: clientId || undefined,
  };
}
