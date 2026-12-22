# Miniflux

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

A fast, minimalist feed reader, with your feeds and entries kept in Postgres.

Website: https://miniflux.app

**What Jetway creates**

- Postgres database `db`
- Web service `miniflux` running `miniflux/miniflux:2.3.6` on the `shared-0.5x-256mb` size, port 8080, health check `/healthcheck`

**After it is created**

Sign in as admin with the password in the service's variables, ADMIN_PASSWORD, and change it under Settings.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py miniflux --keep
open http://localhost:8800
```
