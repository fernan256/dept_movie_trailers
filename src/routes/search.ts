import type { FastifyInstance } from "fastify";
import { searchQuery, jsonSchema } from "../schemas/index.js";
import { resolveLanguage } from "../lib/locale.js";
import type { TmdbService } from "../services/tmdb.js";
import type { AppConfig } from "../config.js";

export default async function searchRoutes(
  app: FastifyInstance,
  opts: { tmdb: TmdbService; config: AppConfig },
): Promise<void> {
  app.get(
    "/v1/search",
    { schema: { querystring: jsonSchema.searchQuery } },
    async (req, reply) => {
      const parsed = searchQuery.parse(req.query);
      const language = resolveLanguage(
        parsed.language,
        req.headers["accept-language"],
        opts.config.DEFAULT_LANGUAGE,
      );

      const result = await opts.tmdb.search({
        query: parsed.query,
        page: parsed.page,
        type: parsed.type,
        language,
      });

      reply.header(
        "Cache-Control",
        `public, max-age=${opts.config.CACHE_TTL_SEARCH}, s-maxage=${opts.config.CACHE_TTL_SEARCH}, stale-while-revalidate=300`,
      );
      reply.header("Vary", "Accept-Language");

      return {
        page: result.page,
        totalPages: result.total_pages,
        totalResults: result.total_results,
        language,
        results: result.results.map((r) => ({
          id: r.id,
          mediaType: r.media_type ?? parsed.type,
          title: r.title ?? r.name ?? "",
          originalTitle: r.original_title ?? r.original_name,
          overview: r.overview,
          releaseDate: r.release_date ?? r.first_air_date,
          posterPath: r.poster_path,
          backdropPath: r.backdrop_path,
          voteAverage: r.vote_average,
          popularity: r.popularity,
        })),
      };
    },
  );
}
