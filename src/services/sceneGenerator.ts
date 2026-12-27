import type { SQLiteDatabase } from 'expo-sqlite';
import {
  claimPendingJob,
  enqueuePendingJob,
  getHydratedSceneCardByBatchId,
  insertMediaAsset,
  listQueuedPendingJobs,
  updatePendingJob,
  upsertSceneCard,
  type HydratedSceneCard,
} from '@/db/vocabRepo';
import type { ActiveProviderBundle } from '@/providers/registry';
import { downloadRemoteMediaFile, saveBase64MediaFile } from '@/storage/mediaStore';
import { GeneratedSceneCardSchema } from '@/types/domain';
import { ensureEnglishImagePrompt } from './imagePromptTranslator';
import { buildSceneCardPrompts, SCENE_CARD_JSON_SCHEMA } from './prompts';

export interface SceneGenerationProgress {
  stage: 'story' | 'media' | 'saving' | 'done' | 'queued_offline';
  message: string;
}

async function loadBatchWordsWithMemories(db: SQLiteDatabase, batchId: number) {
  const batch = await db.getFirstAsync<{ id: number; theme_title: string }>(
    'SELECT id, theme_title FROM theme_batches WHERE id = ?',
    batchId,
  );
  if (!batch) {
    throw new Error(`Theme batch ${batchId} not found.`);
  }

  const words = await db.getAllAsync<{
    id: number;
    lemma: string;
    core_meaning_ko: string;
    memory_text: string | null;
  }>(
    `SELECT wc.id, wc.lemma, wc.core_meaning_ko, wm.memory_text
     FROM word_cards wc
     LEFT JOIN word_memories wm ON wm.word_card_id = wc.id
     WHERE wc.batch_id = ? AND wc.status = 'active'
     ORDER BY wc.sort_order ASC`,
    batchId,
  );

  return {
    themeTitle: batch.theme_title,
    words: words.map((w) => ({
      id: w.id,
      lemma: w.lemma,
      coreMeaningKo: w.core_meaning_ko,
      memoryText: w.memory_text ?? '',
    })),
  };
}

export async function generateSceneCardForBatch(
  db: SQLiteDatabase,
  batchId: number,
  bundle: ActiveProviderBundle,
  onProgress?: (ev: SceneGenerationProgress) => void,
  queueOnFailure = true,
): Promise<HydratedSceneCard | null> {
  const { themeTitle, words } = await loadBatchWordsWithMemories(db, batchId);
  if (words.length === 0) return null;

  try {
    onProgress?.({
      stage: 'story',
      message: '개인 경험을 엮어 5단어 장면 문장을 만들고 있어요...',
    });

    const { systemInstruction, prompt } = buildSceneCardPrompts({ themeTitle, words });
    const generated = await bundle.llm.generateStructured({
      systemInstruction,
      prompt,
      jsonSchema: SCENE_CARD_JSON_SCHEMA,
      schema: GeneratedSceneCardSchema,
      temperature: 0.75,
    });

    onProgress?.({
      stage: 'media',
      message: '장면 프롬프트 영어 정제 및 이미지 · 원어민 발음 · 환경음 생성 중...',
    });

    const englishImagePrompt = await ensureEnglishImagePrompt({
      prompt: generated.imagePrompt,
      llm: bundle.llm,
    });

    const [imgResult, ttsResult, soundResult] = await Promise.all([
      bundle.image.generateImage({
        prompt: englishImagePrompt,
        aspectRatio: '16:9',
      }),
      bundle.tts.synthesizeSpeech({
        text: generated.sceneText,
        style: 'warm, expressive storytelling native English narration',
      }),
      bundle.sound
        .searchSound({ queries: generated.soundQueries, maxDurationSec: 45 })
        .catch(() => null),
    ]);

    onProgress?.({
      stage: 'saving',
      message: '장면 카드 미디어를 기기에 저장하고 있어요...',
    });

    const savedImg = saveBase64MediaFile({
      kind: 'scene_image',
      fileStem: `scene_b${batchId}`,
      base64: imgResult.base64,
      mimeType: imgResult.mimeType,
    });
    const imgAsset = await insertMediaAsset(db, {
      kind: 'scene_image',
      localUri: savedImg.localUri,
      mimeType: imgResult.mimeType,
      provider: bundle.image.id,
      promptOrQuery: englishImagePrompt,
      bytes: savedImg.bytes,
    });

    const savedTts = saveBase64MediaFile({
      kind: 'scene_tts',
      fileStem: `scene_tts_b${batchId}`,
      base64: ttsResult.base64,
      mimeType: ttsResult.mimeType,
    });
    const ttsAsset = await insertMediaAsset(db, {
      kind: 'scene_tts',
      localUri: savedTts.localUri,
      mimeType: ttsResult.mimeType,
      provider: bundle.tts.id,
      promptOrQuery: generated.sceneText,
      bytes: savedTts.bytes,
    });

    let soundAssetId: number | null = null;
    let soundAttribution: string | null = null;
    let usedSoundQuery = generated.soundQueries[0] ?? themeTitle;

    if (soundResult?.audioUrl) {
      try {
        const downloaded = await downloadRemoteMediaFile({
          kind: 'scene_sound',
          fileStem: `scene_sfx_b${batchId}`,
          url: soundResult.audioUrl,
          mimeType: soundResult.mimeType,
        });
        const soundAsset = await insertMediaAsset(db, {
          kind: 'scene_sound',
          localUri: downloaded.localUri,
          mimeType: soundResult.mimeType,
          provider: bundle.sound.id,
          promptOrQuery: soundResult.queryUsed,
          bytes: downloaded.bytes,
        });
        soundAssetId = soundAsset.id;
        soundAttribution = soundResult.attribution;
        usedSoundQuery = soundResult.queryUsed;
      } catch {
        // Freesound download is non-fatal; scene still renders with image + TTS
      }
    }

    await upsertSceneCard(db, {
      batchId,
      wordCardIds: words.map((w) => w.id),
      sceneText: generated.sceneText.trim(),
      sceneTranslation: generated.sceneTranslation.trim(),
      imagePrompt: englishImagePrompt,
      soundQuery: usedSoundQuery,
      imageAssetId: imgAsset.id,
      ttsAssetId: ttsAsset.id,
      soundAssetId,
      soundAttribution,
      generationStatus: 'ready',
    });

    const hydrated = await getHydratedSceneCardByBatchId(db, batchId);
    onProgress?.({ stage: 'done', message: '장면 카드가 완성되었습니다!' });
    return hydrated;
  } catch (err) {
    if (!queueOnFailure) throw err;
    await enqueuePendingJob(db, 'generate_scene_card', { batchId });
    onProgress?.({
      stage: 'queued_offline',
      message:
        '네트워크가 불안정해 장면 카드 생성을 대기 큐에 저장했습니다. 홈에서 다시 시도할 수 있습니다.',
    });
    throw err;
  }
}

