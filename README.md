# dept_movie_trailers

Fastify + TypeScript backend that searches movies/series and returns trailers, powered by [TMDB](https://www.themoviedb.org/documentation/api). YouTube trailer metadata is sourced through TMDB's `append_to_response=videos`, so no separate YouTube API key is needed.

## Features

- `GET /v1/search?query=&page=&type=&language=` — paginated search (movie / tv / multi)
- `GET /v1/movies/:id` and `GET /v1/tv/:id` — details + curated trailer list
- Multi-locale (`?language=` or `Accept-Language`), cached per locale
- Redis cache with stale-on-error + CDN-friendly `Cache-Control` headers
- Zod validation, Helmet, CORS allowlist, rate limit, Pino structured logs
- OpenAPI UI at `/docs`
- Dockerfile (multi-stage, non-root), ECS-ready healthcheck

## Quick start

**With Docker Compose (recommended):**

```bash
cp .env.example .env          # add TMDB_API_KEY
docker compose up --build
# UI:  http://localhost:8080
# API: proxied through the UI container
docker compose down           # stop
```

**With npm commands:**

```bash
cp .env.example .env          # add your TMDB_API_KEY (v4 bearer token)
npm install
npm run dev                   # http://localhost:3000/docs
npm test
```

### Frontend (demo UI)

A minimal vanilla-JS client lives in [`frontend/`](frontend/) (see [frontend/README.md](frontend/README.md) for details). It is shipped as a **separate container** (nginx) so API and UI can scale and deploy independently.

**Local dev (no Docker):** run the API with `npm run dev` and serve the UI from another terminal:

```bash
# terminal 1 — API on :3000
npm run dev

# terminal 2 — UI on :8080 (any static server works)
npx http-server frontend/public -p 8080 --proxy http://localhost:3000
# then open http://localhost:8080
```

- UI:      http://localhost:8080
- API:     reached through the UI's nginx reverse proxy at `/v1/*` (not exposed directly)
- Swagger: http://localhost:8080/docs is not proxied; expose the API port if you need it

The nginx config in [`frontend/nginx.conf`](frontend/nginx.conf) proxies `/v1/` and `/health` to the `api` service on the compose network, so the browser always talks same-origin (no CORS needed).

### Try the API directly

```bash
curl "localhost:8080/v1/search?query=inception&language=en-US"
curl "localhost:8080/v1/search?query=inception" -H "Accept-Language: es-ES"
curl "localhost:8080/v1/movies/27205"
```

### Running just the API container

```bash
docker build -t movie-api .
docker run -p 3000:3000 --env-file .env movie-api
# now curl localhost:3000/v1/search?query=inception
# Note: without REDIS_URL the app skips caching and hits TMDB directly.
```

## Architecture

```
Client ─► Fastify ─► TmdbService ─► TMDB REST
            │             │
            │             └── Redis cache (per-locale keys, stale-on-error)
            │
            └── Helmet · CORS · rate-limit · Zod · Pino · Swagger
```

Why TMDB only: `/search/multi` covers movies & series; `/movie/{id}?append_to_response=videos` returns YouTube trailer keys directly, eliminating a second upstream and its auth/quota concerns.

## Performance notes

- **undici** HTTP client with 2s timeouts and jittered retry on 5xx/429.
- **Redis cache** keyed by `route:params:locale`. TTL 60s for search, 10min for details. On upstream error, stale values are served (`stale-while-revalidate` semantics). Gracefully degrades to direct TMDB calls if Redis is unavailable.
- **CDN headers**: `Cache-Control: public, max-age=…, s-maxage=…, stale-while-revalidate=…` plus `Vary: Accept-Language` so CloudFront/Cloudflare can cache correctly per locale.
- **Schema-first routes** — Fastify compiles JSON Schema at boot for sub-ms validation.

## Production deployment guide

The app is stateless and Docker-ready. Below is the recommended path to production.

### 1. CI/CD pipeline (GitHub Actions)

- **Every PR:** `npm ci` → `npm run lint` → `npm test` → `docker build` (both images).
- **Merge to main:** authenticate to AWS via OIDC → push images to ECR with `v{date}-{sha}` tag → `aws ecs update-service --force-new-deployment` → wait for stability.

### 2. Infrastructure (Terraform / ECS Fargate)

Provision per region with a reusable Terraform module containing: VPC (public + private subnets, NAT), ALB with path-based routing (`/v1/*` → api, `/*` → ui), ECS Fargate services for api + ui, autoscaling (target-track on CPU), CloudWatch log groups. TMDB token goes in Secrets Manager and is injected via the ECS task definition — never baked into the image.

### 3. Shared cache (Redis)

`src/plugins/cache.ts` already uses `ioredis`. Point `REDIS_URL` at an ElastiCache cluster per region. The app degrades gracefully to direct TMDB calls if Redis is unreachable.

### 4. CDN

Put CloudFront or Cloudflare in front of the ALB. The API already emits `Cache-Control: s-maxage` + `Vary: Accept-Language`, so the edge caches per locale with zero code changes.

### 5. Multi-region

Deploy the same Terraform stack to `us-east-1`, `eu-west-1`, `ap-southeast-1`. Add Route53 latency-based records pointing to each ALB. CloudFront origin group across regions for automatic failover.

### Kubernetes alternative

Same images, same env vars. Use `Deployment` + `HPA`, `Ingress` (nginx / ALB controller), cert-manager for TLS, `external-secrets` for TMDB token, `ExternalDNS` for Route53.

## Multi-locale (bonus, implemented)

Language resolution order: `?language=` → first tag of `Accept-Language` → `DEFAULT_LANGUAGE`. BCP-47 tags are validated and normalized (`en-US`, `es-ES`, …), then passed to TMDB as `language`. Cache keys include the locale, and responses set `Vary: Accept-Language` so CDNs cache per locale.

## OWASP Top 10 (2021) mitigations

| # | Risk | Mitigation in this project |
|---|---|---|
| A01 | Broken Access Control | Public read-only API; no user state. Admin endpoints would require JWT + RBAC. |
| A02 | Cryptographic Failures | TLS terminated at ALB/CloudFront; TMDB bearer token never logged (Pino `redact`). Secrets via Secrets Manager in prod. |
| A03 | Injection | All inputs validated with Zod (`src/schemas`). TMDB calls are parameterized via `URLSearchParams` — no string concatenation. |
| A04 | Insecure Design | Schema-first routes, rate limit, explicit cache layer, single upstream, stateless by design. |
| A05 | Security Misconfiguration | `@fastify/helmet` default headers, strict CORS allowlist, non-root Docker user, no stack traces in responses. |
| A06 | Vulnerable & Outdated Components | Lockfile committed; `npm audit` in CI; Dependabot-ready. Node 20 LTS, pinned minor versions. |
| A07 | Identification & Auth Failures | No auth surface today. When added: short-lived JWTs, refresh rotation, rate-limit login endpoints. |
| A08 | Software & Data Integrity | Lockfile + reproducible Docker build; images signed (cosign) + pulled by digest in ECS task def. |
| A09 | Security Logging & Monitoring | Pino JSON logs with request IDs; ship to CloudWatch/ELK; alarms on 5xx rate and upstream error rate. |
| A10 | SSRF | TMDB base URL hardcoded in config; user input never controls the outbound host/path — only query string parameters of a fixed endpoint set. |

## Project layout

```
src/
  server.ts           Fastify bootstrap
  config.ts           Zod-validated env
  lib/locale.ts       BCP-47 resolution
  plugins/
    cache.ts          Redis + stale-on-error
    errorHandler.ts   Normalized error shape
  services/tmdb.ts    undici client, retries, cache wrappers
  schemas/            Zod → JSON Schema for Fastify
  routes/             health, search, movies, tv
test/                 vitest (+ undici MockAgent)
```

## Out of scope

Persistent database, user auth, Terraform/K8s manifests (all documented above as the production path).
