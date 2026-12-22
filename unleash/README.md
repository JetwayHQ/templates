# Unleash

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

Feature flags and gradual rollouts for your apps, with its flags and users kept in Postgres.

Website: https://www.getunleash.io

**What Jetway creates**

- Postgres database `db`
- Web service `unleash` running `unleashorg/unleash-server:8.4.0` on the `shared-0.5x-512mb` size, port 4242, health check `/health`

**After it is created**

Sign in as admin with the password in the service's variables, UNLEASH_DEFAULT_ADMIN_PASSWORD, and change it under your profile. Create API tokens for your apps under Admin settings, API access.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py unleash --keep
open http://localhost:8800
```
