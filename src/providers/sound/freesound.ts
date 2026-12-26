import {
  ProviderAuthError,
  ProviderRequestError,
  type ConnectionTestResult,
  type FetchLike,
  type SoundMatchResult,
  type SoundProvider,
  type SoundSearchRequest,
} from '../types';

const FREESOUND_SEARCH_ENDPOINT = 'https://freesound.org/apiv2/search/text/';

interface FreesoundResultItem {
  id: number;
  name: string;
  username: string;
  license: string;
  duration: number;
  previews?: {
    'preview-hq-mp3'?: string;
    'preview-lq-mp3'?: string;
  };
}

interface FreesoundSearchResponse {
  count?: number;
  results?: FreesoundResultItem[];
  detail?: string;
}

export class FreesoundProvider implements SoundProvider {
  readonly id = 'freesound' as const;
  private readonly apiKey: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: { apiKey: string; fetchImpl?: FetchLike }) {
    this.apiKey = options.apiKey.trim();
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async searchSound(request: SoundSearchRequest): Promise<SoundMatchResult> {
    if (!this.apiKey) {
      throw new ProviderAuthError(this.id, 'Freesound API 키가 설정되어 있지 않습니다.');
    }

    const maxDuration = request.maxDurationSec ?? 45;
    const queries = request.queries.map((q) => q.trim()).filter(Boolean);
    if (queries.length === 0) {
      throw new ProviderRequestError(this.id, '환경음 검색 쿼리가 비어 있습니다.');
    }

    for (const query of queries) {
      const params = new URLSearchParams({
        query,
        filter: `duration:[3 TO ${maxDuration}]`,
        sort: 'rating_desc',
        page_size: '5',
        fields: 'id,name,username,license,duration,previews',
        token: this.apiKey,
      });

      const response = await this.fetchImpl(`${FREESOUND_SEARCH_ENDPOINT}?${params.toString()}`, {
        method: 'GET',
      });

      const rawText = await response.text();
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new ProviderAuthError(this.id, `Freesound 인증 오류 (${response.status})`);
        }
        throw new ProviderRequestError(
          this.id,
          `Freesound 요청 실패 (${response.status}): ${rawText.slice(0, 180)}`,
          response.status,
        );
      }

      const data = JSON.parse(rawText) as FreesoundSearchResponse;
      const match = data.results?.find(
        (item) => item.previews?.['preview-hq-mp3'] || item.previews?.['preview-lq-mp3'],
      );
      if (match) {
        const audioUrl =
          match.previews?.['preview-hq-mp3'] || match.previews?.['preview-lq-mp3'] || '';
        return {
          audioUrl,
          mimeType: 'audio/mpeg',
          title: match.name,
          attribution: `"${match.name}" by ${match.username} (${match.license}) via Freesound`,
          queryUsed: query,
          durationSec: match.duration,
        };
      }
    }

    throw new ProviderRequestError(
      this.id,
      `조건에 맞는 Freesound 음원을 찾지 못했습니다: ${queries.join(', ')}`,
    );
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const match = await this.searchSound({ queries: ['rain ambience'] });
      return {
        ok: Boolean(match.audioUrl),
        latencyMs: Date.now() - started,
        detail: `Freesound 연결 성공 (샘플: ${match.title})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
