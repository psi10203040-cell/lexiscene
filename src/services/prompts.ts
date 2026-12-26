import type { LearningProfile } from '@/types/domain';

const WORD_ITEM_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    lemma: { type: 'string' },
    phonetic: { type: 'string' },
    partOfSpeech: { type: 'string' },
    coreMeaningKo: { type: 'string' },
    etymologySummary: { type: 'string' },
    cognitiveNuance: { type: 'string' },
    imagePrompt: { type: 'string' },
    morphemes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          canonicalKey: { type: 'string' },
          displayForm: { type: 'string' },
          type: { type: 'string', enum: ['prefix', 'root', 'suffix', 'stem', 'radical'] },
          allomorphs: { type: 'array', items: { type: 'string' } },
          coreMeaning: { type: 'string' },
          cognitiveNote: { type: 'string' },
        },
        required: ['canonicalKey', 'displayForm', 'type', 'allomorphs', 'coreMeaning', 'cognitiveNote'],
        additionalProperties: false,
      },
    },
    examples: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sentence: { type: 'string' },
          translation: { type: 'string' },
        },
        required: ['sentence', 'translation'],
        additionalProperties: false,
      },
    },
  },
  required: [
    'lemma',
    'phonetic',
    'partOfSpeech',
    'coreMeaningKo',
    'etymologySummary',
    'cognitiveNuance',
    'imagePrompt',
    'morphemes',
    'examples',
  ],
  additionalProperties: false,
};

export const THEME_PLAN_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    themeTitle: { type: 'string' },
    themeDescription: { type: 'string' },
    activeLemmas: { type: 'array', items: { type: 'string' } },
    bufferLemmas: { type: 'array', items: { type: 'string' } },
  },
  required: ['themeTitle', 'themeDescription', 'activeLemmas', 'bufferLemmas'],
  additionalProperties: false,
};

export const WORD_DETAILS_CHUNK_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    words: {
      type: 'array',
      items: WORD_ITEM_JSON_SCHEMA,
    },
  },
  required: ['words'],
  additionalProperties: false,
};

export const THEME_BATCH_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    themeTitle: { type: 'string' },
    themeDescription: { type: 'string' },
    activeWords: {
      type: 'array',
      items: WORD_ITEM_JSON_SCHEMA,
    },
    bufferWords: {
      type: 'array',
      items: WORD_ITEM_JSON_SCHEMA,
    },
  },
  required: ['themeTitle', 'themeDescription', 'activeWords', 'bufferWords'],
  additionalProperties: false,
};

export const SCENE_CARD_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    sceneText: { type: 'string' },
    sceneTranslation: { type: 'string' },
    imagePrompt: { type: 'string' },
    soundQueries: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['sceneText', 'sceneTranslation', 'imagePrompt', 'soundQueries'],
  additionalProperties: false,
};

export const QUIZ_BATCH_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          wordCardId: { type: 'number' },
          promptSentence: { type: 'string' },
          translationHint: { type: 'string' },
          expectedForms: { type: 'array', items: { type: 'string' } },
        },
        required: ['wordCardId', 'promptSentence', 'translationHint', 'expectedForms'],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
};

