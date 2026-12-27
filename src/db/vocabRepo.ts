import { inTransaction } from './transaction';
import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  DailyPack,
  GeneratedThemeBatch,
  LanguageCode,
  MediaAsset,
  MediaGenerationStatus,
  Morpheme,
  MorphemeType,
  PackStatus,
  PendingJob,
  PendingJobStatus,
  PendingJobType,
  SceneCard,
  ThemeBatch,
  WordCard,
  WordExample,
} from '@/types/domain';

export interface DashboardCounts {
  totalLearnedWords: number;
  totalUnlockedMorphemes: number;
  totalSceneCards: number;
  queuedJobs: number;
}

export interface HydratedMorpheme extends Morpheme {
  relatedWords: Array<Pick<WordCard, 'id' | 'lemma' | 'coreMeaningKo'>>;
}

export interface HydratedWordExample extends WordExample {
  ttsUri: string | null;
}

export interface HydratedWordCard extends WordCard {
  imageUri: string | null;
  ttsUri: string | null;
  memoryText: string;
  examples: HydratedWordExample[];
  morphemes: HydratedMorpheme[];
}

export interface HydratedSceneCard extends SceneCard {
  imageUri: string | null;
  ttsUri: string | null;
  soundUri: string | null;
  wordLemmas: string[];
}

export interface HydratedThemeBatch extends ThemeBatch {
  activeWords: HydratedWordCard[];
  bufferWords: HydratedWordCard[];
  sceneCard: HydratedSceneCard | null;
}

export interface HydratedDailyPack extends DailyPack {
  batches: HydratedThemeBatch[];
}

export function getLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateString(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(y, (m ?? 1) - 1, (d ?? 1) + days);
  return getLocalDateString(dt);
}

export async function getDashboardCounts(db: SQLiteDatabase): Promise<DashboardCounts> {
  const [words, morphemes, scenes, jobs] = await Promise.all([
    db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM word_cards WHERE status = 'active' AND learned_at IS NOT NULL`,
    ),
    db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM morpheme_unlocks'),
    db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM scene_cards WHERE generation_status = 'ready'`,
    ),
    db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM pending_jobs WHERE status IN ('queued', 'failed') AND attempts < 3`,
    ),
  ]);

  return {
    totalLearnedWords: words?.count ?? 0,
    totalUnlockedMorphemes: morphemes?.count ?? 0,
    totalSceneCards: scenes?.count ?? 0,
    queuedJobs: jobs?.count ?? 0,
  };
}

export async function getDailyPackByDate(
  db: SQLiteDatabase,
  targetDate: string,
): Promise<DailyPack | null> {
  const row = await db.getFirstAsync<{
    id: number;
    target_date: string;
    language_code: string;
    target_word_count: number;
    pack_status: string;
    created_at: string;
    updated_at: string;
  }>('SELECT * FROM daily_packs WHERE target_date = ?', targetDate);

  if (!row) return null;

  return {
    id: row.id,
    targetDate: row.target_date,
    languageCode: row.language_code as LanguageCode,
    targetWordCount: row.target_word_count,
    packStatus: row.pack_status as PackStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function upsertMorpheme(
  db: SQLiteDatabase,
  input: {
    languageCode: LanguageCode;
    canonicalKey: string;
    displayForm: string;
    type: MorphemeType;
    allomorphs: string[];
    coreMeaning: string;
    cognitiveNote: string | null;
  },
): Promise<Morpheme> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO morphemes (
       language_code, canonical_key, display_form, type, allomorphs_json, core_meaning, cognitive_note, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(canonical_key) DO UPDATE SET
       allomorphs_json = excluded.allomorphs_json,
       cognitive_note = COALESCE(excluded.cognitive_note, morphemes.cognitive_note)`,
    input.languageCode,
    input.canonicalKey.toLowerCase().trim(),
    input.displayForm.trim(),
    input.type,
    JSON.stringify(input.allomorphs),
    input.coreMeaning.trim(),
    input.cognitiveNote,
    now,
  );

  const row = await db.getFirstAsync<{
    id: number;
    language_code: string;
    canonical_key: string;
    display_form: string;
    type: string;
    allomorphs_json: string;
    core_meaning: string;
    cognitive_note: string | null;
    created_at: string;
  }>('SELECT * FROM morphemes WHERE canonical_key = ?', input.canonicalKey.toLowerCase().trim());

  if (!row) {
    throw new Error(`Failed to load upserted morpheme ${input.canonicalKey}`);
  }

  return {
    id: row.id,
    languageCode: row.language_code as LanguageCode,
    canonicalKey: row.canonical_key,
    displayForm: row.display_form,
    type: row.type as MorphemeType,
    allomorphs: JSON.parse(row.allomorphs_json) as string[],
    coreMeaning: row.core_meaning,
    cognitiveNote: row.cognitive_note,
    createdAt: row.created_at,
  };
}

