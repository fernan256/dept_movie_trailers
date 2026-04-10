import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { TmdbError } from "../services/tmdb.js";

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      req.log.warn({ issues: err.issues, url: req.url }, "validation failed");
      reply.status(400).send({
        error: "bad_request",
        message: "Invalid request parameters",
        issues: err.issues,
      });
      return;
    }
    if (err instanceof TmdbError) {
      const status = err.status === 404 ? 404 : 502;
      // 404 is a normal "not found" — log at info. Everything else is a real
      // upstream failure worth alerting on.
      const logFn = status === 404 ? req.log.info.bind(req.log) : req.log.error.bind(req.log);
      logFn(
        { upstreamStatus: err.status, url: req.url, msg: err.message },
        status === 404 ? "tmdb not found" : "tmdb upstream error",
      );
      reply.status(status).send({
        error: status === 404 ? "not_found" : "upstream_error",
        message: err.message,
      });
      return;
    }
    // Fastify/AJV validation errors
    if ((err as { validation?: unknown }).validation) {
      req.log.warn(
        { validation: (err as { validation?: unknown }).validation, url: req.url },
        "schema validation failed",
      );
      reply.status(400).send({ error: "bad_request", message: err.message });
      return;
    }
    req.log.error({ err, url: req.url }, "unhandled error");
    reply.status(500).send({ error: "internal_error", message: "Internal Server Error" });
  });
}
