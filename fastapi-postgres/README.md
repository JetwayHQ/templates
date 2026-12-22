# FastAPI and Postgres

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

An async FastAPI notes API on Postgres with psycopg 3 and a connection pool. SQL migrations in `migrations/` run before each deploy.

**What Jetway creates**

- Postgres database `db`, given to the service as `DATABASE_URL`
- Web service `web`, built with Railpack: uvicorn on `$PORT`, health check `/health`, pre-deploy command `python -m app.migrate`

**Endpoints**

- `GET /notes`, `POST /notes` (`{"body": "..."}`), `GET /notes/{id}`
- `GET /health`: 200 when Postgres answers
- `GET /docs`: the interactive API docs

`app/migrate.py` applies each `migrations/*.sql` file once, in name order, and records it in `schema_migrations`. Add a new numbered file to change the schema.

Dependencies are pinned in `requirements.txt`; the Python version is in `.python-version`.

## Run locally

With Docker, the way Jetway runs it (Postgres, then the migration, then the app):

```sh
railpack build . --name templates-fastapi-postgres
docker compose up
open http://localhost:8000/docs
```

For development:

```sh
docker compose up -d db
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgres://app:app@localhost:5432/app
python -m app.migrate
uvicorn app.main:app --reload
```
