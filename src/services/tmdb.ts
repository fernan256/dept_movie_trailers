import { request } from "undici";
import type { AppConfig } from "../config.js";
import * as cache from "../plugins/cache.js";

export interface TmdbSearchItem {
  id: number;
  media_type?: "movie" | "tv" | "person";
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  popularity?: number;
}

export interface TmdbPaged<T> {
  page: number;
  results: T[];
  total_pages: number;
  total_results: number;
}

export interface TmdbVideo {
  id: string;
  key: string;
  name: string;
  site: string; // "YouTube" | "Vimeo"
  type: string; // "Trailer" | "Teaser" | ...
  official: boolean;
  iso_639_1?: string;
  published_at?: string;
}

export interface Trailer {
  id: string;
  name: string;
  site: string;
  type: string;
  key: string;
  url: string;
  official: boolean;
  publishedAt?: string;
}

export class TmdbError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export class TmdbService {
  constructor(private readonly config: AppConfig) {}

  private async get<T>(path: string, query: Record<string, string | undefined>): Promise<T> {
    const url = new URL(this.config.TMDB_BASE_URL + path);
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== "") url.searchParams.set(k, v);
    }

    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${this.config.TMDB_API_KEY}`,
    };

    let attempt = 0;
    const maxAttempts = 3;
    // Retry on 5xx / 429 with jittered backoff.
    while (true) {
      attempt++;
      try {
        const res = await request(url, {
          method: "GET",
          headers,
          headersTimeout: 2000,
          bodyTimeout: 2000,
        });
        if (res.statusCode >= 200 && res.statusCode < 300) {
          return (await res.body.json()) as T;
        }
        const body = await res.body.text().catch(() => "");
        if ((res.statusCode >= 500 || res.statusCode === 429) && attempt < maxAttempts) {
          await sleep(jitter(attempt));
          continue;
        }
        throw new TmdbError(
          `TMDB ${res.statusCode}: ${body.slice(0, 200)}`,
          res.statusCode,
        );
      } catch (err) {
        if (err instanceof TmdbError) throw err;
        if (attempt >= maxAttempts) {
          throw new TmdbError((err as Error).message ?? "upstream error", 502);
        }
        await sleep(jitter(attempt));
      }
    }
  }

  async search(params: {
    query: string;
    page: number;
    type: "movie" | "tv" | "multi";
    language: string;
  }): Promise<TmdbPaged<TmdbSearchItem>> {
    const { query, page, type, language } = params;
    const k = cache.key(["search", type, language, page, query.toLowerCase()]);
    const { value } = await cache.wrap(k, this.config.CACHE_TTL_SEARCH, () =>
      this.get<TmdbPaged<TmdbSearchItem>>(`/search/${type}`, {
        query,
        page: String(page),
        language,
        include_adult: "false",
      }),
    );
    return value;
  }

  async movieDetails(id: number, language: string): Promise<{ details: unknown; trailers: Trailer[] }> {
    const k = cache.key(["movie", id, language]);
    const { value } = await cache.wrap(k, this.config.CACHE_TTL_DETAILS, async () => {
      const details = await this.get<Record<string, unknown>>(`/movie/${id}`, {
        language,
        append_to_response: "videos",
      });
      const videos = (details.videos as { results?: TmdbVideo[] } | undefined)?.results ?? [];
      return { details: stripVideos(details), trailers: mapTrailers(videos) };
    });
    return value;
  }

  async tvDetails(id: number, language: string): Promise<{ details: unknown; trailers: Trailer[] }> {
    const k = cache.key(["tv", id, language]);
    const { value } = await cache.wrap(k, this.config.CACHE_TTL_DETAILS, async () => {
      const details = await this.get<Record<string, unknown>>(`/tv/${id}`, {
        language,
        append_to_response: "videos",
      });
      const videos = (details.videos as { results?: TmdbVideo[] } | undefined)?.results ?? [];
      return { details: stripVideos(details), trailers: mapTrailers(videos) };
    });
    return value;
  }
}

function stripVideos(obj: Record<string, unknown>): Record<string, unknown> {
  const { videos: _videos, ...rest } = obj;
  return rest;
}

function mapTrailers(videos: TmdbVideo[]): Trailer[] {
  return videos
    .filter((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"))
    .sort((a, b) => Number(b.official) - Number(a.official))
    .map((v) => ({
      id: v.id,
      name: v.name,
      site: v.site,
      type: v.type,
      key: v.key,
      url: `https://www.youtube.com/watch?v=${v.key}`,
      official: v.official,
      publishedAt: v.published_at,
    }));
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function jitter(attempt: number): number {
  const base = 100 * 2 ** (attempt - 1);
  return base + Math.random() * base;
}
