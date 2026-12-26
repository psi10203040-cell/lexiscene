import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getDb } from '@/db/client';
import {
  getLearningProfile,
  getProviderConfig,
  updateLearningProfile,
  updateProviderConfig,
} from '@/db/profileRepo';
import { countDueReviewCards } from '@/db/srsRepo';
import { getDashboardCounts, type DashboardCounts } from '@/db/vocabRepo';
import {
  clearGoogleOAuthTokens,
  clearOpenAiOAuthTokens,
  loadCredentials,
  refreshGoogleOAuthIfNeeded,
  refreshOpenAiOAuthIfNeeded,
  saveGoogleOAuthTokens,
  saveOpenAiOAuthTokens,
  saveSecret,
  type CredentialsSnapshot,
  type SecretKeyName,
} from '@/providers/credentials';
import { getProviderReadiness } from '@/providers/registry';
import type { LearningProfile, ProviderConfig } from '@/types/domain';

interface AppContextValue {
  isReady: boolean;
  bootError: string | null;
  profile: LearningProfile | null;
  providerConfig: ProviderConfig | null;
  credentials: CredentialsSnapshot;
  stats: DashboardCounts;
  dueReviewCount: number;
  readiness: ReturnType<typeof getProviderReadiness>;
  saveProfile: (
    patch: Partial<
      Pick<
        LearningProfile,
        | 'languageCode'
        | 'cefrLevel'
        | 'interests'
        | 'goalText'
        | 'dailyWordTarget'
        | 'dailyReviewCap'
        | 'onboardingCompleted'
      >
    >,
  ) => Promise<void>;
  saveProviders: (patch: Partial<Omit<ProviderConfig, 'updatedAt'>>) => Promise<void>;
  updateSecret: (key: SecretKeyName, value: string) => Promise<void>;
  storeOAuthTokens: (tokens: {
    accessToken: string;
    refreshToken?: string;
    expiresInSec?: number;
  }) => Promise<void>;
  disconnectOAuth: () => Promise<void>;
  storeOpenAiOAuthTokens: (tokens: {
    accessToken: string;
    refreshToken?: string;
    expiresInSec?: number;
    scope?: string;
  }) => Promise<void>;
  disconnectOpenAiOAuth: () => Promise<void>;
  refreshAll: () => Promise<void>;
}

const EMPTY_CREDENTIALS: CredentialsSnapshot = {
  geminiApiKey: '',
  geminiOAuthAccessToken: '',
  geminiOAuthRefreshToken: '',
  geminiOAuthExpiresAt: 0,
  openaiApiKey: '',
  openaiOAuthAccessToken: '',
  openaiOAuthRefreshToken: '',
  openaiOAuthExpiresAt: 0,
  openaiOAuthGrantedScope: '',
  anthropicApiKey: '',
  cloudflareApiToken: '',
  freesoundApiKey: '',
};

const EMPTY_STATS: DashboardCounts = {
  totalLearnedWords: 0,
  totalUnlockedMorphemes: 0,
  totalSceneCards: 0,
  queuedJobs: 0,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [profile, setProfile] = useState<LearningProfile | null>(null);
  const [providerConfig, setProviderConfig] = useState<ProviderConfig | null>(null);
  const [credentials, setCredentials] = useState<CredentialsSnapshot>(EMPTY_CREDENTIALS);
  const [stats, setStats] = useState<DashboardCounts>(EMPTY_STATS);
  const [dueReviewCount, setDueReviewCount] = useState(0);

  const refreshAll = useCallback(async () => {
    const db = await getDb();
    const [loadedProfile, loadedConfig, loadedCreds, loadedStats, dueCount] = await Promise.all([
      getLearningProfile(db),
      getProviderConfig(db),
      loadCredentials(),
      getDashboardCounts(db),
      countDueReviewCards(db, new Date().toISOString()),
    ]);

    const afterGoogleRefresh = await refreshGoogleOAuthIfNeeded(
      loadedCreds,
      loadedConfig.googleOAuthClientId,
    );
    const freshCreds = await refreshOpenAiOAuthIfNeeded(
      afterGoogleRefresh,
      loadedConfig.openaiOAuthClientId,
    );

    setProfile(loadedProfile);
    setProviderConfig(loadedConfig);
    setCredentials(freshCreds);
    setStats(loadedStats);
    setDueReviewCount(dueCount);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refreshAll();
        if (active) {
          setIsReady(true);
        }
      } catch (err) {
        if (active) {
          setBootError(err instanceof Error ? err.message : String(err));
          setIsReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshAll]);

  const saveProfile = useCallback(
    async (
      patch: Partial<
        Pick<
          LearningProfile,
          | 'languageCode'
          | 'cefrLevel'
          | 'interests'
          | 'goalText'
          | 'dailyWordTarget'
          | 'dailyReviewCap'
          | 'onboardingCompleted'
        >
      >,
    ) => {
      const db = await getDb();
      const updated = await updateLearningProfile(db, patch);
      setProfile(updated);
    },
    [],
  );

  const saveProviders = useCallback(async (patch: Partial<Omit<ProviderConfig, 'updatedAt'>>) => {
    const db = await getDb();
    const updated = await updateProviderConfig(db, patch);
    setProviderConfig(updated);
  }, []);

  const updateSecret = useCallback(async (key: SecretKeyName, value: string) => {
    await saveSecret(key, value);
    const loaded = await loadCredentials();
    setCredentials(loaded);
  }, []);

  const storeOAuthTokens = useCallback(
    async (tokens: { accessToken: string; refreshToken?: string; expiresInSec?: number }) => {
      await saveGoogleOAuthTokens(tokens);
      const loaded = await loadCredentials();
      setCredentials(loaded);
    },
    [],
  );

  const disconnectOAuth = useCallback(async () => {
    await clearGoogleOAuthTokens();
    const loaded = await loadCredentials();
    setCredentials(loaded);
  }, []);

  const storeOpenAiOAuthTokens = useCallback(
    async (tokens: {
      accessToken: string;
      refreshToken?: string;
      expiresInSec?: number;
      scope?: string;
    }) => {
      await saveOpenAiOAuthTokens(tokens);
      const loaded = await loadCredentials();
      setCredentials(loaded);
    },
    [],
  );

  const disconnectOpenAiOAuth = useCallback(async () => {
    await clearOpenAiOAuthTokens();
    const loaded = await loadCredentials();
    setCredentials(loaded);
  }, []);

  const readiness = useMemo(() => {
    if (!providerConfig) {
      return {
        llmReady: false,
        imageReady: false,
        ttsReady: false,
        soundReady: false,
        allReady: false,
      };
    }
    return getProviderReadiness(providerConfig, credentials);
  }, [providerConfig, credentials]);

  const value = useMemo<AppContextValue>(
    () => ({
      isReady,
      bootError,
      profile,
      providerConfig,
      credentials,
      stats,
      dueReviewCount,
      readiness,
      saveProfile,
      saveProviders,
      updateSecret,
      storeOAuthTokens,
      disconnectOAuth,
      storeOpenAiOAuthTokens,
      disconnectOpenAiOAuth,
      refreshAll,
    }),
    [
      isReady,
      bootError,
      profile,
      providerConfig,
      credentials,
      stats,
      dueReviewCount,
      readiness,
      saveProfile,
      saveProviders,
      updateSecret,
      storeOAuthTokens,
      disconnectOAuth,
      storeOpenAiOAuthTokens,
      disconnectOpenAiOAuth,
      refreshAll,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
