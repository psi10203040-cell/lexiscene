import type { SQLiteDatabase } from 'expo-sqlite';
import { z } from 'zod';
import {
  addDaysToDateString,
  appendGeneratedWordsToBatch,
  createOrGetDailyPack,
  createOrGetThemeBatchHeader,
  getHydratedDailyPack,
  getHydratedWordCardById,
  getKnownOrActiveLemmas,
  insertMediaAsset,
  updateDailyPackStatus,
  updateExampleTtsAsset,
  updateWordMedia,
  type HydratedDailyPack,
  type HydratedWordCard,
} from '@/db/vocabRepo';
import type { ActiveProviderBundle } from '@/providers/registry';
import { saveBase64MediaFile } from '@/storage/mediaStore';
import {
  GeneratedWordSchema,
  type LearningProfile,
} from '@/types/domain';
import { ensureEnglishImagePrompt } from './imagePromptTranslator';
import {
  buildThemePlanPrompts,
  buildWordDetailsChunkPrompts,
  THEME_PLAN_JSON_SCHEMA,
  WORD_DETAILS_CHUNK_JSON_SCHEMA,
} from './prompts';

const ThemePlanSchema = z.object({
  themeTitle: z.string(),
  themeDescription: z.string(),
  activeLemmas: z
    .array(z.string())
    .min(1)
    .transform((list) => list.map((w) => w.trim()).filter(Boolean).slice(0, 5)),
  bufferLemmas: z
    .array(z.string())
    .default([])
    .transform((list) => list.map((w) => w.trim()).filter(Boolean).slice(0, 3)),
});

const WordDetailsChunkSchema = z.object({
  words: z.array(GeneratedWordSchema).min(1),
});

export interface PackProgressEvent {
  stage: 'text' | 'priority_media' | 'background_media' | 'done';
  message: string;
  pack: HydratedDailyPack | null;
}

export async function ensureWordMedia(
  db: SQLiteDatabase,
  word: HydratedWordCard,
  bundle: ActiveProviderBundle,
): Promise<HydratedWordCard> {
  if (word.imageUri && word.ttsUri && word.mediaStatus === 'ready') {
    return word;
  }

  await updateWordMedia(db, word.id, { mediaStatus: 'generating' });

  try {
    let imageAssetId = word.imageAssetId ?? undefined;
    let ttsAssetId = word.ttsAssetId ?? undefined;

    const tasks: Array<Promise<void>> = [];

    if (!word.imageUri) {
      tasks.push(
        (async () => {
          const englishPrompt = await ensureEnglishImagePrompt({
            prompt: word.imagePrompt,
            llm: bundle.llm,
          });
          const img = await bundle.image.generateImage({
            prompt: englishPrompt,
            aspectRatio: '1:1',
          });
          const saved = saveBase64MediaFile({
            kind: 'word_image',
            fileStem: `word_${word.id}_${word.lemma}`,
            base64: img.base64,
            mimeType: img.mimeType,
          });
          const asset = await insertMediaAsset(db, {
            kind: 'word_image',
            localUri: saved.localUri,
            mimeType: img.mimeType,
            provider: bundle.image.id,
            promptOrQuery: englishPrompt,
            bytes: saved.bytes,
          });
          imageAssetId = asset.id;
        })(),
      );
    }

    if (!word.ttsUri) {
      tasks.push(
        (async () => {
          const audio = await bundle.tts.synthesizeSpeech({
            text: word.lemma,
            style: 'clear, articulate native English pronunciation of a single vocabulary word',
          });
          const saved = saveBase64MediaFile({
            kind: 'word_tts',
            fileStem: `tts_${word.id}_${word.lemma}`,
            base64: audio.base64,
            mimeType: audio.mimeType,
          });
          const asset = await insertMediaAsset(db, {
            kind: 'word_tts',
            localUri: saved.localUri,
            mimeType: audio.mimeType,
            provider: bundle.tts.id,
            promptOrQuery: word.lemma,
            bytes: saved.bytes,
          });
          ttsAssetId = asset.id;
        })(),
      );
    }

    await Promise.all(tasks);
    await updateWordMedia(db, word.id, {
      imageAssetId,
      ttsAssetId,
      mediaStatus: 'ready',
    });

    const refreshed = await getHydratedWordCardById(db, word.id);
    return refreshed ?? word;
  } catch (err) {
    await updateWordMedia(db, word.id, { mediaStatus: 'failed' });
    throw err;
  }
}

