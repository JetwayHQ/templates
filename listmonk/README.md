# listmonk

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

Newsletters and mailing lists with subscriber management and templates, kept in Postgres.

Website: https://listmonk.app

**What Jetway creates**

- Postgres database `db`
- Web service `listmonk` running `listmonk/listmonk:v6.2.0` on the `shared-0.5x-256mb` size, port 9000, health check `/health`

**After it is created**

Sign in as admin with the password in the service's variables, LISTMONK_ADMIN_PASSWORD. Then, under Settings, set the Root URL to this service's address and add your SMTP server: listmonk sends nothing without one.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py listmonk --keep
open http://localhost:8800
```
