# Flutterwave webhooks

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

A Node.js (TypeScript) API on Postgres for taking Flutterwave payments: it starts a hosted payment, verifies it with Flutterwave, and receives webhooks safely. The webhook handler checks the `verif-hash` header, never trusts the body (it asks Flutterwave for the transaction and checks reference, amount and currency), and records each event so a retry does nothing.

**What Jetway creates**

- Postgres database `db`, given to the service as `DATABASE_URL`
- Web service `web`, built from the `Dockerfile`: `node src/server.ts` on `$PORT`, health check `/health`, pre-deploy command `npm run migrate`
- Two empty variables, `FLW_SECRET_KEY` (your **test** secret key, `FLWSECK_TEST-...`) and `FLW_SECRET_HASH` (a long random string you choose). Set both in the service's variables and redeploy. The app starts without them; payment and webhook routes answer 503 until they are set.

**Endpoints**

- `POST /payments` `{ "email": "...", "amount": 5000 }` (amount in naira): creates a Flutterwave hosted payment, returns `{ tx_ref, link }`
- `GET /payments/callback`: where Flutterwave sends the customer back (`?tx_ref=&transaction_id=`); redirects to the verify route. Pass `redirect_url` to `POST /payments` to use your own page instead.
- `GET /payments/:tx_ref/verify?transaction_id=`: verifies with Flutterwave and marks the payment paid
- `GET /payments/:tx_ref`: the payment as stored (amounts in kobo)
- `POST /webhooks/flutterwave`: set it as the **URL** in the Flutterwave dashboard (Settings, Webhooks), with the same value as `FLW_SECRET_HASH` in the **Secret hash** field.
- `GET /health`: 200 when Postgres answers

**How the webhook stays safe**

- Flutterwave does not sign the body: it sends your secret hash back in `verif-hash`, compared here in constant time. A mismatch is 401.
- For `charge.completed` the app calls `GET /v3/transactions/:id/verify`, and credits the payment only when the status is `successful`, the `tx_ref` is one it created, the currency matches, and the amount is at least what was asked.
- The idempotency key is `<event>:<transaction id>`, the primary key of `webhook_events`. The key and the payment update commit together, so a retry applies nothing twice. If verification fails the handler answers 500 and records nothing, so Flutterwave retries.

## Run locally

```sh
docker build -t templates-flutterwave-webhooks .
FLW_SECRET_KEY=FLWSECK_TEST-xxx FLW_SECRET_HASH=change-me docker compose up
curl localhost:3000/health
```

To receive real webhooks locally, expose port 3000 with a tunnel and put its URL in the Flutterwave dashboard.

For development: `docker compose up -d db`, `export DATABASE_URL=postgres://app:app@localhost:5432/app`, `npm install`, `npm run migrate`, `npm run dev`.

## Tests

```sh
npm test
```

The tests mock Flutterwave's HTTP API and make no network calls. They run against an in-memory store; set `DATABASE_URL` (after `npm run migrate`) and the same tests also run against Postgres. They truncate `payments` and `webhook_events`, so point them at a scratch database.

Use test keys while developing. Never commit a key: both values are read from the environment only.
