/// <reference types="node" />
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getDb, resetDbConnectionForTests } from '@/db/client';
import { getLearningProfile } from '@/db/profileRepo';
import { runProgressivePackGeneration } from '../packGenerator';
import { MIGRATIONS } from '@/db/migrations';
import { getSrsCard, upsertSrsCard } from '@/db/srsRepo';
import {
  enqueuePendingJob, getDashboardCounts, getHydratedDailyPack, getHydratedWordCardById,
  markWordLearnedAndUnlockMorphemes, skipWordAsKnownAndPromoteBuffer,
} from '@/db/vocabRepo';
import type { ActiveProviderBundle } from '@/providers/registry';
import { createInitialSrsRecord, scheduleReview } from '@/srs/scheduler';
import { restoreDatabaseBackup, serializeDatabaseBackup } from '../backupService';
import { applyManualAgainOverride, prepareDailyQuiz, submitQuizAnswer } from '../quizService';
import { drainPendingJobs } from '../sceneGenerator';

vi.mock('expo-file-system', () => ({}));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => db }));

let sql: DatabaseSync;
let db: SQLiteDatabase;

beforeEach(() => {
  sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  for (const migration of MIGRATIONS) sql.exec(migration.sql);
  db = {
    closeAsync: async () => {},
    execAsync: async (query: string) => sql.exec(query),
    runAsync: async (query: string, ...args: SQLInputValue[]) => {
      const { changes, lastInsertRowid } = sql.prepare(query).run(...args);
      return { changes, lastInsertRowId: Number(lastInsertRowid) };
    },
    getFirstAsync: async (query: string, ...args: SQLInputValue[]) => sql.prepare(query).get(...args) ?? null,
    getAllAsync: async (query: string, ...args: SQLInputValue[]) => sql.prepare(query).all(...args),
    withTransactionAsync: async (task: () => Promise<void>) => {
      sql.exec('BEGIN');
      try {
        await task();
        sql.exec('COMMIT');
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as SQLiteDatabase;

  sql.exec(`
    INSERT INTO learning_profile (id, created_at, updated_at) VALUES (1, 't', 't');
    INSERT INTO provider_configs (id, updated_at) VALUES (1, 't');
    INSERT INTO daily_packs (target_date, target_word_count, created_at, updated_at)
      VALUES ('2020-01-01', 5, 't', 't');
    INSERT INTO theme_batches (pack_id, batch_index, theme_title, theme_description, created_at)
      VALUES (1, 0, 'Cafe', 'Coffee', 't');
    INSERT INTO word_cards (batch_id, lemma, part_of_speech, core_meaning_ko, etymology_summary,
                            image_prompt, learned_at, created_at)
      VALUES (1, 'drink', 'verb', '마시다', 'e', 'coffee', 't', 't');
  `);
});
afterEach(() => sql.close());

it('keeps the original card active when no replacement exists', async () => {
  expect(await skipWordAsKnownAndPromoteBuffer(db, 1)).toBeNull();
  expect((await getHydratedDailyPack(db, '2020-01-01'))?.batches[0].activeWords).toHaveLength(1);
});

it('serializes simultaneous study writes', async () => {
  await Promise.all([1, 1].map(id => markWordLearnedAndUnlockMorphemes(db, id, '2020-01-01')));
});

it('offers learned words even when the first quiz was missed', async () => {
  await upsertSrsCard(db, await createInitialSrsRecord(1, new Date('2020-01-01')));
  const quiz = await prepareDailyQuiz({ db, targetDate: '2020-01-02', dailyReviewCap: 5 });
  expect(quiz.questions.map(q => q.word.id)).toEqual([1]);
});

async function submit() {
  const quiz = await prepareDailyQuiz({ db, targetDate: '2020-01-01', dailyReviewCap: 5 });
  return submitQuizAnswer({
    db, sessionId: quiz.sessionId, question: quiz.questions[0], userAnswer: 'drink',
    usedHint: false, revealedAnswer: false, responseMs: 2000,
  });
}

it('replaces the grade of one attempt without counting two reviews', async () => {
  const before = await createInitialSrsRecord(1, new Date('2020-01-01'));
  await upsertSrsCard(db, before);
  const outcome = await submit();
  const submitted = await getSrsCard(db, 1);
  await applyManualAgainOverride({ db, outcome });
  const expected = await scheduleReview(before, 1, new Date(submitted!.updatedAt));
  expect(await getSrsCard(db, 1)).toEqual(expected.nextRecord);
});

it('rolls back scheduling when the attempt cannot be recorded', async () => {
  sql.exec("CREATE TRIGGER fail BEFORE INSERT ON quiz_attempts BEGIN SELECT RAISE(ABORT, 'failed'); END");
  await expect(submit()).rejects.toThrow('failed');
  expect(await getSrsCard(db, 1)).toBeNull();
});

it('limits offline retries to three attempts on one job', async () => {
  const generateStructured = vi.fn().mockRejectedValue(new Error('offline'));
  const bundle = { llm: { generateStructured } } as unknown as ActiveProviderBundle;
  await Promise.all([1, 1].map(batchId => enqueuePendingJob(db, 'generate_scene_card', { batchId })));
  for (let i = 1; i <= 3; i++) {
    await drainPendingJobs(db, bundle);
    expect((await getDashboardCounts(db)).queuedJobs).toBe(i < 3 ? 1 : 0);
    expect(sql.prepare('SELECT attempts FROM pending_jobs').all()).toEqual([{ attempts: i }]);
  }
  await drainPendingJobs(db, bundle);
  expect(generateStructured).toHaveBeenCalledTimes(3);
});

it('rejects incomplete backups before replacing data', async () => {
  const backup = await serializeDatabaseBackup(db);
  delete backup.tables.word_cards;
  await expect(restoreDatabaseBackup(db, backup)).rejects.toThrow();
  expect((await getHydratedWordCardById(db, 1))?.lemma).toBe('drink');
});

it('rolls back broken references and allows a valid local backup', async () => {
  const backup = await serializeDatabaseBackup(db);
  backup.tables.word_cards[0].batch_id = 99;
  await expect(restoreDatabaseBackup(db, backup)).rejects.toThrow();
  expect((await getHydratedWordCardById(db, 1))?.batchId).toBe(1);
  backup.tables.word_cards[0].batch_id = 1;
  sql.exec("UPDATE word_cards SET lemma = 'other'");
  await restoreDatabaseBackup(db, backup);
  expect((await getHydratedWordCardById(db, 1))?.lemma).toBe('drink');
});

it('resumes an interrupted pack once, preserving the first cards and their notes', async () => {
  const plan = {
    themeTitle: 'Cafe', themeDescription: 'Coffee',
    activeLemmas: ['brew', 'pour', 'sip', 'roast', 'grind'], bufferLemmas: [],
  };
  const details = (lemmas: string[]) => ({
    words: lemmas.map(lemma => ({
      lemma, coreMeaningKo: '의미', partOfSpeech: 'verb', imagePrompt: 'coffee',
      etymologySummary: 'e', phonetic: null, cognitiveNuance: null, examples: [], morphemes: [],
    })),
  });
  const generateStructured = vi.fn()
    .mockResolvedValueOnce(plan)
    .mockResolvedValueOnce(details(plan.activeLemmas.slice(0, 2)))
    .mockRejectedValueOnce(new Error('interrupted'))
    .mockResolvedValueOnce(plan)
    .mockResolvedValueOnce(details(plan.activeLemmas.slice(2)));
  const bundle = {
    llm: { generateStructured },
    tts: { synthesizeSpeech: vi.fn().mockRejectedValue(new Error('offline')) },
    image: { generateImage: vi.fn().mockRejectedValue(new Error('offline')) },
  } as unknown as ActiveProviderBundle;
  const profile = { ...await getLearningProfile(db), dailyWordTarget: 5 };
  const generate = () => runProgressivePackGeneration(db, profile, bundle, '2020-01-02');
  await expect(generate()).rejects.toThrow('interrupted');
  const first = (await getHydratedDailyPack(db, '2020-01-02'))!.batches[0].activeWords;
  expect(first).toHaveLength(2);
  await db.runAsync('INSERT INTO word_memories VALUES (?, ?, ?)', first[0].id, "it's coffee", 't');
  const [pack, other] = await Promise.all([generate(), generate()]);
  expect(pack.packStatus).toBe('ready');
  expect(other.id).toBe(pack.id);
  expect(generateStructured).toHaveBeenCalledTimes(5);
  expect(pack.batches[0].activeWords.map(w => w.lemma)).toEqual(plan.activeLemmas);
  expect(pack.batches[0].activeWords[0].memoryText).toBe("it's coffee");
});

it('retains support for v1 backups without pending jobs', async () => {
  const backup = await serializeDatabaseBackup(db);
  delete backup.tables.pending_jobs;
  await enqueuePendingJob(db, 'generate_scene_card', { batchId: 1 });
  await restoreDatabaseBackup(db, backup);
  expect((await getDashboardCounts(db)).queuedJobs).toBe(0);
});

it('sets the onboarding image provider on first boot and keeps later choices on reopen', async () => {
  sql.close();
  sql = new DatabaseSync(':memory:');
  await getDb();
  const config = () => sql.prepare('SELECT image_provider FROM provider_configs').get();
  expect(config()?.image_provider).toBe('cloudflare_image');
  sql.exec("UPDATE provider_configs SET image_provider = 'openai_image'");
  await enqueuePendingJob(db, 'generate_scene_card', { batchId: 1 });
  sql.exec("UPDATE pending_jobs SET status = 'running'");
  await resetDbConnectionForTests();
  await getDb();
  expect(config()?.image_provider).toBe('openai_image');
  expect((await getDashboardCounts(db)).queuedJobs).toBe(1);
  await resetDbConnectionForTests();
});
