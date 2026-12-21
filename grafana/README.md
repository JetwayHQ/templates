# Grafana

[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=grafana)

Dashboards and alerts on metrics, logs and SQL, with its dashboards, users and alert rules kept in Postgres.

Website: https://grafana.com/oss/grafana/

**What Jetway creates**

- Postgres database `db`
- Web service `grafana` running `grafana/grafana:13.3.3` on the `shared-0.5x-512mb` size, port 3000, health check `/api/health`

**After it is created**

Sign in as admin with the password in the service's variables, GF_SECURITY_ADMIN_PASSWORD, and change it under your profile. Plugins installed from the web page are lost when the service restarts: list them in GF_PLUGINS_PREINSTALL instead (comma-separated plugin IDs).

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (Postgres with TLS, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py grafana --keep
open http://localhost:8800
```
