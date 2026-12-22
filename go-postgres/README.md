# Go and Postgres

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

A JSON notes API on Go's `net/http` and pgx, built from a multi-stage Dockerfile into a small Alpine image that runs as a non-root user. The SQL migrations are embedded in the binary and applied by `server migrate` before each deploy.

**What Jetway creates**

- Postgres database `db`, given to the service as `DATABASE_URL`
- Web service `web`, built from `Dockerfile`: listens on `$PORT`, health check `/health`, pre-deploy command `/app/server migrate`

**Endpoints**

- `GET /notes`, `POST /notes` (`{"body": "..."}`), `GET /notes/{id}`
- `GET /health`: 200 when Postgres answers

Each `migrations/*.sql` file runs once, in name order, recorded in `schema_migrations`. Add a new numbered file to change the schema. The runtime image is Alpine rather than distroless because Jetway runs the pre-deploy command with `/bin/sh`.

## Run locally

With Docker, the way Jetway runs it (Postgres, then the migration, then the app):

```sh
docker compose up --build
curl localhost:8080/health
```

For development:

```sh
docker compose up -d db
export DATABASE_URL=postgres://app:app@localhost:5432/app
go run . migrate
go run .
```
