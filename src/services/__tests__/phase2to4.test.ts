import { describe, expect, it, vi } from 'vitest';
import type { HydratedSceneCard, HydratedWordCard } from '@/db/vocabRepo';
import { addDaysToDateString } from '@/db/vocabRepo';
import type { LLMProvider } from '@/providers/types';
import {
  containsNonEnglishText,
  ensureEnglishImagePrompt,
} from '../imagePromptTranslator';
import {
  buildOfflineFallbackQuestion,
  selectEndOfQuizSceneCards,
} from '../quizService';
import {
  buildQuizBatchPrompts,
  buildSceneCardPrompts,
  buildThemeBatchPrompts,
} from '../prompts';
import {
  GeneratedQuizBatchSchema,
  GeneratedSceneCardSchema,
  GeneratedThemeBatchSchema,
  type LearningProfile,
} from '@/types/domain';

function makeWord(overrides: Partial<HydratedWordCard> = {}): HydratedWordCard {
  return {
    id: 1,
    batchId: 10,
    languageCode: 'en',
    lemma: 'extract',
    phonetic: '/ɪkˈstrækt/',
    partOfSpeech: 'verb',
    coreMeaningKo: '추출하다, 끌어내다',
    etymologySummary: 'ex-(밖으로) + tract(끌다)',
    cognitiveNuance: '안쪽에 있던 핵심을 바깥으로 힘껏 잡아당겨 꺼내는 이미지',
    imagePrompt: 'Pulling a glowing golden drop from a stone',
    imageAssetId: null,
    ttsAssetId: null,
    status: 'active',
    mediaStatus: 'ready',
    sortOrder: 0,
    learnedAt: '2026-12-26T00:00:00.000Z',
    createdAt: '2026-12-26T00:00:00.000Z',
    imageUri: null,
    ttsUri: null,
    memoryText: '에스프레소 추출할 때 떠올림',
    examples: [
      {
        id: 11,
        wordCardId: 1,
        sortOrder: 0,
        sentence: 'The barista carefully extracted a rich shot of espresso.',
        translation: '바리스타가 진한 에스프레소 한 잔을 정성스럽게 추출했다.',
        ttsAssetId: null,
        ttsUri: null,
      },
    ],
    morphemes: [],
    ...overrides,
  };
}

function makeScene(id: number, batchId: number): HydratedSceneCard {
  return {
    id,
    batchId,
    sceneText: 'Scene text',
    sceneTranslation: '장면 번역',
    imagePrompt: 'prompt',
    soundQuery: 'rain cafe',
    imageAssetId: null,
    ttsAssetId: null,
    soundAssetId: null,
    soundAttribution: null,
    generationStatus: 'ready',
    version: 1,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
    imageUri: null,
    ttsUri: null,
    soundUri: null,
    wordLemmas: ['extract'],
  };
}

