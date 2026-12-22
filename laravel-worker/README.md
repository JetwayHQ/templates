# Laravel with a queue worker

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

A Laravel app in two services built from the same code: `web` serves the pages and queues jobs, `worker` runs `php artisan queue:work` and processes them. Jobs go through Redis; tasks are stored in Postgres; the cache and sessions live in Redis.

**What Jetway creates**

- Postgres database `db` (`DATABASE_URL`) and Redis database `cache` (`REDIS_URL`), given to both services
- Web service `web`, built with Railpack (FrankenPHP): listens on `$PORT`, health check `/up`, pre-deploy command `php artisan migrate --force`
- Worker service `worker`, same build, started with `php artisan queue:work`
- A generated `APP_KEY` for each service, and production settings (`APP_ENV`, `DB_CONNECTION=pgsql`, `QUEUE_CONNECTION=redis`, ...)

`RAILPACK_SKIP_MIGRATIONS=true` stops Railpack's start script from migrating on every boot: the pre-deploy command does it once per deploy.

**Where things are**

- `routes/web.php`: the task list (`GET /`), `POST /tasks` (creates a task and dispatches the job), `GET /tasks/{id}`
- `app/Jobs/ProcessTask.php`: the job the worker runs
- `config/database.php`: the `pgsql` connection reads `DB_URL` or `DATABASE_URL`; Redis reads `REDIS_URL`

PHP 8.4 (from `composer.json`) with the `pdo_pgsql` and `redis` extensions, which Railpack installs because `composer.json` requires them.

## Run locally

With Docker, the way Jetway runs it (databases, then the migration, then web and worker):

```sh
railpack build . --name templates-laravel-worker
docker compose up
open http://localhost:8080
```

Queue a task on the page; it turns from queued to processed when the worker has run it.

For development with PHP installed (8.4+, with pdo_pgsql and redis):

```sh
docker compose up -d db cache
composer install
cp .env.example .env && php artisan key:generate
php artisan migrate
php artisan serve          # in one terminal
php artisan queue:work     # in another
```