export function buildThemePlanPrompts(params: {
  profile: LearningProfile;
  excludedLemmas: string[];
  batchIndex: number;
  totalBatches: number;
  existingThemeTitles: string[];
}): { systemInstruction: string; prompt: string } {
  const { profile, excludedLemmas, batchIndex, totalBatches, existingThemeTitles } = params;
  const recentExcluded = excludedLemmas.slice(-180).join(', ');

  return {
    systemInstruction:
      'You are an expert English vocabulary curriculum designer for Korean learners. Return compact, strict JSON.',
    prompt: [
      `Target language: ${profile.languageCode} (English)`,
      `Learner CEFR level: ${profile.cefrLevel}`,
      `Learner interests: ${profile.interests.join(', ') || '일상'}`,
      `Learner goal: ${profile.goalText}`,
      `Batch ${batchIndex + 1} of ${totalBatches}.`,
      existingThemeTitles.length > 0
        ? `Avoid repeating these themes already selected today: ${existingThemeTitles.join(' | ')}`
        : '',
      recentExcluded ? `Strictly exclude already known/learned words: ${recentExcluded}` : '',
      'Choose ONE cohesive real-life situation/theme (themeTitle & themeDescription in Korean) so 5 words fit naturally into one memorable scene.',
      'Return exactly 5 activeLemmas + 2 bufferLemmas (base English words matching the same theme & CEFR level).',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export function buildWordDetailsChunkPrompts(params: {
  profile: LearningProfile;
  themeTitle: string;
  themeDescription: string;
  lemmas: string[];
}): { systemInstruction: string; prompt: string } {
  return {
    systemInstruction:
      'You are an expert applied linguist and cognitive-etymology vocabulary tutor for Korean learners of English. ' +
      'Return strict JSON matching the schema. Normalize every morpheme canonicalKey as "en:<type>:<canonical_form>" (e.g., "en:prefix:sub-", "en:root:tract"). ' +
      'For abstract affixes/roots, provide a vivid cognitive-linguistic image schema in Korean. Keep explanations concise and memorable.',
    prompt: [
      `Learner CEFR level: ${params.profile.cefrLevel}`,
      `Theme: ${params.themeTitle} — ${params.themeDescription}`,
      `Create complete vocabulary flashcards for ONLY these ${params.lemmas.length} English words (in exact order): ${params.lemmas.join(', ')}`,
      'For each word:',
      '- imagePrompt: concise, concrete English visual description (zero text inside image).',
      '- etymologySummary & cognitiveNuance: clear Korean explanation.',
      '- morphemes: prefix/root/suffix breakdown with cognitiveNote in Korean.',
      '- examples: exactly 3 natural English sentences with Korean translations.',
    ].join('\n'),
  };
}

export function buildThemeBatchPrompts(params: {
  profile: LearningProfile;
  excludedLemmas: string[];
  batchIndex: number;
  totalBatches: number;
  existingThemeTitles: string[];
}): { systemInstruction: string; prompt: string } {
  const { profile, excludedLemmas, batchIndex, totalBatches, existingThemeTitles } = params;
  const recentExcluded = excludedLemmas.slice(-180).join(', ');

  return {
    systemInstruction:
      'You are an expert applied linguist and cognitive-etymology vocabulary tutor for Korean learners of English. ' +
      'Every explanation must be accurate, vivid, and strictly match the requested JSON schema. ' +
      'For morphemes, always normalize canonicalKey as "<lang>:<type>:<canonical_form>" (e.g., "en:prefix:sub-", "en:root:tract", "en:suffix:-ion"). ' +
      'Whenever an affix or root is abstract, include a clear cognitive-linguistic image schema in Korean.',
    prompt: [
      `Target language: ${profile.languageCode} (English)`,
      `Learner CEFR level: ${profile.cefrLevel}`,
      `Learner interests: ${profile.interests.join(', ') || '일상'}`,
      `Learner goal: ${profile.goalText}`,
      `Batch ${batchIndex + 1} of ${totalBatches}.`,
      existingThemeTitles.length > 0
        ? `Avoid repeating these themes already selected today: ${existingThemeTitles.join(' | ')}`
        : '',
      recentExcluded
        ? `Strictly exclude already known/learned words: ${recentExcluded}`
        : '',
      'Design ONE cohesive real-life situation/theme (themeTitle & themeDescription in Korean) so the 5 activeWords naturally fit into a single memorable scene later.',
      'Provide exactly 5 activeWords + 2 bufferWords (replacement words matching the exact same theme and CEFR level in case the learner already knows one).',
      'For each word:',
      '- Give a concrete, visual imagePrompt in English depicting its core meaning with zero text inside the image.',
      '- Break down prefixes/roots/suffixes cleanly in morphemes (empty array only if monomorphemic with no useful root).',
      '- Provide etymologySummary & cognitiveNuance in Korean.',
      '- Provide exactly 3 natural, distinct English example sentences + Korean translations.',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export function buildSceneCardPrompts(params: {
  themeTitle: string;
  words: Array<{ lemma: string; coreMeaningKo: string; memoryText: string }>;
}): { systemInstruction: string; prompt: string } {
  const wordLines = params.words
    .map((w, i) => {
      const mem = w.memoryText.trim()
        ? `Personal memory: "${w.memoryText.trim()}"`
        : 'Personal memory: (none entered)';
      return `${i + 1}. ${w.lemma} (${w.coreMeaningKo}) — ${mem}`;
    })
    .join('\n');

  return {
    systemInstruction:
      'You are a creative memory-palace director crafting vivid multisensory "Scene Cards" for language retention. ' +
      'Weave all 5 target English words naturally into 1 to 3 evocative English sentences, faithfully incorporating the learner personal memories whenever provided. ' +
      'Also design a cinematic English imagePrompt (no text in image) and 2 to 3 short English ambient/SFX Freesound search queries (2-3 words each, e.g., "rainy cafe ambience", "subway train interior").',
    prompt: [
      `Theme: ${params.themeTitle}`,
      'Target 5 words & learner personal memories:',
      wordLines,
      'Requirements:',
      '- Every one of the 5 target words must appear verbatim (or in a clear inflected form) in sceneText.',
      '- Blend the user personal memories naturally into the single cohesive scene.',
      '- Provide natural Korean translation in sceneTranslation.',
      '- Provide soundQueries ordered from most specific atmosphere to broader ambient fallback.',
    ].join('\n'),
  };
}

export function buildQuizBatchPrompts(
  words: Array<{ wordCardId: number; lemma: string; coreMeaningKo: string; partOfSpeech: string }>,
): { systemInstruction: string; prompt: string } {
  const list = words
    .map(
      (w) =>
        `- wordCardId=${w.wordCardId}, lemma="${w.lemma}", pos="${w.partOfSpeech}", meaning="${w.coreMeaningKo}"`,
    )
    .join('\n');

  return {
    systemInstruction:
      'You are an English vocabulary quiz author. Create fresh, natural fill-in-the-blank sentences (replacing ONLY the target word with "____") ' +
      'with unambiguous context and a natural Korean translationHint that never leaks the English spelling. ' +
      'In expectedForms, put the exact grammatically required form first, followed by the base lemma and any closely acceptable inflections.',
    prompt: [
      'Generate exactly one fill-in-the-blank question for each word below, preserving wordCardId:',
      list,
    ].join('\n'),
  };
}
