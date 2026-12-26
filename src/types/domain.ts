import { z } from 'zod';

export type LanguageCode = 'en' | 'ja' | 'es' | 'de' | 'fr';

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export type MorphemeType = 'prefix' | 'root' | 'suffix' | 'stem' | 'radical';

export type WordCardStatus = 'active' | 'skipped_known' | 'buffer';

export type MediaAssetKind =
  | 'word_image'
  | 'word_tts'
  | 'example_tts'
  | 'scene_image'
  | 'scene_tts'
  | 'scene_sound';

export type MediaGenerationStatus = 'pending' | 'generating' | 'ready' | 'failed';

export type PackStatus = 'pending' | 'partial' | 'ready' | 'completed';

export type PendingJobType =
  | 'generate_word_media'
  | 'generate_example_tts'
  | 'generate_scene_card'
  | 'prefetch_daily_pack';

export type PendingJobStatus = 'queued' | 'running' | 'failed' | 'done';

export type LLMProviderId =
  | 'gemini_api'
  | 'gemini_oauth'
  | 'openai_api'
  | 'openai_oauth'
  | 'anthropic_api';
export type ImageProviderId = 'cloudflare_image' | 'gemini_image' | 'openai_image';
export type TTSProviderId = 'gemini_tts';
export type SoundProviderId = 'freesound';

