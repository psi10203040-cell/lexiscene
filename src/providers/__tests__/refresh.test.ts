import { afterEach, expect, it, vi } from 'vitest';
import { loadCredentials, refreshGoogleOAuthIfNeeded, refreshOpenAiOAuthIfNeeded } from '../credentials';

vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('keeps local startup available when refresh is offline or returns invalid JSON', async () => {
  const creds = {
    ...await loadCredentials(), geminiOAuthRefreshToken: 'test', openaiOAuthRefreshToken: 'test',
  };
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response('unavailable')));
  expect(await refreshGoogleOAuthIfNeeded(creds, 'test')).toBe(creds);
  expect(await refreshOpenAiOAuthIfNeeded(creds, 'test')).toBe(creds);
});

it('aborts a stalled token request', async () => {
  vi.useFakeTimers();
  const creds = { ...await loadCredentials(), openaiOAuthRefreshToken: 'test' };
  vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  const pending = refreshOpenAiOAuthIfNeeded(creds, 'test');
  await vi.advanceTimersByTimeAsync(8000);
  expect(await pending).toBe(creds);
});