export async function regenerateWordImage(
  db: SQLiteDatabase,
  word: HydratedWordCard,
  bundle: ActiveProviderBundle,
  extraHint?: string,
): Promise<HydratedWordCard> {
  const rawPrompt = extraHint?.trim()
    ? `${word.imagePrompt}. Additional visual direction: ${extraHint.trim()}`
    : `${word.imagePrompt}. Alternative fresh composition and perspective.`;
  const prompt = await ensureEnglishImagePrompt({
    prompt: rawPrompt,
    llm: bundle.llm,
  });

  const img = await bundle.image.generateImage({ prompt, aspectRatio: '1:1' });
  const saved = saveBase64MediaFile({
    kind: 'word_image',
    fileStem: `word_${word.id}_${word.lemma}_regen`,
    base64: img.base64,
    mimeType: img.mimeType,
  });
  const asset = await insertMediaAsset(db, {
    kind: 'word_image',
    localUri: saved.localUri,
    mimeType: img.mimeType,
    provider: bundle.image.id,
    promptOrQuery: prompt,
    bytes: saved.bytes,
  });
  await updateWordMedia(db, word.id, { imageAssetId: asset.id, mediaStatus: 'ready' });
  return (await getHydratedWordCardById(db, word.id)) ?? word;
}

export async function generateExampleTtsOnDemand(
  db: SQLiteDatabase,
  exampleId: number,
  sentence: string,
  bundle: ActiveProviderBundle,
): Promise<string> {
  const audio = await bundle.tts.synthesizeSpeech({
    text: sentence,
    style: 'natural conversational native English reading',
  });
  const saved = saveBase64MediaFile({
    kind: 'example_tts',
    fileStem: `ex_${exampleId}`,
    base64: audio.base64,
    mimeType: audio.mimeType,
  });
  const asset = await insertMediaAsset(db, {
    kind: 'example_tts',
    localUri: saved.localUri,
    mimeType: audio.mimeType,
    provider: bundle.tts.id,
    promptOrQuery: sentence,
    bytes: saved.bytes,
  });
  await updateExampleTtsAsset(db, exampleId, asset.id);
  return saved.localUri;
}

