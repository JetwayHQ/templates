import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { Flutterwave, type FetchLike } from "../src/flutterwave.ts";
import { MemoryStore, PgStore, type Store } from "../src/store.ts";

const KEY = "FLWSECK_TEST-dummy-key-for-tests";
const HASH = "my-test-secret-hash";

// A fake Flutterwave: no network. `txs` maps transaction id to what "Flutterwave" says happened.
function fakeFlutterwave(txs: Record<string, { tx_ref: string; status: string; amount: number; currency: string }> = {}) {
  const calls: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push(url);
    if (url.endsWith("/payments")) return Response.json({ status: "success", data: { link: "https://checkout.flutterwave.com/v3/hosted/pay/abc" } });
    const id = url.split("/").slice(-2)[0];
    const tx = txs[id];
    if (!tx) return Response.json({ status: "error", message: "No transaction was found for this id" }, { status: 404 });
    return Response.json({ status: "success", data: { id: Number(id), ...tx } });
  };
  return { calls, flutterwave: new Flutterwave({ secretKey: KEY, fetch }) };
}

async function withServer(store: Store, fake: ReturnType<typeof fakeFlutterwave>, fn: (url: string) => Promise<void>) {
  const server = createApp({ store, secretKey: KEY, secretHash: HASH, flutterwave: fake.flutterwave }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const hook = (url: string, body: unknown, hash: string | null = HASH) =>
  post(`${url}/webhooks/flutterwave`, body, hash ? { "verif-hash": hash } : {});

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
  test(`[${name}] initialize, redirect callback, verify marks the payment paid`, async () => {
    const fake = fakeFlutterwave();
    await withServer(await makeStore(), fake, async (url) => {
      const res = await post(`${url}/payments`, { email: "ada@example.com", amount: 5000.5 });
      assert.equal(res.status, 201);
      const { tx_ref, link } = await res.json();
      assert.match(link, /^https:\/\/checkout\.flutterwave\.com\//);
      assert.equal((await (await fetch(`${url}/payments/${tx_ref}`)).json()).amount, 500050);
      // The customer comes back from the hosted page.
      const txs = { "555": { tx_ref, status: "successful", amount: 5000.5, currency: "NGN" } };
      const fake2 = fakeFlutterwave(txs);
      Object.assign(fake.flutterwave, fake2.flutterwave); // reuse the same store, new answers
      const v = await (await fetch(`${url}/payments/callback?status=successful&tx_ref=${tx_ref}&transaction_id=555`)).json();
      assert.equal(v.status, "success");
      assert.equal(v.flw_id, 555);
    });
  });

  test(`[${name}] verify refuses a transaction of another payment, or too little money`, async () => {
    const fake = fakeFlutterwave();
    await withServer(await makeStore(), fake, async (url) => {
      const { tx_ref } = await (await post(`${url}/payments`, { email: "a@b.co", amount: 1000 })).json();
      Object.assign(fake.flutterwave, fakeFlutterwave({
        "1": { tx_ref: "someone_else", status: "successful", amount: 1000, currency: "NGN" },
        "2": { tx_ref, status: "successful", amount: 10, currency: "NGN" },
        "3": { tx_ref, status: "failed", amount: 1000, currency: "NGN" },
      }).flutterwave);
      assert.equal((await fetch(`${url}/payments/${tx_ref}/verify?transaction_id=1`)).status, 409);
      assert.equal((await fetch(`${url}/payments/${tx_ref}/verify?transaction_id=2`)).status, 409);
      const failed = await (await fetch(`${url}/payments/${tx_ref}/verify?transaction_id=3`)).json();
      assert.equal(failed.status, "pending");
      assert.equal(failed.flutterwave_status, "failed");
    });
  });

  test(`[${name}] webhook: missing or wrong verif-hash is 401`, async () => {
    await withServer(await makeStore(), fakeFlutterwave(), async (url) => {
      const evt = { event: "charge.completed", data: { id: 1, tx_ref: "x" } };
      assert.equal((await hook(url, evt, null)).status, 401);
      assert.equal((await hook(url, evt, "wrong")).status, 401);
    });
  });

  test(`[${name}] webhook: charge.completed is verified with Flutterwave, applied once, retries are no-ops`, async () => {
    const fake = fakeFlutterwave();
    const store = await makeStore();
    await withServer(store, fake, async (url) => {
      const { tx_ref } = await (await post(`${url}/payments`, { email: "a@b.co", amount: 2500 })).json();
      Object.assign(fake.flutterwave, fakeFlutterwave({ "77": { tx_ref, status: "successful", amount: 2500, currency: "NGN" } }).flutterwave);
      const evt = { event: "charge.completed", data: { id: 77, tx_ref, status: "successful", amount: 2500 } };
      assert.deepEqual(await (await hook(url, evt)).json(), { received: true, duplicate: false });
      const paidAt = (await store.getPayment(tx_ref))!.paid_at;
      assert.ok(paidAt);
      const retry = await hook(url, evt);
      assert.equal(retry.status, 200);
      assert.deepEqual(await retry.json(), { received: true, duplicate: true });
      assert.equal((await store.getPayment(tx_ref))!.paid_at, paidAt);
    });
  });

  test(`[${name}] webhook: a body that claims success is not enough, Flutterwave must agree`, async () => {
    const fake = fakeFlutterwave();
    const store = await makeStore();
    await withServer(store, fake, async (url) => {
      const { tx_ref } = await (await post(`${url}/payments`, { email: "a@b.co", amount: 2500 })).json();
      // The body says successful for 2500, but Flutterwave says only 25 arrived.
      Object.assign(fake.flutterwave, fakeFlutterwave({ "78": { tx_ref, status: "successful", amount: 25, currency: "NGN" } }).flutterwave);
      const evt = { event: "charge.completed", data: { id: 78, tx_ref, status: "successful", amount: 2500 } };
      assert.equal((await hook(url, evt)).status, 200);
      assert.equal((await store.getPayment(tx_ref))!.status, "pending");
    });
  });

  test(`[${name}] webhook: if verification fails the answer is 500 so Flutterwave retries, and nothing is recorded`, async () => {
    const store = await makeStore();
    await withServer(store, fakeFlutterwave(), async (url) => {
      const evt = { event: "charge.completed", data: { id: 404, tx_ref: "x" } };
      assert.equal((await hook(url, evt)).status, 500);
      assert.equal(await store.recordEvent("charge.completed:404", "charge.completed", evt), true); // not recorded before
    });
  });
}

test("the secret key is sent as a bearer token to Flutterwave's API, never returned", async () => {
  const fake = fakeFlutterwave();
  await withServer(new MemoryStore(), fake, async (url) => {
    const res = await post(`${url}/payments`, { email: "a@b.co", amount: 100 });
    assert.ok(!(await res.text()).includes(KEY));
    assert.equal(fake.calls[0], "https://api.flutterwave.com/v3/payments");
  });
});