describe('Date helpers and prompt builders', () => {
  it('adds days cleanly across month and year boundaries', () => {
    expect(addDaysToDateString('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateString('2026-12-26', 3)).toBe('2026-12-29');
  });

  it('builds theme batch, scene card, and quiz prompts with profile and memories', () => {
    const profile: LearningProfile = {
      id: 1,
      languageCode: 'en',
      cefrLevel: 'B2',
      interests: ['커피', '개발'],
      goalText: '기술 아티클 읽기',
      dailyWordTarget: 10,
      dailyReviewCap: 25,
      onboardingCompleted: true,
      createdAt: '2026-12-26T00:00:00.000Z',
      updatedAt: '2026-12-26T00:00:00.000Z',
    };

    const batchPrompt = buildThemeBatchPrompts({
      profile,
      excludedLemmas: ['apple', 'abandon'],
      batchIndex: 1,
      totalBatches: 2,
      existingThemeTitles: ['아침 출근길'],
    });
    expect(batchPrompt.prompt).toContain('B2');
    expect(batchPrompt.prompt).toContain('아침 출근길');
    expect(batchPrompt.prompt).toContain('abandon');

    const scenePrompt = buildSceneCardPrompts({
      themeTitle: '비 오는 카페',
      words: [{ lemma: 'extract', coreMeaningKo: '추출하다', memoryText: '에스프레소 머신' }],
    });
    expect(scenePrompt.prompt).toContain('에스프레소 머신');

    const quizPrompt = buildQuizBatchPrompts([
      { wordCardId: 1, lemma: 'extract', coreMeaningKo: '추출하다', partOfSpeech: 'verb' },
    ]);
    expect(quizPrompt.prompt).toContain('wordCardId=1');
  });
});

describe('Offline quiz fallback & smart end-of-quiz scene replay', () => {
  it('blanks out inflected occurrences of the lemma in existing examples', () => {
    const word = makeWord();
    const q = buildOfflineFallbackQuestion(word, false);
    expect(q.promptSentence).toBe('The barista carefully ____ a rich shot of espresso.');
    expect(q.expectedForms).toEqual(['extracted', 'extract']);
  });

  it('deduplicates today scenes and struggling past review scenes while keeping today first', () => {
    const today1 = makeScene(101, 1);
    const today2 = makeScene(102, 2);
    const pastMissed = makeScene(55, 9);
    const duplicateToday = makeScene(101, 1);

    const selected = selectEndOfQuizSceneCards([today1, today2], [duplicateToday, pastMissed]);
    expect(selected.map((s) => s.id)).toEqual([101, 102, 55]);
  });
});

describe('Zod structured output schemas', () => {
  it('validates scene card and quiz payloads cleanly', () => {
    const scene = GeneratedSceneCardSchema.parse({
      sceneText: 'She extracted calm from the rain.',
      sceneTranslation: '그녀는 빗속에서 평온함을 끌어냈다.',
      imagePrompt: 'Rainy window coffee shop',
      soundQueries: ['rain cafe ambience'],
    });
    expect(scene.soundQueries).toHaveLength(1);

    const quiz = GeneratedQuizBatchSchema.parse({
      questions: [
        {
          wordCardId: 1,
          promptSentence: 'We must ____ insights from raw logs.',
          translationHint: '우리는 원시 로그에서 통찰을 추출해야 한다.',
          expectedForms: ['extract'],
        },
      ],
    });
    expect(quiz.questions[0].wordCardId).toBe(1);
  });

  it('rejects theme batch with fewer than 5 active words', () => {
    expect(() =>
      GeneratedThemeBatchSchema.parse({
        themeTitle: 't',
        themeDescription: 'd',
        activeWords: [],
        bufferWords: [],
      }),
    ).toThrow();
  });
});

describe('Image prompt English translation pre-processor', () => {
  it('translates Korean or mixed prompts into pure English via LLM before Cloudflare image generation', async () => {
    expect(containsNonEnglishText('비 오는 도쿄 카페 창가')).toBe(true);
    expect(containsNonEnglishText('Rainy Tokyo cafe window at dusk')).toBe(false);

    const generateStructured = vi.fn(async () => ({
      englishPrompt: 'A cozy Tokyo cafe window in warm rain at dusk, soft golden light',
    }));
    const mockLlm: LLMProvider = {
      id: 'openai_oauth',
      model: 'gpt-6.2-sol',
      generateStructured: generateStructured as LLMProvider['generateStructured'],
      testConnection: vi.fn(),
    };

    const translated = await ensureEnglishImagePrompt({
      prompt: '비 오는 도쿄 카페 창가에서 따뜻한 커피를 바라보는 장면',
      llm: mockLlm,
    });
    expect(generateStructured).toHaveBeenCalledTimes(1);
    expect(translated).toBe('A cozy Tokyo cafe window in warm rain at dusk, soft golden light');

    // Pure English skips redundant LLM round-trip unless force=true
    const passthrough = await ensureEnglishImagePrompt({
      prompt: 'A glowing golden drop extracted from dark stone',
      llm: mockLlm,
    });
    expect(generateStructured).toHaveBeenCalledTimes(1);
    expect(passthrough).toBe('A glowing golden drop extracted from dark stone');
  });
});
