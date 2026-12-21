# Jetway templates

Starter apps you can deploy on Jetway in one click. Each directory is one template: a small, production-shaped app with its databases, described by a `jetway.json` manifest.

| Template | What it is | Databases | Builder |
| --- | --- | --- | --- |
| [nextjs-postgres](nextjs-postgres) | Next.js (App Router) notes app, SQL migrations before each deploy | Postgres | Railpack |
| [django-postgres](django-postgres) | Django + gunicorn + WhiteNoise notes app with the admin | Postgres | Railpack |
| [laravel-worker](laravel-worker) | Laravel web service and queue worker | Postgres, Redis | Railpack |
| [express-redis](express-redis) | Express API with a Redis hit counter and rate limit | Redis | Railpack |
| [fastapi-postgres](fastapi-postgres) | Async FastAPI notes API with psycopg 3 | Postgres | Railpack |
| [go-postgres](go-postgres) | Go `net/http` + pgx notes API, embedded migrations | Postgres | Dockerfile |
| [paystack-webhooks](paystack-webhooks) | Paystack payments API: initialize, verify, signed idempotent webhooks (TypeScript) | Postgres | Dockerfile |
| [flutterwave-webhooks](flutterwave-webhooks) | Flutterwave payments API: verif-hash check, transaction verification, idempotent webhooks (TypeScript) | Postgres | Dockerfile |
| [fintech-api-starter](fintech-api-starter) | Double-entry ledger, idempotency keys, webhook worker, Termii SMS OTP (TypeScript) | Postgres, Redis | Dockerfile |

Deploy one from its README's button, from the dashboard ("Start from a template"), or with the CLI:

```sh
jetway templates                                  # list them
jetway create my-app --template nextjs-postgres   # create a project from one
```

Jetway builds a template's services from this repository (`main` branch) with the template's directory as the root directory. Template services do not deploy on push: the repository is ours, not yours. To make one your own, copy its directory into your repository and deploy that.

Every template also runs locally with `docker compose up`, the same way Jetway runs it: databases first, then the pre-deploy command in a one-off container, then the services, with the same environment variables. See each README.

## The manifest: `jetway.json`

Each template directory has a `jetway.json` at its top.

- `id`: the template's identifier, equal to its directory name; lowercase letters, digits and hyphens.
- `name`: the name shown in the catalogue.
- `description`: one plain sentence.
- `language`: one of `Node.js`, `Python`, `Go`, `PHP`, `Ruby`.
- `databases`: the databases the template creates. Each has a `name` (a DNS label) and an `engine`: `postgres`, `mysql` or `redis`.
- `services`: the services the template creates. Each service has:
  - `name`: a DNS label (lowercase letters, digits, hyphens), at most 30 characters.
  - `kind`: `web`, `worker` or `cron`.
  - `builder`: `railpack` (Jetway detects the language and builds the image) or `dockerfile`.
  - `dockerfile_path`: only with the `dockerfile` builder; the Dockerfile's path relative to the template directory.
  - `port`: web services only; the port the app listens on. Jetway sets `PORT` to it, and the app must listen on `$PORT` on `0.0.0.0`.
  - `start_command` (optional): overrides the image's start command.
  - `pre_deploy_command` (optional): runs once per deploy, before the new release takes traffic, in its own container with the service's environment. It runs with `/bin/sh`, must exit 0, and has 10 minutes. Migrations go here.
  - `health_path`: web services only; a path that answers 200 once the app is up.
  - `health_command` (optional): workers only; a command that exits 0 while the worker is healthy.
  - `schedule`: cron services only; a cron expression in UTC.
  - `database` (optional): the name of a Postgres database of this template, given to the service as `DATABASE_URL` (`postgres://...`).
  - `attach` (optional): more databases for the service. A Redis database is given as `REDIS_URL` (`redis://...`), a MySQL database as `MYSQL_URL` (`mysql://user:pass@host:3306/app`).
  - `variables` (optional): plain environment variables, name to string value.
  - `secrets` (optional): environment variables whose values Jetway generates once, when the project is created. Each is `{ "generate": "hex" | "base64", "bytes": N, "prefix": "..." }`: `hex` gives `bytes × 2` hex characters, `base64` gives the standard base64 encoding of `bytes` random bytes, and the optional `prefix` is put in front (Laravel's `APP_KEY` is `{ "generate": "base64", "bytes": 32, "prefix": "base64:" }`). Services of one template that name the same secret share one value, so it must be described the same way in each (laravel-worker's web and worker share `APP_KEY`).

Variables, secrets and database URLs exist only at runtime: builds do not see them, so an app must not need its database to build.

A complete example:

```json
{
  "id": "nextjs-postgres",
  "name": "Next.js and Postgres",
  "description": "A Next.js App Router notes app on Postgres, with SQL migrations run before each deploy.",
  "language": "Node.js",
  "databases": [{ "name": "db", "engine": "postgres" }],
  "services": [
    {
      "name": "web",
      "kind": "web",
      "builder": "railpack",
      "port": 3000,
      "start_command": "npm start",
      "pre_deploy_command": "npm run migrate",
      "health_path": "/api/health",
      "database": "db",
      "variables": { "NODE_ENV": "production" }
    }
  ]
}
```

## Checking the manifests

```sh
scripts/check.sh
```

validates every `jetway.json` against the rules above (and that each template has its README with a deploy button, a `.gitignore` and a `docker-compose.yml`). It needs only `python3`.

## Adding a template

1. Make a directory named after the template's id, with the app, `jetway.json`, `README.md` (with the deploy button `[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=<id>)`), `.gitignore` and `docker-compose.yml`.
2. Pin dependencies with a lockfile.
3. Build it with its builder (`railpack build <dir>` or `docker build <dir>`), run it with `docker compose up`, and check the health path.
4. Run `scripts/check.sh`.