export async function createOrGetDailyPack(
  db: SQLiteDatabase,
  params: { targetDate: string; languageCode: LanguageCode; targetWordCount: number },
): Promise<DailyPack> {
  const existing = await getDailyPackByDate(db, params.targetDate);
  if (existing) return existing;

  const now = new Date().toISOString();
  const res = await db.runAsync(
    `INSERT INTO daily_packs (target_date, language_code, target_word_count, pack_status, created_at, updated_at)
     VALUES (?, ?, ?, 'pending', ?, ?)`,
    params.targetDate,
    params.languageCode,
    params.targetWordCount,
    now,
    now,
  );

  return {
    id: res.lastInsertRowId,
    targetDate: params.targetDate,
    languageCode: params.languageCode,
    targetWordCount: params.targetWordCount,
    packStatus: 'pending',
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateDailyPackStatus(
  db: SQLiteDatabase,
  packId: number,
  status: PackStatus,
): Promise<void> {
  await db.runAsync(
    `UPDATE daily_packs SET pack_status = ?, updated_at = ? WHERE id = ?`,
    status,
    new Date().toISOString(),
    packId,
  );
}

export async function createOrGetThemeBatchHeader(
  db: SQLiteDatabase,
  params: {
    packId: number;
    batchIndex: number;
    themeTitle: string;
    themeDescription: string;
  },
): Promise<number> {
  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM theme_batches WHERE pack_id = ? AND batch_index = ?',
    params.packId,
    params.batchIndex,
  );
  if (existing) return existing.id;

  const now = new Date().toISOString();
  const res = await db.runAsync(
    `INSERT INTO theme_batches (pack_id, batch_index, theme_title, theme_description, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    params.packId,
    params.batchIndex,
    params.themeTitle.trim(),
    params.themeDescription.trim(),
    now,
  );
  return res.lastInsertRowId;
}

export async function appendGeneratedWordsToBatch(
  db: SQLiteDatabase,
  params: {
    batchId: number;
    languageCode: LanguageCode;
    words: GeneratedThemeBatch['activeWords'];
    status: 'active' | 'buffer';
    startSortOrder: number;
  },
): Promise<number[]> {
  const now = new Date().toISOString();
  const insertedIds: number[] = [];

  await inTransaction(db, async () => {
    for (let i = 0; i < params.words.length; i += 1) {
      const w = params.words[i];
      const wordRes = await db.runAsync(
        `INSERT INTO word_cards (
           batch_id, language_code, lemma, phonetic, part_of_speech, core_meaning_ko,
           etymology_summary, cognitive_nuance, image_prompt, status, media_status,
           sort_order, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        params.batchId,
        params.languageCode,
        w.lemma.trim(),
        w.phonetic,
        w.partOfSpeech.trim(),
        w.coreMeaningKo.trim(),
        w.etymologySummary.trim(),
        w.cognitiveNuance,
        w.imagePrompt.trim(),
        params.status,
        params.startSortOrder + i,
        now,
      );
      const wordCardId = wordRes.lastInsertRowId;
      insertedIds.push(wordCardId);

      for (let idx = 0; idx < w.examples.length; idx += 1) {
        const ex = w.examples[idx];
        await db.runAsync(
          `INSERT INTO word_examples (word_card_id, sort_order, sentence, translation)
           VALUES (?, ?, ?, ?)`,
          wordCardId,
          idx,
          ex.sentence.trim(),
          ex.translation.trim(),
        );
      }

      for (let mIdx = 0; mIdx < w.morphemes.length; mIdx += 1) {
        const m = w.morphemes[mIdx];
        const savedMorpheme = await upsertMorpheme(db, {
          languageCode: params.languageCode,
          canonicalKey: m.canonicalKey,
          displayForm: m.displayForm,
          type: m.type,
          allomorphs: m.allomorphs,
          coreMeaning: m.coreMeaning,
          cognitiveNote: m.cognitiveNote,
        });
        await db.runAsync(
          `INSERT OR IGNORE INTO word_morphemes (word_card_id, morpheme_id, position_order)
           VALUES (?, ?, ?)`,
          wordCardId,
          savedMorpheme.id,
          mIdx,
        );
      }
    }
  });

  return insertedIds;
}

