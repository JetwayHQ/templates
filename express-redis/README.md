# Express and Redis

[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=express-redis)

An Express API backed by Redis: a page-view counter shared by every instance, and an endpoint rate-limited to 10 requests a minute per client IP.

**What Jetway creates**

- Redis database `cache`, attached to the service as `REDIS_URL`
- Web service `web`, built with Railpack: `npm start` on `$PORT`, health check `/health`

**Endpoints**

- `GET /`: increments and returns the hit counter
- `GET /api/limited`: answers 429 after 10 requests a minute from the same IP
- `GET /health`: 200 when Redis answers

## Run locally

With Docker, the way Jetway runs it:

```sh
railpack build . --name templates-express-redis
docker compose up
curl localhost:3000
```

For development:

```sh
docker compose up -d cache
export REDIS_URL=redis://localhost:6379
npm install
npm run dev
```