async function generateSingleBatchProgressively(params: {
  db: SQLiteDatabase;
  packId: number;
  batchIndex: number;
  totalBatches: number;
  profile: LearningProfile;
  bundle: ActiveProviderBundle;
  targetDate: string;
  existingThemeTitles: string[];
  emitEarlyReady: boolean;
  onProgress?: (event: PackProgressEvent) => void;
}): Promise<HydratedDailyPack> {
  const {
    db,
    packId,
    batchIndex,
    totalBatches,
    profile,
    bundle,
    targetDate,
    existingThemeTitles,
    emitEarlyReady,
    onProgress,
  } = params;

  const excludedLemmas = await getKnownOrActiveLemmas(db, profile.languageCode);

  onProgress?.({
    stage: 'text',
    message: `배치 ${batchIndex + 1}/${totalBatches}: 테마와 5단어 목록 선정 중...`,
    pack: await getHydratedDailyPack(db, targetDate),
  });

  // Step 1: Tiny fast call (~150 tokens, ~2s) for theme + 5 active + 2 buffer lemmas
  const planPrompts = buildThemePlanPrompts({
    profile,
    excludedLemmas,
    batchIndex,
    totalBatches,
    existingThemeTitles,
  });
  const plan = await bundle.llm.generateStructured({
    systemInstruction: planPrompts.systemInstruction,
    prompt: planPrompts.prompt,
    jsonSchema: THEME_PLAN_JSON_SCHEMA,
    schema: ThemePlanSchema,
    temperature: 0.6,
  });

  existingThemeTitles.push(plan.themeTitle);

  const batchId = await createOrGetThemeBatchHeader(db, {
    packId,
    batchIndex,
    themeTitle: plan.themeTitle,
    themeDescription: plan.themeDescription,
  });

  // Step 2: Generate first 2 words (~700 tokens, ~3s) so learner starts immediately!
  const firstLemmas = plan.activeLemmas.slice(0, 2);
  const restLemmas = plan.activeLemmas.slice(2);

  if (firstLemmas.length > 0) {
    onProgress?.({
      stage: 'text',
      message: `테마 "${plan.themeTitle}" — 1~2번 단어 어원·예문 생성 중...`,
      pack: await getHydratedDailyPack(db, targetDate),
    });

    const chunk1Prompts = buildWordDetailsChunkPrompts({
      profile,
      themeTitle: plan.themeTitle,
      themeDescription: plan.themeDescription,
      lemmas: firstLemmas,
    });
    const chunk1 = await bundle.llm.generateStructured({
      systemInstruction: chunk1Prompts.systemInstruction,
      prompt: chunk1Prompts.prompt,
      jsonSchema: WORD_DETAILS_CHUNK_JSON_SCHEMA,
      schema: WordDetailsChunkSchema,
      temperature: 0.5,
    });

    await appendGeneratedWordsToBatch(db, {
      batchId,
      languageCode: profile.languageCode,
      words: chunk1.words,
      status: 'active',
      startSortOrder: 0,
    });
  }

  await updateDailyPackStatus(db, packId, 'partial');
  let hydrated = await getHydratedDailyPack(db, targetDate);

  // Immediately hydrate priority Words #1-2 media so screen opens fast with image + TTS!
  if (emitEarlyReady && hydrated) {
    const batch = hydrated.batches.find((b) => b.id === batchId);
    const priorityWords = batch?.activeWords.slice(0, 2) ?? [];
    if (priorityWords.length > 0) {
      onProgress?.({
        stage: 'priority_media',
        message: '1~2번 단어의 심상 이미지와 원어민 발음을 준비 중...',
        pack: hydrated,
      });
      await Promise.all(priorityWords.map((w) => ensureWordMedia(db, w, bundle).catch(() => w)));
      hydrated = (await getHydratedDailyPack(db, targetDate)) ?? hydrated;
      onProgress?.({
        stage: 'background_media',
        message: '학습을 시작할 수 있어요! 나머지 단어를 백그라운드에서 준비 중...',
        pack: hydrated,
      });
    }
  }

  // Step 3: Generate remaining 3 active words in a small fast call
  if (restLemmas.length > 0) {
    const chunk2Prompts = buildWordDetailsChunkPrompts({
      profile,
      themeTitle: plan.themeTitle,
      themeDescription: plan.themeDescription,
      lemmas: restLemmas,
    });
    const chunk2 = await bundle.llm.generateStructured({
      systemInstruction: chunk2Prompts.systemInstruction,
      prompt: chunk2Prompts.prompt,
      jsonSchema: WORD_DETAILS_CHUNK_JSON_SCHEMA,
      schema: WordDetailsChunkSchema,
      temperature: 0.5,
    });

    await appendGeneratedWordsToBatch(db, {
      batchId,
      languageCode: profile.languageCode,
      words: chunk2.words,
      status: 'active',
      startSortOrder: firstLemmas.length,
    });
  }

  // Step 4: Generate 2 buffer words for "이미 알고 있음" replacement
  if (plan.bufferLemmas.length > 0) {
    try {
      const bufPrompts = buildWordDetailsChunkPrompts({
        profile,
        themeTitle: plan.themeTitle,
        themeDescription: plan.themeDescription,
        lemmas: plan.bufferLemmas,
      });
      const bufChunk = await bundle.llm.generateStructured({
        systemInstruction: bufPrompts.systemInstruction,
        prompt: bufPrompts.prompt,
        jsonSchema: WORD_DETAILS_CHUNK_JSON_SCHEMA,
        schema: WordDetailsChunkSchema,
        temperature: 0.5,
      });
      await appendGeneratedWordsToBatch(db, {
        batchId,
        languageCode: profile.languageCode,
        words: bufChunk.words,
        status: 'buffer',
        startSortOrder: 100,
      });
    } catch {
      // Buffer words are non-fatal
    }
  }

  const finalHydrated = await getHydratedDailyPack(db, targetDate);
  if (!finalHydrated) {
    throw new Error('Daily pack could not be hydrated after generation.');
  }
  return finalHydrated;
}

