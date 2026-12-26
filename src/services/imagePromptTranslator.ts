import { z } from 'zod';
import type { LLMProvider } from '@/providers/types';

const TranslatedPromptSchema = z.object({
  englishPrompt: z.string().min(1),
});

const TRANSLATED_PROMPT_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    englishPrompt: {
      type: 'string',
      description:
        'Vivid, concrete, purely English visual image generation prompt with zero Korean or non-English characters and no embedded text in the image.',
    },
  },
  required: ['englishPrompt'],
  additionalProperties: false,
};

const NON_ENGLISH_SCRIPT_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3\u3040-\u30FF\u4E00-\u9FFF]/;

export function containsNonEnglishText(text: string): boolean {
  return NON_ENGLISH_SCRIPT_RE.test(text);
}

/**
 * Ensures image generation prompts (especially for Cloudflare Workers AI FLUX/SDXL)
 * are always pure, descriptive English before hitting the ImageProvider.
 *
 * - If the prompt contains Korean/CJK text (or `force` is true), asks the active LLM
 *   to translate & refine it into a concrete English visual prompt.
 * - If it is already pure English and `force` is false, returns it immediately to save latency.
 */
export async function ensureEnglishImagePrompt(params: {
  prompt: string;
  llm: LLMProvider;
  force?: boolean;
}): Promise<string> {
  const raw = params.prompt.trim();
  if (!raw) return raw;

  if (!params.force && !containsNonEnglishText(raw)) {
    return raw;
  }

  try {
    const result = await params.llm.generateStructured({
      systemInstruction:
        'You are an expert AI image prompt translator for FLUX and Stable Diffusion models. ' +
        'Translate any Korean or non-English image description into a concise, vivid, concrete English visual prompt. ' +
        'Output ONLY natural English visual details (subject, setting, lighting, mood, composition). ' +
        'Never include Korean characters and explicitly avoid rendering text/letters inside the picture.',
      prompt: `Translate and refine this image prompt into pure English:\n${raw}`,
      jsonSchema: TRANSLATED_PROMPT_JSON_SCHEMA,
      schema: TranslatedPromptSchema,
      temperature: 0.3,
    });

    const translated = result.englishPrompt.trim();
    return translated.length > 0 ? translated : raw;
  } catch {
    // Graceful fallback if translation fails so image generation isn't hard-blocked
    return raw;
  }
}
