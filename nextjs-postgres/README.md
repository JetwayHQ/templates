# Next.js and Postgres

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

A Next.js (App Router) notes app on Postgres. The page lists notes and adds new ones with a server action; SQL migrations in `migrations/` run before each deploy.

**What Jetway creates**

- Postgres database `db`, given to the service as `DATABASE_URL`
- Web service `web`, built with Railpack: `npm start` on `$PORT`, health check `/api/health`, pre-deploy command `npm run migrate`

**Layout**

- `app/page.tsx`: the notes page (reads and writes Postgres)
- `app/api/health/route.ts`: the health check (200 when Postgres answers)
- `lib/db.ts`: the `pg` connection pool
- `migrations/*.sql` and `scripts/migrate.mjs`: each file runs once, in name order, recorded in `schema_migrations`. Add a new numbered file to change the schema.

## Run locally

With Docker, the way Jetway runs it (Postgres, then the migration, then the app):

```sh
railpack build . --name templates-nextjs-postgres
docker compose up
open http://localhost:3000
```

For development with hot reload, start only Postgres and run Next.js on your machine:

```sh
docker compose up -d db
export DATABASE_URL=postgres://app:app@localhost:5432/app
npm install
npm run migrate
npm run dev
```