export async function regenerateSceneCardPart(
  db: SQLiteDatabase,
  batchId: number,
  part: 'image' | 'sound' | 'all',
  bundle: ActiveProviderBundle,
  onProgress?: (ev: SceneGenerationProgress) => void,
): Promise<HydratedSceneCard | null> {
  if (part === 'all') {
    return generateSceneCardForBatch(db, batchId, bundle, onProgress);
  }

  const existing = await getHydratedSceneCardByBatchId(db, batchId);
  if (!existing) {
    return generateSceneCardForBatch(db, batchId, bundle, onProgress);
  }

  const { words } = await loadBatchWordsWithMemories(db, batchId);

  if (part === 'image') {
    const rawPrompt = `${existing.imagePrompt}. Fresh cinematic angle, rich atmospheric lighting.`;
    const prompt = await ensureEnglishImagePrompt({
      prompt: rawPrompt,
      llm: bundle.llm,
    });
    const imgResult = await bundle.image.generateImage({ prompt, aspectRatio: '16:9' });
    const saved = saveBase64MediaFile({
      kind: 'scene_image',
      fileStem: `scene_b${batchId}_regen`,
      base64: imgResult.base64,
      mimeType: imgResult.mimeType,
    });
    const imgAsset = await insertMediaAsset(db, {
      kind: 'scene_image',
      localUri: saved.localUri,
      mimeType: imgResult.mimeType,
      provider: bundle.image.id,
      promptOrQuery: prompt,
      bytes: saved.bytes,
    });
    await upsertSceneCard(db, {
      batchId,
      wordCardIds: words.map((w) => w.id),
      sceneText: existing.sceneText,
      sceneTranslation: existing.sceneTranslation,
      imagePrompt: existing.imagePrompt,
      soundQuery: existing.soundQuery,
      imageAssetId: imgAsset.id,
      ttsAssetId: existing.ttsAssetId,
      soundAssetId: existing.soundAssetId,
      soundAttribution: existing.soundAttribution,
      generationStatus: 'ready',
    });
    return getHydratedSceneCardByBatchId(db, batchId);
  }

  // part === 'sound'
  const soundMatch = await bundle.sound.searchSound({
    queries: [`${existing.soundQuery} ambience`, existing.soundQuery, 'calm atmosphere'],
    maxDurationSec: 45,
  });
  const downloaded = await downloadRemoteMediaFile({
    kind: 'scene_sound',
    fileStem: `scene_sfx_b${batchId}_regen`,
    url: soundMatch.audioUrl,
    mimeType: soundMatch.mimeType,
  });
  const soundAsset = await insertMediaAsset(db, {
    kind: 'scene_sound',
    localUri: downloaded.localUri,
    mimeType: soundMatch.mimeType,
    provider: bundle.sound.id,
    promptOrQuery: soundMatch.queryUsed,
    bytes: downloaded.bytes,
  });

  await upsertSceneCard(db, {
    batchId,
    wordCardIds: words.map((w) => w.id),
    sceneText: existing.sceneText,
    sceneTranslation: existing.sceneTranslation,
    imagePrompt: existing.imagePrompt,
    soundQuery: soundMatch.queryUsed,
    imageAssetId: existing.imageAssetId,
    ttsAssetId: existing.ttsAssetId,
    soundAssetId: soundAsset.id,
    soundAttribution: soundMatch.attribution,
    generationStatus: 'ready',
  });
  return getHydratedSceneCardByBatchId(db, batchId);
}

export async function drainPendingJobs(
  db: SQLiteDatabase,
  bundle: ActiveProviderBundle,
): Promise<{ processed: number; failed: number }> {
  const jobs = await listQueuedPendingJobs(db);
  let processed = 0;
  let failed = 0;

  for (const job of jobs) {
    if (!(await claimPendingJob(db, job.id))) continue;
    try {
      const payload = JSON.parse(job.payloadJson) as { batchId?: number };
      if (job.jobType === 'generate_scene_card' && typeof payload.batchId === 'number') {
        await generateSceneCardForBatch(db, payload.batchId, bundle, undefined, false);
      }
      await updatePendingJob(db, job.id, 'done');
      processed += 1;
    } catch (err) {
      await updatePendingJob(
        db,
        job.id,
        'failed',
        err instanceof Error ? err.message : String(err),
      );
      failed += 1;
    }
  }

  return { processed, failed };
}