export async function saveGeneratedThemeBatch(
  db: SQLiteDatabase,
  params: {
    packId: number;
    batchIndex: number;
    languageCode: LanguageCode;
    generated: GeneratedThemeBatch;
  },
): Promise<number> {
  const now = new Date().toISOString();
  let batchId = 0;

  await inTransaction(db, async () => {
    const batchRes = await db.runAsync(
      `INSERT INTO theme_batches (pack_id, batch_index, theme_title, theme_description, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      params.packId,
      params.batchIndex,
      params.generated.themeTitle.trim(),
      params.generated.themeDescription.trim(),
      now,
    );
    batchId = batchRes.lastInsertRowId;

    const allEntries = [
      ...params.generated.activeWords.map((word, i) => ({
        word,
        status: 'active' as const,
        sortOrder: i,
      })),
      ...params.generated.bufferWords.map((word, i) => ({
        word,
        status: 'buffer' as const,
        sortOrder: 100 + i,
      })),
    ];

    for (const entry of allEntries) {
      const w = entry.word;
      const wordRes = await db.runAsync(
        `INSERT INTO word_cards (
           batch_id, language_code, lemma, phonetic, part_of_speech, core_meaning_ko,
           etymology_summary, cognitive_nuance, image_prompt, status, media_status,
           sort_order, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        batchId,
        params.languageCode,
        w.lemma.trim(),
        w.phonetic,
        w.partOfSpeech.trim(),
        w.coreMeaningKo.trim(),
        w.etymologySummary.trim(),
        w.cognitiveNuance,
        w.imagePrompt.trim(),
        entry.status,
        entry.sortOrder,
        now,
      );
      const wordCardId = wordRes.lastInsertRowId;

      for (let idx = 0; idx < w.examples.length; idx += 1) {
        const ex = w.examples[idx];
        await db.runAsync(
          `INSERT INTO word_examples (word_card_id, sort_order, sentence, translation)
           VALUES (?, ?, ?, ?)`,
          wordCardId,
          idx,
          ex.sentence.trim(),
          ex.translation.trim(),
        );
      }

      for (let mIdx = 0; mIdx < w.morphemes.length; mIdx += 1) {
        const m = w.morphemes[mIdx];
        const savedMorpheme = await upsertMorpheme(db, {
          languageCode: params.languageCode,
          canonicalKey: m.canonicalKey,
          displayForm: m.displayForm,
          type: m.type,
          allomorphs: m.allomorphs,
          coreMeaning: m.coreMeaning,
          cognitiveNote: m.cognitiveNote,
        });
        await db.runAsync(
          `INSERT OR IGNORE INTO word_morphemes (word_card_id, morpheme_id, position_order)
           VALUES (?, ?, ?)`,
          wordCardId,
          savedMorpheme.id,
          mIdx,
        );
      }
    }
  });

  return batchId;
}

async function hydrateWordCardRow(
  db: SQLiteDatabase,
  row: {
    id: number;
    batch_id: number;
    language_code: string;
    lemma: string;
    phonetic: string | null;
    part_of_speech: string;
    core_meaning_ko: string;
    etymology_summary: string;
    cognitive_nuance: string | null;
    image_prompt: string;
    image_asset_id: number | null;
    tts_asset_id: number | null;
    status: string;
    media_status: string;
    sort_order: number;
    learned_at: string | null;
    created_at: string;
    image_uri: string | null;
    tts_uri: string | null;
    memory_text: string | null;
  },
): Promise<HydratedWordCard> {
  const [exampleRows, morphemeRows] = await Promise.all([
    db.getAllAsync<{
      id: number;
      word_card_id: number;
      sort_order: number;
      sentence: string;
      translation: string;
      tts_asset_id: number | null;
      tts_uri: string | null;
    }>(
      `SELECT we.*, ma.local_uri AS tts_uri
       FROM word_examples we
       LEFT JOIN media_assets ma ON ma.id = we.tts_asset_id
       WHERE we.word_card_id = ?
       ORDER BY we.sort_order ASC`,
      row.id,
    ),
    db.getAllAsync<{
      id: number;
      language_code: string;
      canonical_key: string;
      display_form: string;
      type: string;
      allomorphs_json: string;
      core_meaning: string;
      cognitive_note: string | null;
      created_at: string;
    }>(
      `SELECT m.*
       FROM morphemes m
       INNER JOIN word_morphemes wm ON wm.morpheme_id = m.id
       WHERE wm.word_card_id = ?
       ORDER BY wm.position_order ASC`,
      row.id,
    ),
  ]);

  const morphemes: HydratedMorpheme[] = await Promise.all(
    morphemeRows.map(async (m) => {
      const relatedWords = await getRelatedWordsByMorpheme(db, m.id, row.id);
      return {
        id: m.id,
        languageCode: m.language_code as LanguageCode,
        canonicalKey: m.canonical_key,
        displayForm: m.display_form,
        type: m.type as MorphemeType,
        allomorphs: JSON.parse(m.allomorphs_json) as string[],
        coreMeaning: m.core_meaning,
        cognitiveNote: m.cognitive_note,
        createdAt: m.created_at,
        relatedWords,
      };
    }),
  );

  return {
    id: row.id,
    batchId: row.batch_id,
    languageCode: row.language_code as LanguageCode,
    lemma: row.lemma,
    phonetic: row.phonetic,
    partOfSpeech: row.part_of_speech,
    coreMeaningKo: row.core_meaning_ko,
    etymologySummary: row.etymology_summary,
    cognitiveNuance: row.cognitive_nuance,
    imagePrompt: row.image_prompt,
    imageAssetId: row.image_asset_id,
    ttsAssetId: row.tts_asset_id,
    status: row.status as WordCard['status'],
    mediaStatus: row.media_status as MediaGenerationStatus,
    sortOrder: row.sort_order,
    learnedAt: row.learned_at,
    createdAt: row.created_at,
    imageUri: row.image_uri,
    ttsUri: row.tts_uri,
    memoryText: row.memory_text ?? '',
    examples: exampleRows.map((e) => ({
      id: e.id,
      wordCardId: e.word_card_id,
      sortOrder: e.sort_order,
      sentence: e.sentence,
      translation: e.translation,
      ttsAssetId: e.tts_asset_id,
      ttsUri: e.tts_uri,
    })),
    morphemes,
  };
}

