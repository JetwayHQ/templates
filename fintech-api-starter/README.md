# Fintech API starter

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

The parts a Nigerian fintech backend needs before its first customer, in one small Node.js (TypeScript) app: a **double-entry ledger** in Postgres, **idempotency keys** on every money route, a **worker** that delivers signed webhooks from an outbox, **SMS OTP through Termii**, and structured JSON logs. Amounts are integers in kobo, never floats.

**What Jetway creates**

- Postgres `db` (`DATABASE_URL`) and Redis `cache` (`REDIS_URL`)
- Web service `web`, built from the `Dockerfile`: `node src/server.ts` on `$PORT`, health check `/health` (checks Postgres and Redis), pre-deploy command `npm run migrate`
- Worker `worker`, same image, `node src/worker.ts`; its health command checks a heartbeat file
- Generated secrets: `API_KEY` on `web` (send it as `Authorization: Bearer ...`), `WEBHOOK_SIGNING_SECRET` on `worker`
- Empty variables you may fill in: `TERMII_API_KEY` and `TERMII_SENDER_ID` on `web` (OTP routes answer 503 without the key), `WEBHOOK_URL` on `worker` (events stay queued until it is set)

**API** (everything under `/v1` needs the API key)

- `POST /v1/accounts` `{ "name" }`: a wallet account
- `GET /v1/accounts/:id`: balance (kobo); `GET /v1/accounts/:id/entries`: its ledger lines
- `POST /v1/deposits` `{ "to", "amount" }`: money in from outside (debits the `cash` system account, credits the wallet). Needs `Idempotency-Key`.
- `POST /v1/transfers` `{ "from", "to", "amount", "description" }`: wallet to wallet; refuses overdrafts. Needs `Idempotency-Key`.
- `POST /v1/otp/send` `{ "phone": "2348012345678" }` and `POST /v1/otp/verify` `{ "phone", "code" }`
- `GET /health`

**How it stays correct**

- *Ledger* (`migrations/001_ledger.sql`): every entry has lines that must sum to equal debits and credits; a deferred constraint trigger rejects an unbalanced entry at commit. Lines and entries cannot be updated or deleted: fix a mistake with a reversing entry. A transfer locks the paying wallet while it checks the balance, so concurrent transfers cannot overspend.
- *Idempotency* (`src/idempotency.ts`): the first request with a key runs and its response is stored in Postgres; a retry with the same key and body gets that response (`Idempotent-Replayed: true`) and moves no money. Same key with another body is 422; a duplicate while the first is still running is 409; 5xx responses are not stored, so they can be retried. Keys are pruned after 24 hours. Scope keys per customer if your API has more than one.
- *Outbox* (`src/outbox.ts`): each deposit or transfer writes its event (`deposit.completed`, `transfer.completed`) in the same transaction as the ledger entry. The worker POSTs it to `WEBHOOK_URL` with `x-signature` (HMAC-SHA256 of the raw body, hex, keyed by `WEBHOOK_SIGNING_SECRET`) and `x-event-id`, retrying with backoff up to 8 times. Receivers must dedupe on `x-event-id`.
- *OTP* (`src/otp.ts`): 6 digits, only a hash is kept in Redis for 5 minutes, 3 SMS per phone per 10 minutes, 5 guesses per code, single use.
- *Logs*: one JSON line per request with `request_id`, method, path, status and duration.

## Run locally

```sh
docker build -t templates-fintech-api-starter .
docker compose up
curl localhost:3000/health

AUTH="Authorization: Bearer fk_local_dev_key"
curl -X POST localhost:3000/v1/accounts -H "$AUTH" -H 'content-type: application/json' -d '{"name":"ada"}'
curl -X POST localhost:3000/v1/deposits -H "$AUTH" -H 'content-type: application/json' -H 'Idempotency-Key: dep-1' \
  -d '{"to":"<account id>","amount":500000}'
```

For development: `docker compose up -d db cache`, `export DATABASE_URL=postgres://app:app@localhost:5432/app REDIS_URL=redis://localhost:6379 API_KEY=dev`, `npm install`, `npm run migrate`, `npm run dev` (and `npm run worker`).

## Tests

```sh
npm test
```

OTP, idempotency and the API key run offline (Termii is mocked, Redis is in memory). The ledger, worker and money-route tests need Postgres: set `DATABASE_URL` to a scratch database after `npm run migrate` and they run too (they truncate the ledger tables).

Use Termii and any other provider keys from the environment only; never commit them.
