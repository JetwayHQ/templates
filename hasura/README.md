# Hasura GraphQL Engine

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

Instant GraphQL and REST APIs on Postgres, with permissions, events and its console.

Website: https://hasura.io

**What Jetway creates**

- Postgres database `db`
- Web service `hasura` running `hasura/graphql-engine:v2.50.11` on the `shared-0.5x-512mb` size, port 8080, health check `/healthz`

**After it is created**

Your admin secret, HASURA_GRAPHQL_ADMIN_SECRET, is shown once, when the project is created: keep it in your password manager. Open the console at this service's address and sign in with it. Your apps send it, or a JWT, in the x-hasura-admin-secret header; keep it out of browsers. To change it, set the secret to a new value and deploy.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py hasura --keep
open http://localhost:8800
```