export async function getHydratedWordCardById(
  db: SQLiteDatabase,
  wordCardId: number,
): Promise<HydratedWordCard | null> {
  const row = await db.getFirstAsync<{
    id: number;
    batch_id: number;
    language_code: string;
    lemma: string;
    phonetic: string | null;
    part_of_speech: string;
    core_meaning_ko: string;
    etymology_summary: string;
    cognitive_nuance: string | null;
    image_prompt: string;
    image_asset_id: number | null;
    tts_asset_id: number | null;
    status: string;
    media_status: string;
    sort_order: number;
    learned_at: string | null;
    created_at: string;
    image_uri: string | null;
    tts_uri: string | null;
    memory_text: string | null;
  }>(
    `SELECT wc.*, img.local_uri AS image_uri, tts.local_uri AS tts_uri, wm.memory_text
     FROM word_cards wc
     LEFT JOIN media_assets img ON img.id = wc.image_asset_id
     LEFT JOIN media_assets tts ON tts.id = wc.tts_asset_id
     LEFT JOIN word_memories wm ON wm.word_card_id = wc.id
     WHERE wc.id = ?`,
    wordCardId,
  );
  if (!row) return null;
  return hydrateWordCardRow(db, row);
}

export async function getHydratedSceneCardByBatchId(
  db: SQLiteDatabase,
  batchId: number,
): Promise<HydratedSceneCard | null> {
  const row = await db.getFirstAsync<{
    id: number;
    batch_id: number;
    scene_text: string;
    scene_translation: string;
    image_prompt: string;
    sound_query: string;
    image_asset_id: number | null;
    tts_asset_id: number | null;
    sound_asset_id: number | null;
    sound_attribution: string | null;
    generation_status: string;
    version: number;
    created_at: string;
    updated_at: string;
    image_uri: string | null;
    tts_uri: string | null;
    sound_uri: string | null;
  }>(
    `SELECT sc.*,
            img.local_uri AS image_uri,
            tts.local_uri AS tts_uri,
            snd.local_uri AS sound_uri
     FROM scene_cards sc
     LEFT JOIN media_assets img ON img.id = sc.image_asset_id
     LEFT JOIN media_assets tts ON tts.id = sc.tts_asset_id
     LEFT JOIN media_assets snd ON snd.id = sc.sound_asset_id
     WHERE sc.batch_id = ?`,
    batchId,
  );

  if (!row) return null;

  const lemmaRows = await db.getAllAsync<{ lemma: string }>(
    `SELECT wc.lemma
     FROM word_cards wc
     INNER JOIN scene_card_words scw ON scw.word_card_id = wc.id
     WHERE scw.scene_card_id = ?
     ORDER BY wc.sort_order ASC`,
    row.id,
  );

  return {
    id: row.id,
    batchId: row.batch_id,
    sceneText: row.scene_text,
    sceneTranslation: row.scene_translation,
    imagePrompt: row.image_prompt,
    soundQuery: row.sound_query,
    imageAssetId: row.image_asset_id,
    ttsAssetId: row.tts_asset_id,
    soundAssetId: row.sound_asset_id,
    soundAttribution: row.sound_attribution,
    generationStatus: row.generation_status as MediaGenerationStatus,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    imageUri: row.image_uri,
    ttsUri: row.tts_uri,
    soundUri: row.sound_uri,
    wordLemmas: lemmaRows.map((r) => r.lemma),
  };
}

