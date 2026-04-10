# Frontend

Minimal vanilla-JS client for the Movie Trailers API. Shipped as its own nginx container so the UI scales/deploys independently from the API.

## Layout

```
frontend/
  Dockerfile      # nginx:alpine image
  nginx.conf      # static + reverse proxy /v1 → api:3000
  public/
    index.html    # the whole app (no build step)
```

## Run

From the repo root:

```bash
docker compose up --build ui api
# http://localhost:8080
```

Or build just the UI image:

```bash
docker build -t movie-ui ./frontend
docker run -p 8080:80 movie-ui
# NB: /v1/* will 502 unless an `api` host is reachable on the network
```

## Local development without Docker

```bash
# terminal 1 — API
npm run dev                 # http://localhost:3000

# terminal 2 — static server for public/
npx http-server frontend/public -p 8080 --proxy http://localhost:3000
```

Then open http://localhost:8080.

## How it talks to the API

[`nginx.conf`](nginx.conf) reverse-proxies `/v1/` and `/health` to the `api` service on the compose network. The browser therefore always makes **same-origin** requests, so no CORS config is needed in the normal flow.

To point the UI at a remote API (e.g. staging), edit `proxy_pass` in `nginx.conf` or bake it into an env var at build time.
