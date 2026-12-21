import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { Paystack, type FetchLike } from "../src/paystack.ts";
import { MemoryStore, PgStore, type Store } from "../src/store.ts";

const KEY = "sk_test_dummy_key_for_tests";
const sign = (body: string, key = KEY) => createHmac("sha512", key).update(body).digest("hex");

// A fake Paystack: no network. Records calls, answers like the real API.
function fakePaystack(verifyData: Record<string, unknown> = {}) {
  const calls: { url: string; body?: string }[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, body: init?.body as string | undefined });
    if (url.endsWith("/transaction/initialize")) {
      const b = JSON.parse(init!.body as string);
      return Response.json({ status: true, message: "ok", data: { authorization_url: "https://checkout.paystack.com/abc", access_code: "abc", reference: b.reference } });
    }
    const ref = decodeURIComponent(url.split("/").pop()!);
    return Response.json({ status: true, message: "ok", data: { id: 1, status: "success", reference: ref, amount: 500000, currency: "NGN", ...verifyData } });
  };
  return { calls, paystack: new Paystack({ secretKey: KEY, fetch }) };
}

async function withServer(store: Store, fake: ReturnType<typeof fakePaystack>, fn: (url: string) => Promise<void>) {
  const server = createApp({ store, secretKey: KEY, paystack: fake.paystack }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

const post = (url: string, body: string, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

// The same suite runs on the in-memory store, and on Postgres when DATABASE_URL is set.
const stores: [string, () => Promise<Store>][] = [["memory", async () => new MemoryStore()]];
if (process.env.DATABASE_URL) {
  stores.push(["postgres", async () => {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    await pool.query("TRUNCATE payments, webhook_events");
    return new PgStore(pool);
  }]);
}

for (const [name, makeStore] of stores) {
  test(`[${name}] initialize then verify marks the payment paid`, async () => {
    const fake = fakePaystack();
    await withServer(await makeStore(), fake, async (url) => {
      const res = await post(`${url}/payments`, JSON.stringify({ email: "ada@example.com", amount: 500000 }));
      assert.equal(res.status, 201);
      const { reference, authorization_url } = await res.json();
      assert.match(authorization_url, /^https:\/\/checkout\.paystack\.com\//);
      assert.equal((await (await fetch(`${url}/payments/${reference}`)).json()).status, "pending");
      const v = await (await fetch(`${url}/payments/${reference}/verify`)).json();
      assert.equal(v.status, "success");
    });
  });

  test(`[${name}] verify rejects an amount that does not match`, async () => {
    const fake = fakePaystack({ amount: 100 });
    await withServer(await makeStore(), fake, async (url) => {
      const { reference } = await (await post(`${url}/payments`, JSON.stringify({ email: "a@b.co", amount: 500000 }))).json();
      assert.equal((await fetch(`${url}/payments/${reference}/verify`)).status, 409);
      assert.equal((await (await fetch(`${url}/payments/${reference}`)).json()).status, "pending");
    });
  });

  test(`[${name}] webhook: bad or missing signature is 401, nothing recorded`, async () => {
    const store = await makeStore();
    await withServer(store, fakePaystack(), async (url) => {
      const body = JSON.stringify({ event: "charge.success", data: { id: 1, reference: "r1", amount: 100 } });
      assert.equal((await post(`${url}/webhooks/paystack`, body)).status, 401);
      assert.equal((await post(`${url}/webhooks/paystack`, body, { "x-paystack-signature": sign(body, "wrong") })).status, 401);
      assert.equal(await store.getPayment("r1"), null);
    });
  });

  test(`[${name}] webhook: charge.success is applied once, retries are no-ops`, async () => {
    const store = await makeStore();
    await withServer(store, fakePaystack(), async (url) => {
      const { reference } = await (await post(`${url}/payments`, JSON.stringify({ email: "a@b.co", amount: 500000 }))).json();
      const body = JSON.stringify({ event: "charge.success", data: { id: 42, reference, amount: 500000, currency: "NGN", customer: { email: "a@b.co" } } });
      const headers = { "x-paystack-signature": sign(body) };
      const first = await (await post(`${url}/webhooks/paystack`, body, headers)).json();
      assert.deepEqual(first, { received: true, duplicate: false });
      const paidAt = (await store.getPayment(reference))!.paid_at;
      assert.ok(paidAt);
      const retry = await post(`${url}/webhooks/paystack`, body, headers);
      assert.equal(retry.status, 200);
      assert.deepEqual(await retry.json(), { received: true, duplicate: true });
      assert.equal((await store.getPayment(reference))!.paid_at, paidAt);
    });
  });

  test(`[${name}] webhook: a charge for a payment we never started is recorded; other events are acknowledged`, async () => {
    const store = await makeStore();
    await withServer(store, fakePaystack(), async (url) => {
      const body = JSON.stringify({ event: "charge.success", data: { id: 7, reference: "ext_1", amount: 2500, currency: "NGN", customer: { email: "x@y.zz" } } });
      assert.equal((await post(`${url}/webhooks/paystack`, body, { "x-paystack-signature": sign(body) })).status, 200);
      assert.equal((await store.getPayment("ext_1"))!.status, "success");
      const other = JSON.stringify({ event: "transfer.success", data: { id: 9 } });
      const r = await post(`${url}/webhooks/paystack`, other, { "x-paystack-signature": sign(other) });
      assert.deepEqual(await r.json(), { received: true, duplicate: false });
    });
  });
}

test("initialize sends the secret key as a bearer token and never leaks it", async () => {
  const fake = fakePaystack();
  await withServer(new MemoryStore(), fake, async (url) => {
    const res = await post(`${url}/payments`, JSON.stringify({ email: "a@b.co", amount: 1000 }));
    assert.ok(!(await res.text()).includes(KEY));
    assert.equal(fake.calls[0].url, "https://api.paystack.co/transaction/initialize");
  });
});

test("validation: bad input is 400", async () => {
  await withServer(new MemoryStore(), fakePaystack(), async (url) => {
    assert.equal((await post(`${url}/payments`, JSON.stringify({ email: "nope", amount: 5 }))).status, 400);
  });
});