export async function getHydratedDailyPack(
  db: SQLiteDatabase,
  targetDate: string,
): Promise<HydratedDailyPack | null> {
  const pack = await getDailyPackByDate(db, targetDate);
  if (!pack) return null;

  const batchRows = await db.getAllAsync<{
    id: number;
    pack_id: number;
    batch_index: number;
    theme_title: string;
    theme_description: string;
    created_at: string;
  }>('SELECT * FROM theme_batches WHERE pack_id = ? ORDER BY batch_index ASC', pack.id);

  const batches: HydratedThemeBatch[] = await Promise.all(
    batchRows.map(async (b) => {
      const wordRows = await db.getAllAsync<{
        id: number;
        batch_id: number;
        language_code: string;
        lemma: string;
        phonetic: string | null;
        part_of_speech: string;
        core_meaning_ko: string;
        etymology_summary: string;
        cognitive_nuance: string | null;
        image_prompt: string;
        image_asset_id: number | null;
        tts_asset_id: number | null;
        status: string;
        media_status: string;
        sort_order: number;
        learned_at: string | null;
        created_at: string;
        image_uri: string | null;
        tts_uri: string | null;
        memory_text: string | null;
      }>(
        `SELECT wc.*, img.local_uri AS image_uri, tts.local_uri AS tts_uri, wm.memory_text
         FROM word_cards wc
         LEFT JOIN media_assets img ON img.id = wc.image_asset_id
         LEFT JOIN media_assets tts ON tts.id = wc.tts_asset_id
         LEFT JOIN word_memories wm ON wm.word_card_id = wc.id
         WHERE wc.batch_id = ? AND wc.status IN ('active', 'buffer')
         ORDER BY wc.sort_order ASC`,
        b.id,
      );

      const hydrated = await Promise.all(wordRows.map((row) => hydrateWordCardRow(db, row)));
      const sceneCard = await getHydratedSceneCardByBatchId(db, b.id);

      return {
        id: b.id,
        packId: b.pack_id,
        batchIndex: b.batch_index,
        themeTitle: b.theme_title,
        themeDescription: b.theme_description,
        createdAt: b.created_at,
        activeWords: hydrated.filter((w) => w.status === 'active'),
        bufferWords: hydrated.filter((w) => w.status === 'buffer'),
        sceneCard,
      };
    }),
  );

  return {
    ...pack,
    batches,
  };
}

export async function skipWordAsKnownAndPromoteBuffer(
  db: SQLiteDatabase,
  wordCardId: number,
): Promise<HydratedWordCard | null> {
  const promotedId = await inTransaction(db, async () => {
    const replacement = await db.getFirstAsync<{ id: number; sort_order: number }>(
      `SELECT buffer.id, target.sort_order FROM word_cards target
       JOIN word_cards buffer ON buffer.batch_id = target.batch_id
       WHERE target.id = ? AND target.status = 'active' AND buffer.status = 'buffer'
       ORDER BY buffer.sort_order LIMIT 1`,
      wordCardId,
    );
    if (!replacement) return null;

    await db.runAsync(`UPDATE word_cards SET status = 'skipped_known' WHERE id = ?`, wordCardId);
    await db.runAsync(
      `UPDATE word_cards SET status = 'active', sort_order = ? WHERE id = ?`,
      replacement.sort_order,
      replacement.id,
    );
    return replacement.id;
  });
  return promotedId === null ? null : getHydratedWordCardById(db, promotedId);
}

export async function markWordLearnedAndUnlockMorphemes(
  db: SQLiteDatabase,
  wordCardId: number,
  targetDate: string,
): Promise<void> {
  const now = new Date().toISOString();
  await inTransaction(db, async () => {
    await db.runAsync(
      `UPDATE word_cards SET learned_at = COALESCE(learned_at, ?) WHERE id = ?`,
      now,
      wordCardId,
    );

    // New FSRS cards use the zero-valued defaults. Never reset a reviewed card.
    await db.runAsync(
      `INSERT INTO srs_cards (word_card_id, due_at, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(word_card_id) DO NOTHING`,
      wordCardId, now, now,
    );

    const morphemeRows = await db.getAllAsync<{ morpheme_id: number }>(
      'SELECT morpheme_id FROM word_morphemes WHERE word_card_id = ?',
      wordCardId,
    );
    for (const row of morphemeRows) {
      await db.runAsync(
        `INSERT OR IGNORE INTO morpheme_unlocks (morpheme_id, unlocked_on_date, first_word_card_id, created_at)
         VALUES (?, ?, ?, ?)`,
        row.morpheme_id,
        targetDate,
        wordCardId,
        now,
      );
    }
  });
}

