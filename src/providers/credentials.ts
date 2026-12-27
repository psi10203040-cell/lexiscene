import * as SecureStore from 'expo-secure-store';
import {
  GOOGLE_OAUTH_DISCOVERY,
  OPENAI_OAUTH_DISCOVERY_FALLBACK,
} from './oauthConfig';

export {
  CHATGPT_OAUTH_RESOURCE,
  CHATGPT_OAUTH_SCOPES,
  CHATGPT_PLAN_SCOPE,
  GEMINI_OAUTH_SCOPES,
  GOOGLE_OAUTH_DISCOVERY,
  hasChatGptPlanScope,
  OPENAI_OAUTH_DISCOVERY_FALLBACK,
  OPENAI_OAUTH_ISSUER,
  parseChatGptTokenBundle,
} from './oauthConfig';

export const SECRET_KEYS = {
  geminiApiKey: 'lexiscene_gemini_api_key',
  geminiOAuthAccessToken: 'lexiscene_gemini_oauth_access_token',
  geminiOAuthRefreshToken: 'lexiscene_gemini_oauth_refresh_token',
  geminiOAuthExpiresAt: 'lexiscene_gemini_oauth_expires_at',
  openaiApiKey: 'lexiscene_openai_api_key',
  openaiOAuthAccessToken: 'lexiscene_openai_oauth_access_token',
  openaiOAuthRefreshToken: 'lexiscene_openai_oauth_refresh_token',
  openaiOAuthExpiresAt: 'lexiscene_openai_oauth_expires_at',
  openaiOAuthGrantedScope: 'lexiscene_openai_oauth_granted_scope',
  anthropicApiKey: 'lexiscene_anthropic_api_key',
  cloudflareApiToken: 'lexiscene_cloudflare_api_token',
  freesoundApiKey: 'lexiscene_freesound_api_key',
} as const;

export type SecretKeyName = keyof typeof SECRET_KEYS;

export interface CredentialsSnapshot {
  geminiApiKey: string;
  geminiOAuthAccessToken: string;
  geminiOAuthRefreshToken: string;
  geminiOAuthExpiresAt: number; // epoch ms
  openaiApiKey: string;
  openaiOAuthAccessToken: string;
  openaiOAuthRefreshToken: string;
  openaiOAuthExpiresAt: number; // epoch ms
  openaiOAuthGrantedScope: string;
  anthropicApiKey: string;
  cloudflareApiToken: string;
  freesoundApiKey: string;
}

const CHUNK_SIZE = 1800;
const CHUNK_META_PREFIX = '__chunked__:';

async function safeGet(key: string): Promise<string> {
  try {
    const value = await SecureStore.getItemAsync(key);
    if (!value) return '';
    if (!value.startsWith(CHUNK_META_PREFIX)) {
      return value;
    }
    const count = Number(value.slice(CHUNK_META_PREFIX.length));
    if (!Number.isFinite(count) || count <= 0) return '';
    const parts = await Promise.all(
      Array.from({ length: count }, (_, idx) => SecureStore.getItemAsync(`${key}__part_${idx}`)),
    );
    return parts.map((p) => p ?? '').join('');
  } catch {
    return '';
  }
}