export interface LearningProfile {
  id: number;
  languageCode: LanguageCode;
  cefrLevel: CefrLevel;
  interests: string[];
  goalText: string;
  dailyWordTarget: number; // default 10, increments of 5
  dailyReviewCap: number; // default 25
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderConfig {
  llmProvider: LLMProviderId;
  llmModel: string;
  imageProvider: ImageProviderId;
  imageModel: string;
  ttsProvider: TTSProviderId;
  ttsModel: string;
  ttsVoice: string;
  soundProvider: SoundProviderId;
  cloudflareAccountId: string;
  googleOAuthClientId: string;
  openaiOAuthClientId: string;
  updatedAt: string;
}

export interface Morpheme {
  id: number;
  languageCode: LanguageCode;
  canonicalKey: string; // e.g. "en:root:tract"
  displayForm: string; // e.g. "tract"
  type: MorphemeType;
  allomorphs: string[];
  coreMeaning: string;
  cognitiveNote: string | null;
  createdAt: string;
}

export interface WordExample {
  id: number;
  wordCardId: number;
  sortOrder: number;
  sentence: string;
  translation: string;
  ttsAssetId: number | null;
}

export interface WordCard {
  id: number;
  batchId: number;
  languageCode: LanguageCode;
  lemma: string;
  phonetic: string | null;
  partOfSpeech: string;
  coreMeaningKo: string;
  etymologySummary: string;
  cognitiveNuance: string | null;
  imagePrompt: string;
  imageAssetId: number | null;
  ttsAssetId: number | null;
  status: WordCardStatus;
  mediaStatus: MediaGenerationStatus;
  sortOrder: number;
  learnedAt: string | null;
  createdAt: string;
}

export interface WordMemory {
  wordCardId: number;
  memoryText: string;
  updatedAt: string;
}

export interface ThemeBatch {
  id: number;
  packId: number;
  batchIndex: number; // 0, 1, ... (5 words per batch)
  themeTitle: string;
  themeDescription: string;
  createdAt: string;
}

export interface DailyPack {
  id: number;
  targetDate: string; // YYYY-MM-DD
  languageCode: LanguageCode;
  targetWordCount: number;
  packStatus: PackStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SceneCard {
  id: number;
  batchId: number;
  sceneText: string;
  sceneTranslation: string;
  imagePrompt: string;
  soundQuery: string;
  imageAssetId: number | null;
  ttsAssetId: number | null;
  soundAssetId: number | null;
  soundAttribution: string | null;
  generationStatus: MediaGenerationStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: number;
  kind: MediaAssetKind;
  localUri: string;
  mimeType: string;
  provider: string;
  promptOrQuery: string;
  bytes: number;
  createdAt: string;
}

export interface SrsCardRecord {
  wordCardId: number;
  dueAt: string; // ISO string
  lastReviewAt: string | null;
  stability: number;
  stabilityFast: number;
  difficulty: number;
  scheduledDays: number;
  learningStep: number;
  reps: number;
  lapses: number;
  state: number; // 0=New, 1=Learning, 2=Review, 3=Relearning
  updatedAt: string;
}

export interface QuizSession {
  id: number;
  targetDate: string;
  startedAt: string;
  completedAt: string | null;
  totalQuestions: number;
  correctCount: number;
}

export interface QuizAttempt {
  id: number;
  sessionId: number;
  wordCardId: number;
  isReviewWord: boolean;
  promptSentence: string;
  translationHint: string;
  expectedForms: string[];
  userAnswer: string;
  isCorrect: boolean;
  matchKind: 'exact' | 'inflection' | 'typo' | 'wrong';
  usedHint: boolean;
  inferredRating: 1 | 2 | 3 | 4;
  manualOverrideRating: 1 | 2 | 3 | 4 | null;
  responseMs: number;
  createdAt: string;
}

export interface PendingJob {
  id: number;
  jobType: PendingJobType;
  payloadJson: string;
  status: PendingJobStatus;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// Zod Schemas for Structured LLM Outputs (used in Phase 2-4)
// ============================================================

const NullableString = z
  .string()
  .nullable()
  .optional()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : null));

export const MorphemeBreakdownSchema = z.object({
  canonicalKey: z
    .string()
    .describe('Normalized key like "en:prefix:sub-", "en:root:tract", "en:suffix:-ion"'),
  displayForm: z.string().describe('Human-readable morpheme, e.g. "sub-", "tract"'),
  type: z.enum(['prefix', 'root', 'suffix', 'stem', 'radical']),
  allomorphs: z.array(z.string()).default([]),
  coreMeaning: z.string().describe('Core meaning in Korean'),
  cognitiveNote: NullableString.describe(
    'Cognitive-linguistic image schema explanation in Korean for abstract affixes/roots',
  ),
});

export const GeneratedWordSchema = z.object({
  lemma: z.string(),
  phonetic: NullableString,
  partOfSpeech: z.string(),
  coreMeaningKo: z.string(),
  etymologySummary: z.string(),
  cognitiveNuance: NullableString,
  imagePrompt: z.string().describe('Vivid concrete English prompt representing the core meaning'),
  morphemes: z.array(MorphemeBreakdownSchema).default([]),
  examples: z
    .array(
      z.object({
        sentence: z.string(),
        translation: z.string(),
      }),
    )
    .default([])
    .transform((items) => items.slice(0, 3)),
});

export const GeneratedThemeBatchSchema = z.object({
  themeTitle: z.string(),
  themeDescription: z.string(),
  activeWords: z
    .array(GeneratedWordSchema)
    .min(5)
    .transform((items) => items.slice(0, 5)),
  bufferWords: z
    .array(GeneratedWordSchema)
    .default([])
    .transform((items) => items.slice(0, 3)),
});

export const GeneratedSceneCardSchema = z.object({
  sceneText: z
    .string()
    .describe('1 to 3 natural English sentences weaving all 5 target words and user memories'),
  sceneTranslation: z.string().describe('Natural Korean translation'),
  imagePrompt: z.string().describe('Cinematic English image prompt illustrating the exact scene'),
  soundQueries: z
    .array(z.string())
    .min(1)
    .max(3)
    .describe('Short Freesound ambient/SFX search queries in English, e.g. "rainy cafe ambience"'),
});

export const GeneratedQuizQuestionSchema = z.object({
  wordCardId: z.number(),
  promptSentence: z
    .string()
    .describe('Fresh English sentence with target word replaced by ____'),
  translationHint: z.string().describe('Natural Korean translation without revealing English word'),
  expectedForms: z
    .array(z.string())
    .min(1)
    .describe('Primary inflected answer first, plus acceptable lemma/inflection variants'),
});

export const GeneratedQuizBatchSchema = z.object({
  questions: z.array(GeneratedQuizQuestionSchema),
});

export type GeneratedThemeBatch = z.infer<typeof GeneratedThemeBatchSchema>;
export type GeneratedSceneCard = z.infer<typeof GeneratedSceneCardSchema>;
export type GeneratedQuizBatch = z.infer<typeof GeneratedQuizBatchSchema>;
