import {
  DefaultScheduler,
  Rating,
  State,
  type DefaultSchedulerCard,
  type DefaultScheduler as DefaultSchedulerInstance,
  type Grade,
} from 'ts-fsrs';
import type { SrsCardRecord } from '@/types/domain';

export type SrsRatingValue = 1 | 2 | 3 | 4;

let schedulerPromise: Promise<DefaultSchedulerInstance<'FSRS-7'>> | null = null;

export async function getFsrsScheduler(): Promise<DefaultSchedulerInstance<'FSRS-7'>> {
  if (!schedulerPromise) {
    schedulerPromise = DefaultScheduler({
      version: 'FSRS-7',
      desiredRetention: 0.9,
      enableShortTerm: true,
      learningSteps: ['10m'],
      relearningSteps: ['10m'],
      enableFuzz: false,
      maximumInterval: 3650,
    });
  }
  return schedulerPromise;
}

function toFsrsGrade(rating: SrsRatingValue): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

function toFsrsState(stateValue: number): State {
  switch (stateValue) {
    case State.New:
      return State.New;
    case State.Learning:
      return State.Learning;
    case State.Review:
      return State.Review;
    case State.Relearning:
      return State.Relearning;
    default:
      return State.New;
  }
}

function toScheduleStatus(stateValue: number): 'new' | 'learning' | 'review' {
  switch (stateValue) {
    case State.New:
      return 'new';
    case State.Review:
      return 'review';
    default:
      return 'learning';
  }
}

function recordToFsrsCard(record: SrsCardRecord): DefaultSchedulerCard<'FSRS-7'> {
  return {
    cardId: record.wordCardId,
    dueAt: new Date(record.dueAt),
    lastReviewAt: record.lastReviewAt ? new Date(record.lastReviewAt) : null,
    stability: record.stability,
    stabilityFast: record.stabilityFast,
    difficulty: record.difficulty,
    scheduledDays: record.scheduledDays,
    learningStep: record.learningStep,
    reps: record.reps,
    lapses: record.lapses,
    state: toFsrsState(record.state),
    scheduleStatus: toScheduleStatus(record.state),
  };
}

function fsrsCardToRecord(
  wordCardId: number,
  card: DefaultSchedulerCard<'FSRS-7'>,
  now: Date,
): SrsCardRecord {
  return {
    wordCardId,
    dueAt: card.dueAt.toISOString(),
    lastReviewAt: card.lastReviewAt ? card.lastReviewAt.toISOString() : null,
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    reps: card.reps,
    lapses: card.lapses,
    state: Number(card.state),
    updatedAt: now.toISOString(),
  };
}

export async function createInitialSrsRecord(
  wordCardId: number,
  now: Date = new Date(),
): Promise<SrsCardRecord> {
  const scheduler = await getFsrsScheduler();
  const card = scheduler.newCard({ now, cardId: wordCardId });
  return fsrsCardToRecord(wordCardId, card, now);
}

export interface ReviewScheduleOutcome {
  nextRecord: SrsCardRecord;
  scheduledDays: number;
  nextDueAt: string;
}

export async function scheduleReview(
  record: SrsCardRecord,
  rating: SrsRatingValue,
  now: Date = new Date(),
): Promise<ReviewScheduleOutcome> {
  const scheduler = await getFsrsScheduler();
  const card = recordToFsrsCard(record);
  const result = scheduler.review({
    card,
    grade: toFsrsGrade(rating),
    now,
  });

  const nextRecord = fsrsCardToRecord(record.wordCardId, result.card, now);
  return {
    nextRecord,
    scheduledDays: result.card.scheduledDays,
    nextDueAt: nextRecord.dueAt,
  };
}

export async function estimateRetrievability(
  record: SrsCardRecord,
  now: Date = new Date(),
): Promise<number> {
  if (!record.lastReviewAt || record.reps === 0) {
    return 0;
  }
  const scheduler = await getFsrsScheduler();
  const elapsedDays = Math.max(
    0,
    scheduler.chrono.difference(new Date(record.lastReviewAt), now),
  );
  return scheduler.model.forgettingCurve(
    {
      stability: record.stability,
      stabilityFast: record.stabilityFast,
      difficulty: record.difficulty,
    },
    elapsedDays,
  );
}
