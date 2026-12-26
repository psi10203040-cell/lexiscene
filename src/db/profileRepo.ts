import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  CefrLevel,
  ImageProviderId,
  LanguageCode,
  LearningProfile,
  LLMProviderId,
  ProviderConfig,
  SoundProviderId,
  TTSProviderId,
} from '@/types/domain';

interface ProfileRow {
  id: number;
  language_code: string;
  cefr_level: string;
  interests_json: string;
  goal_text: string;
  daily_word_target: number;
  daily_review_cap: number;
  onboarding_completed: number;
  created_at: string;
  updated_at: string;
}

interface ProviderConfigRow {
  id: number;
  llm_provider: string;
  llm_model: string;
  image_provider: string;
  image_model: string;
  tts_provider: string;
  tts_model: string;
  tts_voice: string;
  sound_provider: string;
  cloudflare_account_id: string;
  google_oauth_client_id: string;
  openai_oauth_client_id: string;
  updated_at: string;
}

function mapProfile(row: ProfileRow): LearningProfile {
  let interests: string[] = [];
  try {
    const parsed = JSON.parse(row.interests_json);
    if (Array.isArray(parsed)) {
      interests = parsed.map(String);
    }
  } catch {
    interests = [];
  }

  return {
    id: row.id,
    languageCode: row.language_code as LanguageCode,
    cefrLevel: row.cefr_level as CefrLevel,
    interests,
    goalText: row.goal_text,
    dailyWordTarget: row.daily_word_target,
    dailyReviewCap: row.daily_review_cap,
    onboardingCompleted: row.onboarding_completed === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProviderConfig(row: ProviderConfigRow): ProviderConfig {
  return {
    llmProvider: row.llm_provider as LLMProviderId,
    llmModel: row.llm_model,
    imageProvider: row.image_provider as ImageProviderId,
    imageModel: row.image_model,
    ttsProvider: 'gemini_tts',
    ttsModel: row.tts_model.startsWith('gemini-') ? row.tts_model : 'gemini-3.8-flash-tts',
    ttsVoice: row.tts_voice || 'Kore',
    soundProvider: row.sound_provider as SoundProviderId,
    cloudflareAccountId: row.cloudflare_account_id ?? '',
    googleOAuthClientId: row.google_oauth_client_id,
    openaiOAuthClientId: row.openai_oauth_client_id ?? '',
    updatedAt: row.updated_at,
  };
}

export async function getLearningProfile(db: SQLiteDatabase): Promise<LearningProfile> {
  const row = await db.getFirstAsync<ProfileRow>('SELECT * FROM learning_profile WHERE id = 1');
  if (!row) {
    throw new Error('Learning profile singleton row is missing.');
  }
  return mapProfile(row);
}

export async function updateLearningProfile(
  db: SQLiteDatabase,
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
): Promise<LearningProfile> {
  const current = await getLearningProfile(db);
  const next: LearningProfile = {
    ...current,
    ...patch,
    dailyWordTarget:
      patch.dailyWordTarget !== undefined
        ? Math.max(5, Math.round(patch.dailyWordTarget / 5) * 5)
        : current.dailyWordTarget,
    dailyReviewCap:
      patch.dailyReviewCap !== undefined
        ? Math.max(5, Math.min(100, Math.round(patch.dailyReviewCap)))
        : current.dailyReviewCap,
    updatedAt: new Date().toISOString(),
  };

  await db.runAsync(
    `UPDATE learning_profile
     SET language_code = ?,
         cefr_level = ?,
         interests_json = ?,
         goal_text = ?,
         daily_word_target = ?,
         daily_review_cap = ?,
         onboarding_completed = ?,
         updated_at = ?
     WHERE id = 1`,
    next.languageCode,
    next.cefrLevel,
    JSON.stringify(next.interests),
    next.goalText,
    next.dailyWordTarget,
    next.dailyReviewCap,
    next.onboardingCompleted ? 1 : 0,
    next.updatedAt,
  );

  return next;
}

export async function getProviderConfig(db: SQLiteDatabase): Promise<ProviderConfig> {
  const row = await db.getFirstAsync<ProviderConfigRow>(
    'SELECT * FROM provider_configs WHERE id = 1',
  );
  if (!row) {
    throw new Error('Provider config singleton row is missing.');
  }
  return mapProviderConfig(row);
}

export async function updateProviderConfig(
  db: SQLiteDatabase,
  patch: Partial<Omit<ProviderConfig, 'updatedAt'>>,
): Promise<ProviderConfig> {
  const current = await getProviderConfig(db);
  const next: ProviderConfig = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  await db.runAsync(
    `UPDATE provider_configs
     SET llm_provider = ?,
         llm_model = ?,
         image_provider = ?,
         image_model = ?,
         tts_provider = ?,
         tts_model = ?,
         tts_voice = ?,
         sound_provider = ?,
         cloudflare_account_id = ?,
         google_oauth_client_id = ?,
         openai_oauth_client_id = ?,
         updated_at = ?
     WHERE id = 1`,
    next.llmProvider,
    next.llmModel,
    next.imageProvider,
    next.imageModel,
    'gemini_tts',
    next.ttsModel,
    next.ttsVoice,
    next.soundProvider,
    next.cloudflareAccountId,
    next.googleOAuthClientId,
    next.openaiOAuthClientId,
    next.updatedAt,
  );

  return next;
}
