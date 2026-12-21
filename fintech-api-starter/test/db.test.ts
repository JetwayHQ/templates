// Needs Postgres: set DATABASE_URL to a scratch database after `npm run migrate`
// (these tests truncate the ledger tables). Skipped otherwise.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createPool } from "../src/db.ts";
import { PgIdemStore } from "../src/idempotency.ts";
import { MemoryKV } from "../src/kv.ts";
import { createWallet, deposit, getAccount, transfer, CASH_ACCOUNT, LedgerError } from "../src/ledger.ts";
import { deliverBatch, sign } from "../src/outbox.ts";

const url = process.env.DATABASE_URL;
const skip = url ? false : "DATABASE_URL is not set";
const pool = url ? createPool(url) : (undefined as never);
const reset = () =>
  pool.query("TRUNCATE webhook_deliveries, idempotency_keys, ledger_lines, journal_entries; DELETE FROM accounts WHERE kind = 'wallet'");

test("ledger: deposit and transfer keep both sides in balance", { skip }, async () => {
  await reset();
  const a = await createWallet(pool, "ada");
  const b = await createWallet(pool, "bola");
  await deposit(pool, a.id, 10_000);
  await transfer(pool, a.id, b.id, 2_500);
  assert.equal((await getAccount(pool, a.id))!.balance, 7_500);
  assert.equal((await getAccount(pool, b.id))!.balance, 2_500);
  assert.equal((await getAccount(pool, CASH_ACCOUNT))!.balance, 10_000); // debit-normal: the bank holds it
  const { rows } = await pool.query("SELECT SUM(CASE direction WHEN 'debit' THEN amount ELSE -amount END)::int8 AS net FROM ledger_lines");
  assert.equal(rows[0].net, 0);
});

test("ledger: overdrafts are refused, and concurrent transfers cannot overspend", { skip }, async () => {
  await reset();
  const a = await createWallet(pool, "ada");
  const b = await createWallet(pool, "bola");
  await deposit(pool, a.id, 1_000);
  await assert.rejects(transfer(pool, a.id, b.id, 1_001), (e) => e instanceof LedgerError && e.message === "insufficient funds");
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => transfer(pool, a.id, b.id, 300)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
  assert.equal((await getAccount(pool, a.id))!.balance, 100);
});

test("ledger: the database rejects an unbalanced entry and any edit", { skip }, async () => {
  await reset();
  const a = await createWallet(pool, "ada");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query("INSERT INTO journal_entries (description) VALUES ('bad') RETURNING id");
    await c.query("INSERT INTO ledger_lines (entry_id, account_id, direction, amount) VALUES ($1, $2, 'credit', 100)", [rows[0].id, a.id]);
    await assert.rejects(c.query("COMMIT"), /not balanced/);
  } finally {
    await c.query("ROLLBACK").catch(() => {});
    c.release();
  }
  await deposit(pool, a.id, 100);
  await assert.rejects(pool.query("UPDATE ledger_lines SET amount = 1"), /append-only/);
  await assert.rejects(pool.query("DELETE FROM journal_entries"), /append-only/);
});

test("worker: events are delivered signed, failures back off", { skip }, async () => {
  await reset();
  const a = await createWallet(pool, "ada");
  await deposit(pool, a.id, 500);
  const seen: { body: string; sig: string }[] = [];
  const ok = await deliverBatch(pool, {
    url: "https://hooks.example/in", secret: "shh",
    fetch: async (_u, init) => {
      seen.push({ body: init!.body as string, sig: (init!.headers as Record<string, string>)["x-signature"] });
      return new Response("ok");
    },
  });
  assert.deepEqual(ok, { due: 1, delivered: 1 });
  assert.equal(seen[0].sig, sign(seen[0].body, "shh"));
  assert.equal(JSON.parse(seen[0].body).type, "deposit.completed");
  assert.deepEqual(await deliverBatch(pool, { url: "x", secret: "s" }), { due: 0, delivered: 0 }); // nothing left

  await deposit(pool, a.id, 500);
  const bad = await deliverBatch(pool, { url: "https://hooks.example/in", secret: "shh", fetch: async () => new Response("no", { status: 500 }) });
  assert.equal(bad.delivered, 0);
  const { rows } = await pool.query("SELECT status, attempts, next_attempt_at > now() AS later FROM webhook_deliveries WHERE status = 'pending'");
  assert.deepEqual(rows[0], { status: "pending", attempts: 1, later: true });
});

test("api: transfers with an Idempotency-Key move money once, even when retried", { skip }, async () => {
  await reset();
  const app = createApp({ pool, kv: new MemoryKV(), idem: new PgIdemStore(pool), apiKey: "k" });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const h = (key?: string) => ({ "content-type": "application/json", authorization: "Bearer k", ...(key ? { "idempotency-key": key } : {}) });
  const post = (path: string, body: unknown, key?: string) => fetch(base + path, { method: "POST", headers: h(key), body: JSON.stringify(body) });
  try {
    const a = await (await post("/v1/accounts", { name: "ada" })).json();
    const b = await (await post("/v1/accounts", { name: "bola" })).json();
    assert.equal((await post("/v1/deposits", { to: a.id, amount: 5_000 })).status, 400); // key required
    assert.equal((await post("/v1/deposits", { to: a.id, amount: 5_000 }, "dep-1")).status, 201);
    const first = await post("/v1/transfers", { from: a.id, to: b.id, amount: 1_000 }, "t-1");
    const retry = await post("/v1/transfers", { from: a.id, to: b.id, amount: 1_000 }, "t-1");
    assert.equal(first.status, 201);
    assert.equal(retry.headers.get("idempotent-replayed"), "true");
    assert.deepEqual(await retry.json(), await first.json());
    assert.equal((await (await fetch(`${base}/v1/accounts/${b.id}`, { headers: h() })).json()).balance, 1_000);
    const broke = await post("/v1/transfers", { from: b.id, to: a.id, amount: 9_999 }, "t-2");
    assert.equal(broke.status, 422);
  } finally {
    server.close();
  }
});

test.after(async () => {
  if (url) await pool.end();
});