async function safeDelete(key: string): Promise<void> {
  try {
    const existing = await SecureStore.getItemAsync(key);
    if (existing?.startsWith(CHUNK_META_PREFIX)) {
      const count = Number(existing.slice(CHUNK_META_PREFIX.length));
      if (Number.isFinite(count) && count > 0) {
        await Promise.all(
          Array.from({ length: count }, (_, idx) =>
            SecureStore.deleteItemAsync(`${key}__part_${idx}`),
          ),
        );
      }
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore missing key errors
  }
}

async function safeSet(key: string, value: string): Promise<void> {
  const trimmed = value.trim();
  await safeDelete(key);
  if (!trimmed) {
    return;
  }
  if (trimmed.length <= CHUNK_SIZE) {
    await SecureStore.setItemAsync(key, trimmed);
    return;
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < trimmed.length; offset += CHUNK_SIZE) {
    chunks.push(trimmed.slice(offset, offset + CHUNK_SIZE));
  }
  await Promise.all(
    chunks.map((chunk, idx) => SecureStore.setItemAsync(`${key}__part_${idx}`, chunk)),
  );
  await SecureStore.setItemAsync(key, `${CHUNK_META_PREFIX}${chunks.length}`);
}

export async function loadCredentials(): Promise<CredentialsSnapshot> {
  const [
    geminiApiKey,
    geminiOAuthAccessToken,
    geminiOAuthRefreshToken,
    geminiOAuthExpiresAtStr,
    openaiApiKey,
    openaiOAuthAccessToken,
    openaiOAuthRefreshToken,
    openaiOAuthExpiresAtStr,
    openaiOAuthGrantedScope,
    anthropicApiKey,
    cloudflareApiToken,
    freesoundApiKey,
  ] = await Promise.all([
    safeGet(SECRET_KEYS.geminiApiKey),
    safeGet(SECRET_KEYS.geminiOAuthAccessToken),
    safeGet(SECRET_KEYS.geminiOAuthRefreshToken),
    safeGet(SECRET_KEYS.geminiOAuthExpiresAt),
    safeGet(SECRET_KEYS.openaiApiKey),
    safeGet(SECRET_KEYS.openaiOAuthAccessToken),
    safeGet(SECRET_KEYS.openaiOAuthRefreshToken),
    safeGet(SECRET_KEYS.openaiOAuthExpiresAt),
    safeGet(SECRET_KEYS.openaiOAuthGrantedScope),
    safeGet(SECRET_KEYS.anthropicApiKey),
    safeGet(SECRET_KEYS.cloudflareApiToken),
    safeGet(SECRET_KEYS.freesoundApiKey),
  ]);

  return {
    geminiApiKey,
    geminiOAuthAccessToken,
    geminiOAuthRefreshToken,
    geminiOAuthExpiresAt: Number(geminiOAuthExpiresAtStr) || 0,
    openaiApiKey,
    openaiOAuthAccessToken,
    openaiOAuthRefreshToken,
    openaiOAuthExpiresAt: Number(openaiOAuthExpiresAtStr) || 0,
    openaiOAuthGrantedScope,
    anthropicApiKey,
    cloudflareApiToken,
    freesoundApiKey,
  };
}

export async function saveSecret(name: SecretKeyName, value: string): Promise<void> {
  await safeSet(SECRET_KEYS[name], value);
}

export async function saveGoogleOAuthTokens(tokens: {
  accessToken: string;
  refreshToken?: string;
  expiresInSec?: number;
}): Promise<void> {
  const expiresAt = Date.now() + (tokens.expiresInSec ?? 3500) * 1000;
  await Promise.all([
    safeSet(SECRET_KEYS.geminiOAuthAccessToken, tokens.accessToken),
    tokens.refreshToken
      ? safeSet(SECRET_KEYS.geminiOAuthRefreshToken, tokens.refreshToken)
      : Promise.resolve(),
    safeSet(SECRET_KEYS.geminiOAuthExpiresAt, String(expiresAt)),
  ]);
}

export async function clearGoogleOAuthTokens(): Promise<void> {
  await Promise.all([
    safeDelete(SECRET_KEYS.geminiOAuthAccessToken),
    safeDelete(SECRET_KEYS.geminiOAuthRefreshToken),
    safeDelete(SECRET_KEYS.geminiOAuthExpiresAt),
  ]);
}

export async function saveOpenAiOAuthTokens(tokens: {
  accessToken: string;
  refreshToken?: string;
  expiresInSec?: number;
  scope?: string;
}): Promise<void> {
  const expiresAt = Date.now() + (tokens.expiresInSec ?? 3500) * 1000;
  await Promise.all([
    safeSet(SECRET_KEYS.openaiOAuthAccessToken, tokens.accessToken),
    tokens.refreshToken
      ? safeSet(SECRET_KEYS.openaiOAuthRefreshToken, tokens.refreshToken)
      : Promise.resolve(),
    safeSet(SECRET_KEYS.openaiOAuthExpiresAt, String(expiresAt)),
    tokens.scope !== undefined
      ? safeSet(SECRET_KEYS.openaiOAuthGrantedScope, tokens.scope)
      : Promise.resolve(),
  ]);
}

export async function clearOpenAiOAuthTokens(): Promise<void> {
  await Promise.all([
    safeDelete(SECRET_KEYS.openaiOAuthAccessToken),
    safeDelete(SECRET_KEYS.openaiOAuthRefreshToken),
    safeDelete(SECRET_KEYS.openaiOAuthExpiresAt),
    safeDelete(SECRET_KEYS.openaiOAuthGrantedScope),
  ]);
}

// Refresh is optional for local study. A network failure must not block app startup.
async function requestRefresh(endpoint: string, body: URLSearchParams) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function refreshGoogleOAuthIfNeeded(
  creds: CredentialsSnapshot,
  clientId: string,
): Promise<CredentialsSnapshot> {
  if (!creds.geminiOAuthRefreshToken || !clientId.trim()) {
    return creds;
  }
  if (creds.geminiOAuthAccessToken && creds.geminiOAuthExpiresAt > Date.now() + 120_000) {
    return creds;
  }

  const body = new URLSearchParams({
    client_id: clientId.trim(),
    grant_type: 'refresh_token',
    refresh_token: creds.geminiOAuthRefreshToken,
  });

  const data = await requestRefresh(GOOGLE_OAUTH_DISCOVERY.tokenEndpoint, body);
  if (!data?.access_token) return creds;

  await saveGoogleOAuthTokens({
    accessToken: data.access_token,
    expiresInSec: data.expires_in,
  });

  return {
    ...creds,
    geminiOAuthAccessToken: data.access_token,
    geminiOAuthExpiresAt: Date.now() + (data.expires_in ?? 3500) * 1000,
  };
}

export async function refreshOpenAiOAuthIfNeeded(
  creds: CredentialsSnapshot,
  clientId: string,
  tokenEndpoint: string = OPENAI_OAUTH_DISCOVERY_FALLBACK.tokenEndpoint,
): Promise<CredentialsSnapshot> {
  if (!creds.openaiOAuthRefreshToken || !clientId.trim()) {
    return creds;
  }
  if (creds.openaiOAuthAccessToken && creds.openaiOAuthExpiresAt > Date.now() + 120_000) {
    return creds;
  }

  const body = new URLSearchParams({
    client_id: clientId.trim(),
    grant_type: 'refresh_token',
    refresh_token: creds.openaiOAuthRefreshToken,
  });

  const data = await requestRefresh(tokenEndpoint, body);
  if (!data?.access_token) return creds;

  await saveOpenAiOAuthTokens({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresInSec: data.expires_in,
    scope: data.scope,
  });

  return {
    ...creds,
    openaiOAuthAccessToken: data.access_token,
    openaiOAuthRefreshToken: data.refresh_token ?? creds.openaiOAuthRefreshToken,
    openaiOAuthExpiresAt: Date.now() + (data.expires_in ?? 3500) * 1000,
    openaiOAuthGrantedScope: data.scope ?? creds.openaiOAuthGrantedScope,
  };
}
