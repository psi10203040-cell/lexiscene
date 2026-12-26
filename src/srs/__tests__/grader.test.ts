import { describe, expect, it } from 'vitest';
import { gradeFillInTheBlank, levenshteinDistance, normalizeAnswer } from '../grader';

describe('normalizeAnswer & levenshteinDistance', () => {
  it('normalizes casing, smart quotes, and outer punctuation', () => {
    expect(normalizeAnswer('  “Abandon.” ')).toBe('abandon');
    expect(normalizeAnswer("Don’t")).toBe("don't");
  });

  it('computes edit distance accurately', () => {
    expect(levenshteinDistance('extract', 'extract')).toBe(0);
    expect(levenshteinDistance('extract', 'extrat')).toBe(1);
    expect(levenshteinDistance('cat', 'dog')).toBe(3);
  });
});

describe('gradeFillInTheBlank', () => {
  it('grades fast exact answer as Easy (4)', () => {
    const res = gradeFillInTheBlank({
      userAnswer: 'abandoned',
      primaryExpected: 'abandoned',
      lemma: 'abandon',
      responseMs: 2400,
    });
    expect(res.isCorrect).toBe(true);
    expect(res.matchKind).toBe('exact');
    expect(res.inferredRating).toBe(4);
  });

  it('grades normal exact answer as Good (3) and slow/hinted exact answer as Hard (2)', () => {
    const normal = gradeFillInTheBlank({
      userAnswer: 'Abandoned ',
      primaryExpected: 'abandoned',
      responseMs: 6500,
    });
    expect(normal.inferredRating).toBe(3);

    const hinted = gradeFillInTheBlank({
      userAnswer: 'abandoned',
      primaryExpected: 'abandoned',
      usedHint: true,
      responseMs: 2000,
    });
    expect(hinted.inferredRating).toBe(2);

    const slow = gradeFillInTheBlank({
      userAnswer: 'abandoned',
      primaryExpected: 'abandoned',
      responseMs: 15000,
    });
    expect(slow.inferredRating).toBe(2);
  });

  it('accepts lemma and inflection variants as correct', () => {
    const res = gradeFillInTheBlank({
      userAnswer: 'abandon',
      primaryExpected: 'abandoned',
      acceptedForms: ['abandon', 'abandoning'],
      lemma: 'abandon',
      responseMs: 5000,
    });
    expect(res.isCorrect).toBe(true);
    expect(res.matchKind).toBe('inflection');
    expect(res.inferredRating).toBe(3);
  });

  it('tolerates 1-character typo on words >= 5 chars and rates as Hard (2)', () => {
    const res = gradeFillInTheBlank({
      userAnswer: 'abandond',
      primaryExpected: 'abandoned',
      responseMs: 4000,
    });
    expect(res.isCorrect).toBe(true);
    expect(res.matchKind).toBe('typo');
    expect(res.inferredRating).toBe(2);
  });

  it('does not tolerate typo on short words (< 5 chars)', () => {
    const res = gradeFillInTheBlank({
      userAnswer: 'bire',
      primaryExpected: 'bare',
    });
    expect(res.isCorrect).toBe(false);
    expect(res.matchKind).toBe('wrong');
    expect(res.inferredRating).toBe(1);
  });

  it('grades empty or revealed answers as Again (1)', () => {
    expect(
      gradeFillInTheBlank({ userAnswer: '   ', primaryExpected: 'extract' }).inferredRating,
    ).toBe(1);
    expect(
      gradeFillInTheBlank({
        userAnswer: 'extract',
        primaryExpected: 'extract',
        revealedAnswer: true,
      }).isCorrect,
    ).toBe(false);
  });
});