/**
 * Progressive Streaming Pack Generation:
 * Splits LLM calls into small 2-3 word chunks so Android OkHttp3 never hits HTTP/2 stream resets,
 * and opens Word #1 in ~5-8s while the remaining words & media stream in the background.
 */
export async function runProgressivePackGeneration(
  db: SQLiteDatabase,
  profile: LearningProfile,
  bundle: ActiveProviderBundle,
  targetDate: string,
  onProgress?: (event: PackProgressEvent) => void,
): Promise<HydratedDailyPack> {
  const packRecord = await createOrGetDailyPack(db, {
    targetDate,
    languageCode: profile.languageCode,
    targetWordCount: profile.dailyWordTarget,
  });

  const totalBatches = Math.max(1, Math.ceil(profile.dailyWordTarget / 5));
  let pack = await getHydratedDailyPack(db, targetDate);
  const existingThemeTitles = pack?.batches.map((b) => b.themeTitle) ?? [];

  for (let batchIndex = 0; batchIndex < totalBatches; batchIndex += 1) {
    const existingBatch = pack?.batches.find((b) => b.batchIndex === batchIndex);
    if (existingBatch && existingBatch.activeWords.length >= 5) {
      continue;
    }

    pack = await generateSingleBatchProgressively({
      db,
      packId: packRecord.id,
      batchIndex,
      totalBatches,
      profile,
      bundle,
      targetDate,
      existingThemeTitles,
      emitEarlyReady: batchIndex === 0,
      onProgress,
    });
  }

  if (!pack) {
    throw new Error('Daily pack generation produced no batches.');
  }

  // Sequentially hydrate remaining active words media
  const allActiveWords = pack.batches.flatMap((b) => b.activeWords);
  for (const word of allActiveWords) {
    if (word.mediaStatus === 'ready' && word.imageUri && word.ttsUri) continue;
    try {
      await ensureWordMedia(db, word, bundle);
      pack = (await getHydratedDailyPack(db, targetDate)) ?? pack;
      onProgress?.({
        stage: 'background_media',
        message: `"${word.lemma}" 미디어 준비 완료`,
        pack,
      });
    } catch {
      // Non-fatal: individual card can be retried when viewed
    }
  }

  await updateDailyPackStatus(db, pack.id, 'ready');
  const finalPack = (await getHydratedDailyPack(db, targetDate)) ?? pack;
  onProgress?.({
    stage: 'done',
    message: '오늘의 전체 학습 팩 준비가 완료되었습니다!',
    pack: finalPack,
  });
  return finalPack;
}

export async function prefetchFutureDailyPacks(
  db: SQLiteDatabase,
  profile: LearningProfile,
  bundle: ActiveProviderBundle,
  baseDate: string,
  daysAhead = 1,
  onStatus?: (message: string) => void,
): Promise<string[]> {
  const preparedDates: string[] = [];
  for (let offset = 1; offset <= daysAhead; offset += 1) {
    const targetDate = addDaysToDateString(baseDate, offset);
    onStatus?.(`${targetDate} 학습 팩을 미리 생성하는 중...`);
    await runProgressivePackGeneration(db, profile, bundle, targetDate, (ev) => {
      onStatus?.(`[${targetDate}] ${ev.message}`);
    });
    preparedDates.push(targetDate);
  }
  return preparedDates;
}
