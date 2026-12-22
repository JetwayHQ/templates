# Umami

[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=umami)

Website analytics without cookies or a consent banner: visitors, pages, sources, countries and events, on your own server instead of Google's.

Website: https://umami.is

**What Jetway creates**

- Postgres database `db`
- Web service `umami` running `ghcr.io/umami-software/umami:3.5.1` on the `shared-0.5x-512mb` size, port 3000, health check `/api/heartbeat`

**After it is created**

Sign in as admin with the password in the service's variables, UMAMI_ADMIN_PASSWORD (Umami's default password, umami, is replaced before it first starts), then change it under Settings, Profile, and delete that variable. Add a website in Settings and paste its tracking code into your site. Visits are kept in the Postgres database, which is backed up.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py umami --keep
open http://localhost:8800
```
