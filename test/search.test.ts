import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher, type Dispatcher } from "undici";
import { buildServer } from "../src/server.js";
import * as cache from "../src/plugins/cache.js";

const config = {
  TMDB_API_KEY: "test-token",
  TMDB_BASE_URL: "https://api.themoviedb.org/3",
  PORT: 0,
  HOST: "127.0.0.1",
  LOG_LEVEL: "error" as const,
  CORS_ORIGINS: "*",
  RATE_LIMIT_MAX: 1000,
  RATE_LIMIT_WINDOW: "1 minute",
  CACHE_TTL_SEARCH: 60,
  CACHE_TTL_DETAILS: 600,
  DEFAULT_LANGUAGE: "en-US",
};

let app: Awaited<ReturnType<typeof buildServer>>;
let mockAgent: MockAgent;
let previous: Dispatcher;

beforeAll(async () => {
  previous = getGlobalDispatcher();
  mockAgent = new MockAgent();
  mockAgent.disableNetConnect();
  setGlobalDispatcher(mockAgent);
  app = await buildServer({ config });
});

afterAll(async () => {
  await app.close();
  await mockAgent.close();
  setGlobalDispatcher(previous);
});

beforeEach(() => cache.clear());

function tmdbMock() {
  return mockAgent.get("https://api.themoviedb.org");
}

describe("GET /v1/search", () => {
  it("returns paginated results", async () => {
    tmdbMock()
      .intercept({ path: (p) => p.startsWith("/3/search/multi") && p.includes("query=inception") })
      .reply(200, {
        page: 1,
        total_pages: 1,
        total_results: 1,
        results: [
          {
            id: 27205,
            media_type: "movie",
            title: "Inception",
            overview: "A thief...",
            release_date: "2010-07-16",
            poster_path: "/p.jpg",
            vote_average: 8.4,
            popularity: 100,
          },
        ],
      });

    const res = await app.inject({ method: "GET", url: "/v1/search?query=inception" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.totalResults).toBe(1);
    expect(body.language).toBe("en-US");
    expect(body.results[0].title).toBe("Inception");
    expect(res.headers["cache-control"]).toContain("max-age=60");
  });

  it("validates missing query", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/search" });
    expect(res.statusCode).toBe(400);
  });

  it("honors Accept-Language for locale", async () => {
    tmdbMock()
      .intercept({ path: (p) => p.includes("language=es-ES") && p.includes("query=matrix") })
      .reply(200, { page: 1, total_pages: 1, total_results: 0, results: [] });

    const res = await app.inject({
      method: "GET",
      url: "/v1/search?query=matrix",
      headers: { "accept-language": "es-ES,es;q=0.9" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().language).toBe("es-ES");
  });
});

describe("GET /v1/movies/:id", () => {
  it("returns details and filtered YouTube trailers", async () => {
    tmdbMock()
      .intercept({ path: (p) => p.startsWith("/3/movie/27205") })
      .reply(200, {
        id: 27205,
        title: "Inception",
        videos: {
          results: [
            { id: "v1", key: "YoHD9XEInc0", name: "Trailer", site: "YouTube", type: "Trailer", official: true },
            { id: "v2", key: "xxx", name: "Clip", site: "YouTube", type: "Clip", official: false },
            { id: "v3", key: "vimeo", name: "T", site: "Vimeo", type: "Trailer", official: true },
          ],
        },
      });

    const res = await app.inject({ method: "GET", url: "/v1/movies/27205" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.trailers).toHaveLength(1);
    expect(body.trailers[0].url).toBe("https://www.youtube.com/watch?v=YoHD9XEInc0");
    expect((body.details as { title: string }).title).toBe("Inception");
    expect((body.details as Record<string, unknown>).videos).toBeUndefined();
  });

  it("rejects bad id", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/movies/abc" });
    expect(res.statusCode).toBe(400);
  });
});
