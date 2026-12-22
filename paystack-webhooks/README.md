# Paystack webhooks

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

A Node.js (TypeScript) API on Postgres for taking Paystack payments: it starts a transaction, verifies it, and receives Paystack's webhooks safely. The webhook handler checks the `x-paystack-signature` HMAC-SHA512, records every event id so a retry does nothing, and applies `charge.success` in one database transaction.

**What Jetway creates**

- Postgres database `db`, given to the service as `DATABASE_URL`
- Web service `web`, built from the `Dockerfile`: `node src/server.ts` on `$PORT`, health check `/health`, pre-deploy command `npm run migrate`
- A `PAYSTACK_SECRET_KEY` variable, empty: set it to your **test** key (`sk_test_...`) in the service's variables, then redeploy. The app starts without it; payment and webhook routes answer 503 until it is set.

**Endpoints**

- `POST /payments` `{ "email": "...", "amount": 500000 }` (amount in kobo): initializes a Paystack transaction, returns `{ reference, authorization_url }`
- `GET /payments/:reference`: the payment as stored
- `GET /payments/:reference/verify`: asks Paystack, checks the amount equals what you asked for, marks the payment paid
- `POST /webhooks/paystack`: the webhook. Set it as your **Webhook URL** in the Paystack dashboard (Settings, API Keys & Webhooks).
- `GET /health`: 200 when Postgres answers

**How the webhook stays safe**

- It reads the raw body (`express.raw`) and compares the HMAC-SHA512 in constant time; a bad signature is 401 and nothing is stored.
- Paystack sends no event id, so the idempotency key is `<event>:<transaction id>`, the primary key of `webhook_events`. The key and the payment update commit together: a crash leaves neither, a retry applies it once.
- It answers 2xx for events it records but does not act on, and 500 only when processing failed (Paystack then retries).
- Respond fast and do slow work (emails, fulfilment) from a queue; see `fintech-api-starter` for a worker.

## Run locally

```sh
docker build -t templates-paystack-webhooks .
PAYSTACK_SECRET_KEY=sk_test_xxx docker compose up
curl localhost:3000/health
```

To receive real webhooks locally, expose port 3000 with a tunnel and put its URL in the Paystack dashboard. To fake one, sign a body yourself:

```sh
BODY='{"event":"charge.success","data":{"id":1,"reference":"demo","amount":500000,"currency":"NGN","customer":{"email":"a@b.co"}}}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha512 -hmac "$PAYSTACK_SECRET_KEY" | sed 's/^.* //')
curl -X POST localhost:3000/webhooks/paystack -H "x-paystack-signature: $SIG" -d "$BODY"
```

For development: `docker compose up -d db`, `export DATABASE_URL=postgres://app:app@localhost:5432/app`, `npm install`, `npm run migrate`, `npm run dev`.

## Tests

```sh
npm test
```

The tests mock Paystack's HTTP API and make no network calls. They run against an in-memory store; set `DATABASE_URL` (after `npm run migrate`) and the same tests also run against Postgres. They truncate `payments` and `webhook_events`, so point them at a scratch database.

Use test keys while developing. Never commit a key: it is read from `PAYSTACK_SECRET_KEY` only.
