# Jetway templates

Apps you can deploy on Jetway in one click. Each directory is one template, described by a `jetway.json` manifest.

## Apps

| App | What it is | Category | Plan | Image |
| --- | --- | --- | --- | --- |
| [odoo](odoo) | Invoicing, accounting, inventory, sales, CRM, point of sale (Community edition) | Business | Hobby | `odoo` |
| [umami](umami) | Website analytics without cookies | Analytics | Starter | `ghcr.io/umami-software/umami` |
| [metabase](metabase) | Charts and dashboards on your databases | Analytics | Pro (2 GB) | `metabase/metabase` |
| [uptime-kuma](uptime-kuma) | Uptime monitoring and status pages | Monitoring | Starter | `louislam/uptime-kuma` |

An app is listed only when it is usable for real, not just running:

- **Its data survives.** It is kept in a Jetway database, which is backed up. Nothing an app needs is kept on the service's own files, which are lost on a restart. Apps that need a disk wait until service disks are backed up.
- **No one else can claim it.** Its admin account is made when it is created (Odoo), or its address sits behind a setup lock, HTTP basic auth with a password shown once, until its owner has finished the app's own setup (Uptime Kuma, Metabase, Umami).
- **It keeps working when no one is looking.** An app whose work is not answering requests, such as a monitor, never sleeps (`always_on`).
- **It says what it needs.** The catalogue shows the smallest plan whose sizes fit it, before anyone clicks.

Run one locally, the way Jetway runs it, with `scripts/run-app.py <app> --keep`, and answer its questions with `NAME=value`. It starts its databases (Postgres with TLS, MySQL 8.4), runs the pre-deploy command, and checks that the app answers and keeps its tables in the database.

To deploy your own code instead, create a project from your GitHub repository: Jetway detects Next.js, Django, Laravel, FastAPI, Go and more, and builds it.

## Retired templates

Earlier apps (n8n, Grafana, Hasura, Unleash, pgAdmin, Miniflux, listmonk) and the code starters (Next.js, Django, Laravel, Express, FastAPI, Go, Paystack, Flutterwave and the fintech API) are retired: `"retired": true` in their manifest. They are no longer offered, and stay in this repository so that services already made from them keep building from their directory.

## The manifest: `jetway.json`

Each template directory has a `jetway.json` at its top.

- `id`: the template's identifier, equal to its directory name; lowercase letters, digits and hyphens.
- `kind` (optional): `starter` (the default) or `app`.
- `retired` (optional): `true` takes the template out of the catalogue, while its directory stays for the services already made from it.
- `name`: the name shown in the catalogue.
- `description`: one plain sentence.
- `language`: starters only; one of `Node.js`, `Python`, `Go`, `PHP`, `Ruby`.
- `category`: apps only; one of `Analytics`, `Automation`, `Monitoring`, `Developer tools`, `Databases`, `Productivity`, `Marketing`, `Business`.
- `website`: apps only; the app's own site, an https URL.
- `notes`: apps only; what to do once it is created (how to sign in, what to set), at most 2000 characters. Shown after the project is created.
- `logo.svg` (a file next to `jetway.json`, apps only): the app's logo, at most 48 KiB, no scripts. The catalogue shows it as an image.
- `inputs` (optional): questions asked when the project is created. Each answer becomes the variable `name` of the template's services (of those in `services`, when given). Each has `name` (a variable name), `label`, and optionally `help`, `type` (`text`, `email` or `url`), `required`, `default` (not with `required` or `secret`), `secret` (kept as a secret, not a plain variable) and `services`. Answers are one line of at most 500 characters.
- `databases`: the databases the template creates. Each has a `name` (a DNS label) and an `engine`: `postgres`, `mysql` or `redis`.
- `services`: the services the template creates. Each service has:
  - `name`: a DNS label (lowercase letters, digits, hyphens), at most 30 characters.
  - `kind`: `web`, `worker` or `cron`.
  - `builder`: starters only; `railpack` (Jetway detects the language and builds the image) or `dockerfile`.
  - `image`: apps only; the image the service runs, with its version: `name:version` or `name@sha256:digest`, never a moving tag such as `latest`. Nothing is built.
  - `size` (optional): the instance size the service starts at, such as `shared-1x-1gb`; default the smallest.
  - `dockerfile_path`: only with the `dockerfile` builder; the Dockerfile's path relative to the template directory.
  - `port`: web services only; the port the app listens on. Jetway sets `PORT` to it, and the app must listen on `$PORT` on `0.0.0.0`.
  - `start_command` (optional): overrides the image's start command.
  - `pre_deploy_command` (optional): runs once per deploy, before the new release takes traffic, in its own container with the service's environment. It runs with `/bin/sh`, must exit 0, and has 10 minutes. Migrations go here.
  - `health_path`: web services only; a path that answers 200 once the app is up.
  - `health_command` (optional): workers only; a command that exits 0 while the worker is healthy.
  - `schedule`: cron services only; a cron expression in UTC.
  - `database` (optional): the name of a Postgres database of this template, given to the service as `DATABASE_URL` (`postgres://...`).
  - `attach` (optional): more databases for the service. A Redis database is given as `REDIS_URL` (`redis://...`), a MySQL database as `MYSQL_URL` (`mysql://user:pass@host:3306/app`).
  - `always_on` (optional, web services): `true` keeps it from sleeping when idle, for an app whose work is not answering requests (a monitor). A team without a card otherwise has its web services sleep.
  - `setup_lock` (optional, web services): `true` starts it behind a setup lock: its addresses ask for a user and a password, shown once when the project is created, until the owner removes the lock. For an app whose first visitor becomes its admin.
  - `variables` (optional): plain environment variables, name to string value.
  - `secrets` (optional): environment variables whose values Jetway generates once, when the project is created. Each is `{ "generate": "hex" | "base64", "bytes": N, "prefix": "..." }`: `hex` gives `bytes × 2` hex characters, `base64` gives the standard base64 encoding of `bytes` random bytes, and the optional `prefix` is put in front (Laravel's `APP_KEY` is `{ "generate": "base64", "bytes": 32, "prefix": "base64:" }`). Services of one template that name the same secret share one value, so it must be described the same way in each (laravel-worker's web and worker share `APP_KEY`).

A secret may also have:

- `"visible": true`: stored as a plain variable, so the customer can read it in the service's variables. For an app's first admin password, which they change once they are in.
- `"show_once": true`: stored as a secret, and its value shown once, when the project is created. For a key the customer needs and that must not sit in plain variables (Hasura's admin secret).
- `"generate": "bcrypt", "of": "NAME"`: the bcrypt hash of the service's secret `NAME` (a hex or base64 one), for an app that takes its admin's password as a hash (n8n). No `bytes` or `prefix`.

Besides `DATABASE_URL`, a service linked to a Postgres gets its parts: `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE`. An attached MySQL gives `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD` and `MYSQL_DATABASE`, and a web service gets its own public address as `JETWAY_PUBLIC_URL` (`https://...`). A variable can be made from them with `$(NAME)`, as in `"GF_DATABASE_HOST": "$(PGHOST):$(PGPORT)"` or `"GF_SERVER_ROOT_URL": "$(JETWAY_PUBLIC_URL)"`: Jetway sets them before the template's own variables. `DATABASE_URL`, `REDIS_URL` and `MYSQL_URL` are set after them, so `$(DATABASE_URL)` is not replaced; build the URL from the parts instead.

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
