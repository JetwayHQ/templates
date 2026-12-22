# Metabase

[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=metabase)

Charts and dashboards on your own databases, made by clicking instead of writing SQL. Share them with your team or embed them in your app.

Website: https://www.metabase.com

**What Jetway creates**

- Postgres database `db`
- Web service `metabase` running `metabase/metabase:v0.66.2.3` on the `shared-1x-2gb` size, port 3000, health check `/api/health`; it starts behind a setup lock until you finish its setup

**After it is created**

Open the app and finish its setup: your admin account, then the database to explore (your app's database: its address and password are in that service's variables). Until you do, the app's address asks for the setup lock's user and password, shown on this screen, so no one else can claim it. Then remove the setup lock in the service's settings. Metabase's own settings, questions and dashboards are kept in the Postgres database, which is backed up.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py metabase --keep
open http://localhost:8800
```
