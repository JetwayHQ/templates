# pgAdmin

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

The Postgres administration tool in your browser, with its own settings and saved servers kept in Postgres.

Website: https://www.pgadmin.org

**What Jetway creates**

- Postgres database `db`
- Web service `pgadmin` running `dpage/pgadmin4:9.20.0` on the `shared-0.5x-512mb` size, port 8080, health check `/misc/ping`

**After it is created**

Sign in as admin@example.com with the password in the service's variables, PGADMIN_DEFAULT_PASSWORD. To manage a database of this project, add a server with the host, user and password on the database's Connect tab.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py pgadmin --keep
open http://localhost:8800
```