export async function getNewlyUnlockedMorphemesByDate(
  db: SQLiteDatabase,
  targetDate: string,
): Promise<HydratedMorpheme[]> {
  const rows = await db.getAllAsync<{
    id: number;
    language_code: string;
    canonical_key: string;
    display_form: string;
    type: string;
    allomorphs_json: string;
    core_meaning: string;
    cognitive_note: string | null;
    created_at: string;
  }>(
    `SELECT m.*
     FROM morphemes m
     INNER JOIN morpheme_unlocks mu ON mu.morpheme_id = m.id
     WHERE mu.unlocked_on_date = ?
     ORDER BY m.type ASC, m.display_form ASC`,
    targetDate,
  );

  return Promise.all(
    rows.map(async (m) => ({
      id: m.id,
      languageCode: m.language_code as LanguageCode,
      canonicalKey: m.canonical_key,
      displayForm: m.display_form,
      type: m.type as MorphemeType,
      allomorphs: JSON.parse(m.allomorphs_json) as string[],
      coreMeaning: m.core_meaning,
      cognitiveNote: m.cognitive_note,
      createdAt: m.created_at,
      relatedWords: await getRelatedWordsByMorpheme(db, m.id),
    })),
  );
}

export async function getMorphemeById(
  db: SQLiteDatabase,
  morphemeId: number,
): Promise<(HydratedMorpheme & { unlockedOnDate: string | null }) | null> {
  const row = await db.getFirstAsync<{
    id: number;
    language_code: string;
    canonical_key: string;
    display_form: string;
    type: string;
    allomorphs_json: string;
    core_meaning: string;
    cognitive_note: string | null;
    created_at: string;
    unlocked_on_date: string | null;
  }>(
    `SELECT m.*, mu.unlocked_on_date
     FROM morphemes m
     LEFT JOIN morpheme_unlocks mu ON mu.morpheme_id = m.id
     WHERE m.id = ?`,
    morphemeId,
  );
  if (!row) return null;

  return {
    id: row.id,
    languageCode: row.language_code as LanguageCode,
    canonicalKey: row.canonical_key,
    displayForm: row.display_form,
    type: row.type as MorphemeType,
    allomorphs: JSON.parse(row.allomorphs_json) as string[],
    coreMeaning: row.core_meaning,
    cognitiveNote: row.cognitive_note,
    createdAt: row.created_at,
    unlockedOnDate: row.unlocked_on_date,
    relatedWords: await getRelatedWordsByMorpheme(db, row.id),
  };
}

export async function updateWordMedia(
  db: SQLiteDatabase,
  wordCardId: number,
  patch: { imageAssetId?: number; ttsAssetId?: number; mediaStatus?: MediaGenerationStatus },
): Promise<void> {
  if (patch.imageAssetId !== undefined) {
    await db.runAsync(
      'UPDATE word_cards SET image_asset_id = ? WHERE id = ?',
      patch.imageAssetId,
      wordCardId,
    );
  }
  if (patch.ttsAssetId !== undefined) {
    await db.runAsync(
      'UPDATE word_cards SET tts_asset_id = ? WHERE id = ?',
      patch.ttsAssetId,
      wordCardId,
    );
  }
  if (patch.mediaStatus !== undefined) {
    await db.runAsync(
      'UPDATE word_cards SET media_status = ? WHERE id = ?',
      patch.mediaStatus,
      wordCardId,
    );
  }
}

export async function updateExampleTtsAsset(
  db: SQLiteDatabase,
  exampleId: number,
  ttsAssetId: number,
): Promise<void> {
  await db.runAsync(
    'UPDATE word_examples SET tts_asset_id = ? WHERE id = ?',
    ttsAssetId,
    exampleId,
  );
}

