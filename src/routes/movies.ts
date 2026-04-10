import type { FastifyInstance } from "fastify";
import { idParam, detailsQuery, jsonSchema } from "../schemas/index.js";
import { resolveLanguage } from "../lib/locale.js";
import type { TmdbService } from "../services/tmdb.js";
import type { AppConfig } from "../config.js";

export default async function movieRoutes(
  app: FastifyInstance,
  opts: { tmdb: TmdbService; config: AppConfig },
): Promise<void> {
  app.get(
    "/v1/movies/:id",
    { schema: { params: jsonSchema.idParam, querystring: jsonSchema.detailsQuery } },
    async (req, reply) => {
      const { id } = idParam.parse(req.params);
      const { language: ql } = detailsQuery.parse(req.query);
      const language = resolveLanguage(ql, req.headers["accept-language"], opts.config.DEFAULT_LANGUAGE);

      const { details, trailers } = await opts.tmdb.movieDetails(id, language);

      reply.header(
        "Cache-Control",
        `public, max-age=${opts.config.CACHE_TTL_DETAILS}, s-maxage=${opts.config.CACHE_TTL_DETAILS}, stale-while-revalidate=600`,
      );
      reply.header("Vary", "Accept-Language");
      return { language, details, trailers };
    },
  );
}
