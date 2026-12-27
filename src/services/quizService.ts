import { inTransaction } from '@/db/transaction';
import type { SrsCardRecord } from '@/types/domain';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  completeQuizSession,
  createQuizSession,
  getDueReviewCards,
  getSrsCard,
  recordQuizAttempt,
  updateQuizAttemptManualOverride,
  upsertSrsCard,
} from '@/db/srsRepo';
import {
  getHydratedDailyPack,
  getHydratedSceneCardsForWordIds,
  getHydratedWordCardById,
  type HydratedSceneCard,
  type HydratedWordCard,
} from '@/db/vocabRepo';
import type { ActiveProviderBundle } from '@/providers/registry';
import { gradeFillInTheBlank, type GradeResult } from '@/srs/grader';
import {
  createInitialSrsRecord,
  scheduleReview,
  type SrsRatingValue,
} from '@/srs/scheduler';
import { GeneratedQuizBatchSchema } from '@/types/domain';
import { buildQuizBatchPrompts, QUIZ_BATCH_JSON_SCHEMA } from './prompts';

export interface QuizQuestionItem {
  word: HydratedWordCard;
  isReviewWord: boolean;
  promptSentence: string;
  translationHint: string;
  expectedForms: string[];
}

export interface QuizOutcomeEntry {
  attemptId: number;
  beforeReview: SrsCardRecord;
  reviewedAt: string;
  wordCardId: number;
  isReviewWord: boolean;
  isCorrect: boolean;
  inferredRating: SrsRatingValue;
  manualOverrideRating: SrsRatingValue | null;
  grade: GradeResult;
  nextDueAt: string;
  scheduledDays: number;
}

export function buildOfflineFallbackQuestion(
  word: HydratedWordCard,
  isReviewWord: boolean,
): QuizQuestionItem {
  const escaped = word.lemma.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stem = word.lemma.length > 4 ? word.lemma.slice(0, word.lemma.length - 1) : word.lemma;
  const escapedStem = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exactRe = new RegExp(`\\b${escaped}[a-z]*\\b`, 'i');
  const stemRe = new RegExp(`\\b${escapedStem}[a-z]*\\b`, 'i');

  for (const ex of word.examples) {
    const match = ex.sentence.match(exactRe) ?? ex.sentence.match(stemRe);
    if (match) {
      const matchedToken = match[0];
      const promptSentence = ex.sentence.replace(matchedToken, '____');
      const expectedForms = Array.from(new Set([matchedToken, word.lemma]));
      return {
        word,
        isReviewWord,
        promptSentence,
        translationHint: ex.translation,
        expectedForms,
      };
    }
  }

  return {
    word,
    isReviewWord,
    promptSentence: `In this context, the right word for "${word.coreMeaningKo}" is ____.`,
    translationHint: `${word.coreMeaningKo} (${word.partOfSpeech})`,
    expectedForms: [word.lemma],
  };
}

export async function prepareDailyQuiz(params: {
  db: SQLiteDatabase;
  targetDate: string;
  dailyReviewCap: number;
  bundle?: ActiveProviderBundle;
}): Promise<{
  sessionId: number;
  questions: QuizQuestionItem[];
  todaySceneCards: HydratedSceneCard[];
}> {
  const { db, targetDate, dailyReviewCap, bundle } = params;
  const nowIso = new Date().toISOString();

  const todayPack = await getHydratedDailyPack(db, targetDate);
  const todayWords: HydratedWordCard[] =
    todayPack?.batches.flatMap((b) => b.activeWords.filter((w) => Boolean(w.learnedAt))) ?? [];

  const todayWordIds = todayWords.map((w) => w.id);
  const dueSrs = await getDueReviewCards(db, nowIso, dailyReviewCap, todayWordIds);

  const reviewWordsRaw = await Promise.all(
    dueSrs.map((srs) => getHydratedWordCardById(db, srs.wordCardId)),
  );
  const reviewWords = reviewWordsRaw.filter((w): w is HydratedWordCard => w !== null);

  const combined: Array<{ word: HydratedWordCard; isReviewWord: boolean }> = [
    ...todayWords.map((word) => ({ word, isReviewWord: false })),
    ...reviewWords.map((word) => ({ word, isReviewWord: true })),
  ];

  const generatedMap = new Map<
    number,
    { promptSentence: string; translationHint: string; expectedForms: string[] }
  >();

  if (bundle && combined.length > 0) {
    try {
      const { systemInstruction, prompt } = buildQuizBatchPrompts(
        combined.map((item) => ({
          wordCardId: item.word.id,
          lemma: item.word.lemma,
          coreMeaningKo: item.word.coreMeaningKo,
          partOfSpeech: item.word.partOfSpeech,
        })),
      );
      const res = await bundle.llm.generateStructured({
        systemInstruction,
        prompt,
        jsonSchema: QUIZ_BATCH_JSON_SCHEMA,
        schema: GeneratedQuizBatchSchema,
        temperature: 0.5,
      });
      for (const q of res.questions) {
        generatedMap.set(q.wordCardId, {
          promptSentence: q.promptSentence,
          translationHint: q.translationHint,
          expectedForms: q.expectedForms,
        });
      }
    } catch {
      // Offline or LLM error -> seamlessly fall back to local sentence blanking
    }
  }

  const questions: QuizQuestionItem[] = combined.map(({ word, isReviewWord }) => {
    const aiQuestion = generatedMap.get(word.id);
    if (aiQuestion && aiQuestion.promptSentence.includes('____')) {
      return {
        word,
        isReviewWord,
        promptSentence: aiQuestion.promptSentence,
        translationHint: aiQuestion.translationHint,
        expectedForms:
          aiQuestion.expectedForms.length > 0 ? aiQuestion.expectedForms : [word.lemma],
      };
    }
    return buildOfflineFallbackQuestion(word, isReviewWord);
  });

  const session = await createQuizSession(db, targetDate, questions.length);
  const todaySceneCards =
    todayPack?.batches
      .map((b) => b.sceneCard)
      .filter((sc): sc is HydratedSceneCard => sc !== null && sc.generationStatus === 'ready') ??
    [];

  return {
    sessionId: session.id,
    questions,
    todaySceneCards,
  };
}