export async function upsertSceneCard(
  db: SQLiteDatabase,
  params: {
    batchId: number;
    wordCardIds: number[];
    sceneText: string;
    sceneTranslation: string;
    imagePrompt: string;
    soundQuery: string;
    imageAssetId: number | null;
    ttsAssetId: number | null;
    soundAssetId: number | null;
    soundAttribution: string | null;
    generationStatus: MediaGenerationStatus;
  },
): Promise<number> {
  const now = new Date().toISOString();
  let sceneCardId = 0;

  await inTransaction(db, async () => {
    const existing = await db.getFirstAsync<{ id: number; version: number }>(
      'SELECT id, version FROM scene_cards WHERE batch_id = ?',
      params.batchId,
    );

    if (existing) {
      sceneCardId = existing.id;
      await db.runAsync(
        `UPDATE scene_cards
         SET scene_text = ?,
             scene_translation = ?,
             image_prompt = ?,
             sound_query = ?,
             image_asset_id = COALESCE(?, image_asset_id),
             tts_asset_id = COALESCE(?, tts_asset_id),
             sound_asset_id = COALESCE(?, sound_asset_id),
             sound_attribution = COALESCE(?, sound_attribution),
             generation_status = ?,
             version = ?,
             updated_at = ?
         WHERE id = ?`,
        params.sceneText,
        params.sceneTranslation,
        params.imagePrompt,
        params.soundQuery,
        params.imageAssetId,
        params.ttsAssetId,
        params.soundAssetId,
        params.soundAttribution,
        params.generationStatus,
        existing.version + 1,
        now,
        existing.id,
      );
      await db.runAsync('DELETE FROM scene_card_words WHERE scene_card_id = ?', existing.id);
    } else {
      const res = await db.runAsync(
        `INSERT INTO scene_cards (
           batch_id, scene_text, scene_translation, image_prompt, sound_query,
           image_asset_id, tts_asset_id, sound_asset_id, sound_attribution,
           generation_status, version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        params.batchId,
        params.sceneText,
        params.sceneTranslation,
        params.imagePrompt,
        params.soundQuery,
        params.imageAssetId,
        params.ttsAssetId,
        params.soundAssetId,
        params.soundAttribution,
        params.generationStatus,
        now,
        now,
      );
      sceneCardId = res.lastInsertRowId;
    }

    for (const wordId of params.wordCardIds) {
      await db.runAsync(
        'INSERT OR IGNORE INTO scene_card_words (scene_card_id, word_card_id) VALUES (?, ?)',
        sceneCardId,
        wordId,
      );
    }
  });

  return sceneCardId;
}

export async function listUnlockedMorphemes(
  db: SQLiteDatabase,
  searchQuery?: string,
): Promise<Array<Morpheme & { unlockedOnDate: string; wordCount: number }>> {
  const filter = searchQuery?.trim();
  const sql = filter
    ? `SELECT m.*, mu.unlocked_on_date, COUNT(wm.word_card_id) AS word_count
       FROM morphemes m
       INNER JOIN morpheme_unlocks mu ON mu.morpheme_id = m.id
       LEFT JOIN word_morphemes wm ON wm.morpheme_id = m.id
       WHERE m.display_form LIKE ? OR m.core_meaning LIKE ? OR m.canonical_key LIKE ?
       GROUP BY m.id
       ORDER BY mu.unlocked_on_date DESC, m.display_form ASC`
    : `SELECT m.*, mu.unlocked_on_date, COUNT(wm.word_card_id) AS word_count
       FROM morphemes m
       INNER JOIN morpheme_unlocks mu ON mu.morpheme_id = m.id
       LEFT JOIN word_morphemes wm ON wm.morpheme_id = m.id
       GROUP BY m.id
       ORDER BY mu.unlocked_on_date DESC, m.display_form ASC`;

  const like = filter ? `%${filter}%` : undefined;
  const rows = like
    ? await db.getAllAsync<{
        id: number;
        language_code: string;
        canonical_key: string;
        display_form: string;
        type: string;
        allomorphs_json: string;
        core_meaning: string;
        cognitive_note: string | null;
        created_at: string;
        unlocked_on_date: string;
        word_count: number;
      }>(sql, like, like, like)
    : await db.getAllAsync<{
        id: number;
        language_code: string;
        canonical_key: string;
        display_form: string;
        type: string;
        allomorphs_json: string;
        core_meaning: string;
        cognitive_note: string | null;
        created_at: string;
        unlocked_on_date: string;
        word_count: number;
      }>(sql);

  return rows.map((row) => ({
    id: row.id,
    languageCode: row.language_code as LanguageCode,
    canonicalKey: row.canonical_key,
    displayForm: row.display_form,
    type: row.type as MorphemeType,
    allomorphs: JSON.parse(row.allomorphs_json) as string[],
    coreMeaning: row.core_meaning,
    cognitiveNote: row.cognitive_note,
    createdAt: row.created_at,
    unlockedOnDate: row.unlocked_on_date,
    wordCount: row.word_count,
  }));
}

export async function getKnownOrActiveLemmas(
  db: SQLiteDatabase,
  languageCode: LanguageCode,
): Promise<string[]> {
  const rows = await db.getAllAsync<{ lemma: string }>(
    `SELECT DISTINCT LOWER(lemma) AS lemma
     FROM word_cards
     WHERE language_code = ? AND status IN ('active', 'skipped_known')`,
    languageCode,
  );
  return rows.map((r) => r.lemma);
}

export async function saveWordMemory(
  db: SQLiteDatabase,
  wordCardId: number,
  memoryText: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO word_memories (word_card_id, memory_text, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(word_card_id) DO UPDATE SET
       memory_text = excluded.memory_text,
       updated_at = excluded.updated_at`,
    wordCardId,
    memoryText.trim(),
    now,
  );
}

export async function insertMediaAsset(
  db: SQLiteDatabase,
  input: Omit<MediaAsset, 'id' | 'createdAt'>,
): Promise<MediaAsset> {
  const now = new Date().toISOString();
  const result = await db.runAsync(
    `INSERT INTO media_assets (kind, local_uri, mime_type, provider, prompt_or_query, bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    input.kind,
    input.localUri,
    input.mimeType,
    input.provider,
    input.promptOrQuery,
    input.bytes,
    now,
  );

  return {
    id: result.lastInsertRowId,
    ...input,
    createdAt: now,
  };
}

export async function enqueuePendingJob(
  db: SQLiteDatabase,
  jobType: PendingJobType,
  payload: Record<string, unknown>,
): Promise<void> {
  const now = new Date().toISOString();
  const payloadJson = JSON.stringify(payload);
  await db.runAsync(
    `INSERT INTO pending_jobs (job_type, payload_json, status, attempts, last_error, created_at, updated_at)
     SELECT ?, ?, 'queued', 0, NULL, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM pending_jobs WHERE job_type = ? AND payload_json = ?
       AND (status = 'running' OR (status IN ('queued', 'failed') AND attempts < 3))
     )`,
    jobType, payloadJson, now, now, jobType, payloadJson,
  );
}

export async function listQueuedPendingJobs(db: SQLiteDatabase): Promise<PendingJob[]> {
  const rows = await db.getAllAsync<{
    id: number;
    job_type: string;
    payload_json: string;
    status: string;
    attempts: number;
    last_error: string | null;
    created_at: string;
    updated_at: string;
  }>(`SELECT * FROM pending_jobs WHERE status IN ('queued', 'failed') AND attempts < 3 ORDER BY created_at ASC`);

  return rows.map((r) => ({
    id: r.id,
    jobType: r.job_type as PendingJobType,
    payloadJson: r.payload_json,
    status: r.status as PendingJobStatus,
    attempts: r.attempts,
    lastError: r.last_error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function claimPendingJob(db: SQLiteDatabase, jobId: number): Promise<boolean> {
  const result = await db.runAsync(
    `UPDATE pending_jobs SET status = 'running', attempts = attempts + 1, updated_at = ?
     WHERE id = ? AND status IN ('queued', 'failed') AND attempts < 3`,
    new Date().toISOString(), jobId,
  );
  return result.changes === 1;
}

export async function updatePendingJob(
  db: SQLiteDatabase,
  jobId: number,
  status: PendingJobStatus,
  lastError: string | null = null,
): Promise<void> {
  await db.runAsync(
    `UPDATE pending_jobs
     SET status = ?,
         last_error = ?,
         updated_at = ?
     WHERE id = ?`,
    status,
    lastError,
    new Date().toISOString(),
    jobId,
  );
}

export async function getRelatedWordsByMorpheme(
  db: SQLiteDatabase,
  morphemeId: number,
  excludeWordCardId?: number,
): Promise<Pick<WordCard, 'id' | 'lemma' | 'coreMeaningKo'>[]> {
  const rows =
    excludeWordCardId !== undefined
      ? await db.getAllAsync<{ id: number; lemma: string; core_meaning_ko: string }>(
          `SELECT wc.id, wc.lemma, wc.core_meaning_ko
           FROM word_cards wc
           INNER JOIN word_morphemes wm ON wm.word_card_id = wc.id
           WHERE wm.morpheme_id = ? AND wc.id != ? AND wc.status = 'active'
           ORDER BY wc.created_at DESC
           LIMIT 10`,
          morphemeId,
          excludeWordCardId,
        )
      : await db.getAllAsync<{ id: number; lemma: string; core_meaning_ko: string }>(
          `SELECT wc.id, wc.lemma, wc.core_meaning_ko
           FROM word_cards wc
           INNER JOIN word_morphemes wm ON wm.word_card_id = wc.id
           WHERE wm.morpheme_id = ? AND wc.status = 'active'
           ORDER BY wc.created_at DESC
           LIMIT 25`,
          morphemeId,
        );

  return rows.map((r) => ({
    id: r.id,
    lemma: r.lemma,
    coreMeaningKo: r.core_meaning_ko,
  }));
}

export async function getHydratedSceneCardsForWordIds(
  db: SQLiteDatabase,
  wordCardIds: number[],
): Promise<HydratedSceneCard[]> {
  if (wordCardIds.length === 0) return [];
  const placeholders = wordCardIds.map(() => '?').join(', ');
  const batchRows = await db.getAllAsync<{ batch_id: number }>(
    `SELECT DISTINCT sc.batch_id
     FROM scene_cards sc
     INNER JOIN scene_card_words scw ON scw.scene_card_id = sc.id
     WHERE scw.word_card_id IN (${placeholders})
       AND sc.generation_status = 'ready'
     ORDER BY sc.created_at DESC`,
    ...wordCardIds,
  );

  const cards = await Promise.all(
    batchRows.map((row) => getHydratedSceneCardByBatchId(db, row.batch_id)),
  );
  return cards.filter((c): c is HydratedSceneCard => c !== null);
}
