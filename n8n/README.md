# n8n

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

Workflow automation with hundreds of integrations, with its workflows, credentials and executions kept in Postgres.

Website: https://n8n.io

**What Jetway creates**

- Postgres database `db`
- Web service `n8n` running `n8nio/n8n:2.50.17` on the `shared-1x-1gb` size, port 5678, health check `/healthz`

**After it is created**

Sign in as admin@example.com with the password in the service's variables, N8N_OWNER_PASSWORD. While N8N_INSTANCE_OWNER_MANAGED_BY_ENV is true, the owner's email, name and password come from the variables and cannot be changed in n8n: to manage them in n8n, set it to false and deploy, change your password under Settings, then delete N8N_OWNER_PASSWORD. N8N_ENCRYPTION_KEY encrypts your saved credentials: keep it, or they cannot be read again. Webhooks are served at this service's address. It needs the 1 GB size: on Jetway's free starter tier, add a card in Billing first.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py n8n --keep
open http://localhost:8800
```
