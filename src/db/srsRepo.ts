import type { SQLiteDatabase } from 'expo-sqlite';
import type { QuizAttempt, QuizSession, SrsCardRecord } from '@/types/domain';

interface SrsCardRow {
  word_card_id: number;
  due_at: string;
  last_review_at: string | null;
  stability: number;
  stability_fast: number;
  difficulty: number;
  scheduled_days: number;
  learning_step: number;
  reps: number;
  lapses: number;
  state: number;
  updated_at: string;
}

function mapSrsRow(row: SrsCardRow): SrsCardRecord {
  return {
    wordCardId: row.word_card_id,
    dueAt: row.due_at,
    lastReviewAt: row.last_review_at,
    stability: row.stability,
    stabilityFast: row.stability_fast,
    difficulty: row.difficulty,
    scheduledDays: row.scheduled_days,
    learningStep: row.learning_step,
    reps: row.reps,
    lapses: row.lapses,
    state: row.state,
    updatedAt: row.updated_at,
  };
}

export async function upsertSrsCard(db: SQLiteDatabase, record: SrsCardRecord): Promise<void> {
  await db.runAsync(
    `INSERT INTO srs_cards (
       word_card_id, due_at, last_review_at, stability, stability_fast, difficulty,
       scheduled_days, learning_step, reps, lapses, state, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(word_card_id) DO UPDATE SET
       due_at = excluded.due_at,
       last_review_at = excluded.last_review_at,
       stability = excluded.stability,
       stability_fast = excluded.stability_fast,
       difficulty = excluded.difficulty,
       scheduled_days = excluded.scheduled_days,
       learning_step = excluded.learning_step,
       reps = excluded.reps,
       lapses = excluded.lapses,
       state = excluded.state,
       updated_at = excluded.updated_at`,
    record.wordCardId,
    record.dueAt,
    record.lastReviewAt,
    record.stability,
    record.stabilityFast,
    record.difficulty,
    record.scheduledDays,
    record.learningStep,
    record.reps,
    record.lapses,
    record.state,
    record.updatedAt,
  );
}

export async function getSrsCard(
  db: SQLiteDatabase,
  wordCardId: number,
): Promise<SrsCardRecord | null> {
  const row = await db.getFirstAsync<SrsCardRow>(
    'SELECT * FROM srs_cards WHERE word_card_id = ?',
    wordCardId,
  );
  return row ? mapSrsRow(row) : null;
}

export async function getDueReviewCards(
  db: SQLiteDatabase,
  nowIso: string,
  limit: number,
  excludeWordCardIds: number[] = [],
): Promise<SrsCardRecord[]> {
  if (excludeWordCardIds.length > 0) {
    const placeholders = excludeWordCardIds.map(() => '?').join(', ');
    const rows = await db.getAllAsync<SrsCardRow>(
      `SELECT * FROM srs_cards
       WHERE due_at <= ? AND reps > 0 AND word_card_id NOT IN (${placeholders})
       ORDER BY due_at ASC
       LIMIT ?`,
      nowIso,
      ...excludeWordCardIds,
      limit,
    );
    return rows.map(mapSrsRow);
  }

  const rows = await db.getAllAsync<SrsCardRow>(
    `SELECT * FROM srs_cards
     WHERE due_at <= ? AND reps > 0
     ORDER BY due_at ASC
     LIMIT ?`,
    nowIso,
    limit,
  );
  return rows.map(mapSrsRow);
}

export async function countDueReviewCards(db: SQLiteDatabase, nowIso: string): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM srs_cards WHERE due_at <= ? AND reps > 0`,
    nowIso,
  );
  return row?.count ?? 0;
}

export async function createQuizSession(
  db: SQLiteDatabase,
  targetDate: string,
  totalQuestions: number,
): Promise<QuizSession> {
  const startedAt = new Date().toISOString();
  const res = await db.runAsync(
    `INSERT INTO quiz_sessions (target_date, started_at, total_questions, correct_count)
     VALUES (?, ?, ?, 0)`,
    targetDate,
    startedAt,
    totalQuestions,
  );

  return {
    id: res.lastInsertRowId,
    targetDate,
    startedAt,
    completedAt: null,
    totalQuestions,
    correctCount: 0,
  };
}

export async function completeQuizSession(
  db: SQLiteDatabase,
  sessionId: number,
  correctCount: number,
): Promise<void> {
  await db.runAsync(
    `UPDATE quiz_sessions SET completed_at = ?, correct_count = ? WHERE id = ?`,
    new Date().toISOString(),
    correctCount,
    sessionId,
  );
}

export async function recordQuizAttempt(
  db: SQLiteDatabase,
  attempt: Omit<QuizAttempt, 'id' | 'createdAt'>,
): Promise<number> {
  const now = new Date().toISOString();
  const res = await db.runAsync(
    `INSERT INTO quiz_attempts (
       session_id, word_card_id, is_review_word, prompt_sentence, translation_hint,
       expected_forms_json, user_answer, is_correct, match_kind, used_hint,
       inferred_rating, manual_override_rating, response_ms, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    attempt.sessionId,
    attempt.wordCardId,
    attempt.isReviewWord ? 1 : 0,
    attempt.promptSentence,
    attempt.translationHint,
    JSON.stringify(attempt.expectedForms),
    attempt.userAnswer,
    attempt.isCorrect ? 1 : 0,
    attempt.matchKind,
    attempt.usedHint ? 1 : 0,
    attempt.inferredRating,
    attempt.manualOverrideRating,
    attempt.responseMs,
    now,
  );
  return res.lastInsertRowId;
}

export async function updateQuizAttemptManualOverride(
  db: SQLiteDatabase,
  attemptId: number,
  rating: 1 | 2 | 3 | 4,
): Promise<void> {
  await db.runAsync(
    `UPDATE quiz_attempts SET manual_override_rating = ? WHERE id = ?`,
    rating,
    attemptId,
  );
}