export async function submitQuizAnswer(params: {
  db: SQLiteDatabase;
  sessionId: number;
  question: QuizQuestionItem;
  userAnswer: string;
  usedHint: boolean;
  revealedAnswer: boolean;
  responseMs: number;
}): Promise<QuizOutcomeEntry> {
  const { db, sessionId, question, userAnswer, usedHint, revealedAnswer, responseMs } = params;
  const now = new Date();

  const primaryExpected = question.expectedForms[0] ?? question.word.lemma;
  const grade = gradeFillInTheBlank({
    userAnswer,
    primaryExpected,
    acceptedForms: question.expectedForms.slice(1),
    lemma: question.word.lemma,
    usedHint,
    revealedAnswer,
    responseMs,
  });

  return inTransaction(db, async () => {
    const existingSrs =
      (await getSrsCard(db, question.word.id)) ??
      (await createInitialSrsRecord(question.word.id, now));
    const scheduled = await scheduleReview(existingSrs, grade.inferredRating, now);
    await upsertSrsCard(db, scheduled.nextRecord);

    const attemptId = await recordQuizAttempt(db, {
      sessionId,
      wordCardId: question.word.id,
      isReviewWord: question.isReviewWord,
      promptSentence: question.promptSentence,
      translationHint: question.translationHint,
      expectedForms: question.expectedForms,
      userAnswer,
      isCorrect: grade.isCorrect,
      matchKind: grade.matchKind,
      usedHint,
      inferredRating: grade.inferredRating,
      manualOverrideRating: null,
      responseMs,
    });

    return {
      attemptId,
      beforeReview: existingSrs,
      reviewedAt: now.toISOString(),
      wordCardId: question.word.id,
      isReviewWord: question.isReviewWord,
      isCorrect: grade.isCorrect,
      inferredRating: grade.inferredRating,
      manualOverrideRating: null,
      grade,
      nextDueAt: scheduled.nextDueAt,
      scheduledDays: scheduled.scheduledDays,
    };
  });
}

export async function applyManualAgainOverride(params: {
  db: SQLiteDatabase;
  outcome: QuizOutcomeEntry;
}): Promise<QuizOutcomeEntry> {
  const { db, outcome } = params;
  if (outcome.manualOverrideRating === 1) return outcome;
  const rescheduled = await scheduleReview(outcome.beforeReview, 1, new Date(outcome.reviewedAt));
  await inTransaction(db, async () => {
    const current = await getSrsCard(db, outcome.wordCardId);
    if (current?.updatedAt !== outcome.reviewedAt) {
      throw new Error('이미 다른 복습 결과가 저장되었습니다.');
    }
    await upsertSrsCard(db, rescheduled.nextRecord);
    await updateQuizAttemptManualOverride(db, outcome.attemptId, 1);
  });

  return {
    ...outcome,
    manualOverrideRating: 1,
    nextDueAt: rescheduled.nextDueAt,
    scheduledDays: rescheduled.scheduledDays,
  };
}

export async function finalizeQuizAndSelectSceneCards(params: {
  db: SQLiteDatabase;
  sessionId: number;
  todaySceneCards: HydratedSceneCard[];
  outcomes: QuizOutcomeEntry[];
}): Promise<HydratedSceneCard[]> {
  const { db, sessionId, todaySceneCards, outcomes } = params;
  const correctCount = outcomes.filter((o) => o.isCorrect && o.manualOverrideRating !== 1).length;
  await completeQuizSession(db, sessionId, correctCount);

  const strugglingReviewWordIds = outcomes
    .filter((o) => {
      if (!o.isReviewWord) return false;
      const effectiveRating = o.manualOverrideRating ?? o.inferredRating;
      return !o.isCorrect || effectiveRating <= 2;
    })
    .map((o) => o.wordCardId);

  const reviewSceneCards = await getHydratedSceneCardsForWordIds(db, strugglingReviewWordIds);
  return selectEndOfQuizSceneCards(todaySceneCards, reviewSceneCards);
}

/**
 * Pure deduplicating selector:
 * Always includes today's Scene Cards first, followed by deduplicated original Scene Cards
 * for missed/borderline past review words.
 */
export function selectEndOfQuizSceneCards(
  todaySceneCards: HydratedSceneCard[],
  strugglingReviewSceneCards: HydratedSceneCard[],
): HydratedSceneCard[] {
  const seenIds = new Set<number>();
  const ordered: HydratedSceneCard[] = [];

  for (const card of [...todaySceneCards, ...strugglingReviewSceneCards]) {
    if (seenIds.has(card.id)) continue;
    seenIds.add(card.id);
    ordered.push(card);
  }
  return ordered;
}
