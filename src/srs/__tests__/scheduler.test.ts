import { describe, expect, it } from 'vitest';
import { createInitialSrsRecord, estimateRetrievability, scheduleReview } from '../scheduler';

describe('FSRS-7 scheduler wrapper', () => {
  it('creates an initial record and advances intervals on Good reviews', async () => {
    const t0 = new Date('2026-12-26T09:00:00.000Z');
    const initial = await createInitialSrsRecord(42, t0);
    expect(initial.wordCardId).toBe(42);
    expect(initial.reps).toBe(0);

    const first = await scheduleReview(initial, 3, t0);
    expect(first.nextRecord.reps).toBe(1);
    expect(new Date(first.nextDueAt).getTime()).toBeGreaterThan(t0.getTime());

    const t1 = new Date(first.nextDueAt);
    const second = await scheduleReview(first.nextRecord, 3, t1);
    expect(second.nextRecord.reps).toBe(2);
    expect(new Date(second.nextDueAt).getTime()).toBeGreaterThan(t1.getTime());
  });

  it('increases lapses when answered Again (1) after review graduation', async () => {
    const t0 = new Date('2026-12-26T09:00:00.000Z');
    const initial = await createInitialSrsRecord(7, t0);
    const r1 = await scheduleReview(initial, 4, t0); // Easy graduates immediately
    const t1 = new Date(r1.nextDueAt);
    const r2 = await scheduleReview(r1.nextRecord, 1, t1); // Again
    expect(r2.nextRecord.lapses).toBeGreaterThanOrEqual(1);
  });

  it('estimates retrievability decaying over elapsed time', async () => {
    const t0 = new Date('2026-12-26T09:00:00.000Z');
    const initial = await createInitialSrsRecord(9, t0);
    const reviewed = await scheduleReview(initial, 4, t0);

    const rNear = await estimateRetrievability(
      reviewed.nextRecord,
      new Date('2026-12-26T15:00:00.000Z'),
    );
    const rFar = await estimateRetrievability(
      reviewed.nextRecord,
      new Date('2027-01-15T09:00:00.000Z'),
    );

    expect(rNear).toBeGreaterThan(0);
    expect(rNear).toBeLessThanOrEqual(1);
    expect(rNear).toBeGreaterThan(rFar);
  });
});
