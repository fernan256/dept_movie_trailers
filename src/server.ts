import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { loadConfig } from "./config.js";
import { TmdbService } from "./services/tmdb.js";
import { registerErrorHandler } from "./plugins/errorHandler.js";
import healthRoutes from "./routes/health.js";
import searchRoutes from "./routes/search.js";
import movieRoutes from "./routes/movies.js";
import tvRoutes from "./routes/tv.js";

export async function buildServer(overrides?: { config?: ReturnType<typeof loadConfig> }) {
  const config = overrides?.config ?? loadConfig();

  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      redact: {
        paths: ["req.headers.authorization", "req.headers.cookie"],
        remove: true,
      },
    },
    disableRequestLogging: false,
    trustProxy: true,
  });

  await app.register(helmet, { global: true });
  await app.register(cors, {
    origin: config.CORS_ORIGINS === "*" ? true : config.CORS_ORIGINS.split(",").map((s) => s.trim()),
  });
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW,
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: "Movie Trailers Search API",
        description: "Search movies/series and get trailers via TMDB.",
        version: "0.1.0",
      },
    },
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  registerErrorHandler(app);

  if (config.REDIS_URL) {
    const { init } = await import("./plugins/cache.js");
    await init(config.REDIS_URL);
    app.log.info("Redis cache enabled");
  } else {
    app.log.warn("REDIS_URL not set — cache disabled, all requests hit TMDB directly");
  }

  const tmdb = new TmdbService(config);

  await app.register(healthRoutes);
  await app.register(searchRoutes, { tmdb, config });
  await app.register(movieRoutes, { tmdb, config });
  await app.register(tvRoutes, { tmdb, config });

  return app;
}

// Only start listening when invoked directly.
const isDirectRun = import.meta.url === `file://${process.argv[1]}`;
if (isDirectRun) {
  const config = loadConfig();
  buildServer({ config })
    .then((app) => app.listen({ port: config.PORT, host: config.HOST }))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
