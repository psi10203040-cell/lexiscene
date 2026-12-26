import type { SrsRatingValue } from './scheduler';

export type AnswerMatchKind = 'exact' | 'inflection' | 'typo' | 'wrong';

export interface GradeInput {
  userAnswer: string;
  primaryExpected: string;
  acceptedForms?: string[];
  lemma?: string;
  usedHint?: boolean;
  revealedAnswer?: boolean;
  responseMs?: number;
}

export interface GradeResult {
  isCorrect: boolean;
  matchKind: AnswerMatchKind;
  matchedForm: string | null;
  inferredRating: SrsRatingValue;
  feedbackKo: string;
}

const FAST_EASY_MS = 3_500;
const SLOW_HARD_MS = 12_000;
const MIN_TYPO_TOLERANCE_LENGTH = 5;

export function normalizeAnswer(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/^[\s"'.,!?;:()\[\]-]+|[\s"'.,!?;:()\[\]-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j];
    }
  }

  return prev[b.length];
}

export function gradeFillInTheBlank(input: GradeInput): GradeResult {
  const normalizedUser = normalizeAnswer(input.userAnswer);
  const normalizedPrimary = normalizeAnswer(input.primaryExpected);
  const responseMs = input.responseMs ?? 6_000;
  const usedHint = input.usedHint ?? false;

  if (input.revealedAnswer || normalizedUser.length === 0) {
    return {
      isCorrect: false,
      matchKind: 'wrong',
      matchedForm: null,
      inferredRating: 1,
      feedbackKo: '정답을 확인하고 플래시카드로 다시 기억을 다져보세요.',
    };
  }

  // 1. Exact match with primary expected answer
  if (normalizedUser === normalizedPrimary) {
    const inferredRating: SrsRatingValue = usedHint || responseMs > SLOW_HARD_MS
      ? 2
      : responseMs <= FAST_EASY_MS
        ? 4
        : 3;

    return {
      isCorrect: true,
      matchKind: 'exact',
      matchedForm: input.primaryExpected,
      inferredRating,
      feedbackKo: usedHint
        ? '힌트를 활용해 정확히 맞혔습니다!'
        : inferredRating === 4
          ? '완벽하고 빠르게 떠올렸습니다!'
          : '정확합니다!',
    };
  }

  // 2. Inflection / lemma variant match
  const variantCandidates = [
    ...(input.acceptedForms ?? []),
    ...(input.lemma ? [input.lemma] : []),
  ].filter((form) => normalizeAnswer(form) !== normalizedPrimary);

  for (const variant of variantCandidates) {
    if (normalizeAnswer(variant) === normalizedUser) {
      const inferredRating: SrsRatingValue = usedHint || responseMs > SLOW_HARD_MS ? 2 : 3;
      return {
        isCorrect: true,
        matchKind: 'inflection',
        matchedForm: variant,
        inferredRating,
        feedbackKo: `정답 처리되었습니다! (문맥상 자연스러운 형태: ${input.primaryExpected})`,
      };
    }
  }

  // 3. Single-character typo tolerance for words of length >= 5
  const allTargets = [input.primaryExpected, ...variantCandidates];
  for (const target of allTargets) {
    const normalizedTarget = normalizeAnswer(target);
    if (
      normalizedTarget.length >= MIN_TYPO_TOLERANCE_LENGTH &&
      levenshteinDistance(normalizedUser, normalizedTarget) === 1
    ) {
      return {
        isCorrect: true,
        matchKind: 'typo',
        matchedForm: target,
        inferredRating: 2,
        feedbackKo: `작은 오타가 있어 정답(어려움)으로 처리했습니다. 정확한 철자: ${input.primaryExpected}`,
      };
    }
  }

  // 4. Incorrect
  return {
    isCorrect: false,
    matchKind: 'wrong',
    matchedForm: null,
    inferredRating: 1,
    feedbackKo: `아쉽습니다! 정답은 "${input.primaryExpected}"입니다.`,
  };
}
