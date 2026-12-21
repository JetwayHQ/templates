# n8n

[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=n8n)

Workflow automation with hundreds of integrations, with its workflows, credentials and executions kept in Postgres.

Website: https://n8n.io

**What Jetway creates**

- Postgres database `db`
- Web service `n8n` running `n8nio/n8n:2.50.17` on the `shared-1x-1gb` size, port 5678, health check `/healthz`

**After it is created**

Sign in as admin@example.com with the password in the service's variables, N8N_OWNER_PASSWORD. The owner is managed by the service's variables: to change the email, name or password, change N8N_INSTANCE_OWNER_EMAIL and the others there, or set N8N_INSTANCE_OWNER_MANAGED_BY_ENV to false to manage it in n8n. N8N_ENCRYPTION_KEY encrypts your saved credentials: keep it, or they cannot be read again. Webhooks are served at this service's address.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (Postgres with TLS, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py n8n --keep
open http://localhost:8800
```
