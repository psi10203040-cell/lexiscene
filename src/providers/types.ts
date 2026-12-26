import type { ZodType } from 'zod';
import type {
  ImageProviderId,
  LLMProviderId,
  SoundProviderId,
  TTSProviderId,
} from '@/types/domain';

export class ProviderAuthError extends Error {
  readonly provider: string;
  constructor(provider: string, message: string) {
    super(message);
    this.name = 'ProviderAuthError';
    this.provider = provider;
  }
}

export class ProviderRequestError extends Error {
  readonly provider: string;
  readonly status?: number;
  constructor(provider: string, message: string, status?: number) {
    super(message);
    this.name = 'ProviderRequestError';
    this.provider = provider;
    this.status = status;
  }
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export interface StructuredGenerationRequest<T> {
  systemInstruction: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  schema: ZodType<T>;
  temperature?: number;
}

export interface LLMProvider {
  readonly id: LLMProviderId;
  readonly model: string;
  generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T>;
  testConnection(): Promise<ConnectionTestResult>;
}

export interface ImageGenerationRequest {
  prompt: string;
  aspectRatio?: '1:1' | '16:9' | '4:3';
}

export interface BinaryMediaResult {
  base64: string;
  mimeType: string;
}

export interface ImageProvider {
  readonly id: ImageProviderId;
  readonly model: string;
  generateImage(request: ImageGenerationRequest): Promise<BinaryMediaResult>;
  testConnection(): Promise<ConnectionTestResult>;
}

export interface TTSRequest {
  text: string;
  voice?: string;
  style?: string;
}

export interface TTSProvider {
  readonly id: TTSProviderId;
  readonly model: string;
  synthesizeSpeech(request: TTSRequest): Promise<BinaryMediaResult>;
  testConnection(): Promise<ConnectionTestResult>;
}

export interface SoundSearchRequest {
  queries: string[];
  maxDurationSec?: number;
}

export interface SoundMatchResult {
  audioUrl: string;
  mimeType: string;
  title: string;
  attribution: string;
  queryUsed: string;
  durationSec: number;
}

export interface SoundProvider {
  readonly id: SoundProviderId;
  searchSound(request: SoundSearchRequest): Promise<SoundMatchResult>;
  testConnection(): Promise<ConnectionTestResult>;
}

export type FetchLike = typeof fetch;
