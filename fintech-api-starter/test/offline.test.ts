// No database, no network: Termii is a fake, Redis is in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type pg from "pg";
import express from "express";
import { createApp } from "../src/app.ts";
import { idempotent, MemoryIdemStore } from "../src/idempotency.ts";
import { MemoryKV } from "../src/kv.ts";
import { sendOtp, verifyOtp } from "../src/otp.ts";
import { backoffSeconds, sign } from "../src/outbox.ts";
import { Termii, type FetchLike } from "../src/termii.ts";

const API_KEY = "test_api_key";

function fakeTermii() {
  const sent: { to: string; sms: string; api_key: string }[] = [];
  const fetch: FetchLike = async (_url, init) => {
    sent.push(JSON.parse(init!.body as string));
    return Response.json({ message_id: "1", message: "Successfully Sent" });
  };
  return { sent, termii: new Termii({ apiKey: "TLtest", fetch }) };
}

async function serve(app: express.Express, fn: (url: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}
const call = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });

test("otp: send, verify, single use", async () => {
  const kv = new MemoryKV();
  const { sent, termii } = fakeTermii();
  assert.equal(await sendOtp(kv, termii, "2348012345678"), "sent");
  const code = /(\d{6})/.exec(sent[0].sms)![1];
  assert.equal(await verifyOtp(kv, "2348012345678", "000000" === code ? "111111" : "000000"), "invalid");
  assert.equal(await verifyOtp(kv, "2348012345678", code), "ok");
  assert.equal(await verifyOtp(kv, "2348012345678", code), "expired"); // used up
});

test("otp: only a hash is stored, sends and guesses are limited", async () => {
  const kv = new MemoryKV();
  const { sent, termii } = fakeTermii();
  await sendOtp(kv, termii, "2348012345678");
  const code = /(\d{6})/.exec(sent[0].sms)![1];
  assert.notEqual(await kv.get("otp:code:2348012345678"), code);
  assert.equal(await sendOtp(kv, termii, "2348012345678"), "sent");
  assert.equal(await sendOtp(kv, termii, "2348012345678"), "sent");
  assert.equal(await sendOtp(kv, termii, "2348012345678"), "rate_limited");
  assert.equal(sent.length, 3);
  const results = [];
  for (let i = 0; i < 6; i++) results.push(await verifyOtp(kv, "2348012345678", "abcdef"));
  assert.equal(results[5], "too_many_attempts");
});

test("api: needs the API key; OTP routes answer 503 without Termii", async () => {
  const app = createApp({ pool: {} as pg.Pool, kv: new MemoryKV(), idem: new MemoryIdemStore(), apiKey: API_KEY });
  await serve(app, async (url) => {
    assert.equal((await call(`${url}/v1/otp/send`, {})).status, 401);
    assert.equal((await call(`${url}/v1/otp/send`, {}, { authorization: "Bearer wrong" })).status, 401);
    assert.equal((await call(`${url}/v1/otp/send`, { phone: "2348012345678" }, { authorization: `Bearer ${API_KEY}` })).status, 503);
  });
});

test("api: OTP over HTTP with a mocked Termii", async () => {
  const { sent, termii } = fakeTermii();
  const app = createApp({ pool: {} as pg.Pool, kv: new MemoryKV(), idem: new MemoryIdemStore(), apiKey: API_KEY, termii });
  const auth = { authorization: `Bearer ${API_KEY}` };
  await serve(app, async (url) => {
    assert.equal((await call(`${url}/v1/otp/send`, { phone: "08012345678" }, auth)).status, 400);
    assert.equal((await call(`${url}/v1/otp/send`, { phone: "2348012345678" }, auth)).status, 200);
    const code = /(\d{6})/.exec(sent[0].sms)![1];
    const ok = await call(`${url}/v1/otp/verify`, { phone: "2348012345678", code }, auth);
    assert.deepEqual(await ok.json(), { verified: true });
  });
});

test("idempotency: a retry replays the stored response and runs the handler once", async () => {
  let runs = 0;
  const app = express();
  app.use(express.json());
  app.post("/pay", idempotent(new MemoryIdemStore()), (req, res) => {
    runs++;
    res.status(201).json({ id: runs, amount: req.body.amount });
  });
  await serve(app, async (url) => {
    const h = { "idempotency-key": "k1" };
    const first = await call(`${url}/pay`, { amount: 5 }, h);
    assert.equal(first.status, 201);
    const second = await call(`${url}/pay`, { amount: 5 }, h);
    assert.equal(second.status, 201);
    assert.equal(second.headers.get("idempotent-replayed"), "true");
    assert.deepEqual(await second.json(), { id: 1, amount: 5 });
    assert.equal(runs, 1);
    assert.equal((await call(`${url}/pay`, { amount: 6 }, h)).status, 422); // same key, other body
    assert.equal((await call(`${url}/pay`, { amount: 5 })).status, 400); // no key
    assert.equal((await call(`${url}/pay`, { amount: 5 }, { "idempotency-key": "k2" })).status, 201);
    assert.equal(runs, 2);
  });
});

test("idempotency: concurrent duplicates run once; a server error is not stored", async () => {
  let runs = 0;
  let fail = true;
  const app = express();
  app.use(express.json());
  app.post("/slow", idempotent(new MemoryIdemStore()), async (_req, res) => {
    runs++;
    await new Promise((r) => setTimeout(r, 100));
    res.status(fail ? 500 : 201).json({ ok: !fail });
  });
  await serve(app, async (url) => {
    const h = { "idempotency-key": "k" };
    const [a, b] = await Promise.all([call(`${url}/slow`, {}, h), (async () => { await new Promise((r) => setTimeout(r, 20)); return call(`${url}/slow`, {}, h); })()]);
    assert.equal(a.status, 500);
    assert.equal(b.status, 409); // in progress
    fail = false;
    assert.equal((await call(`${url}/slow`, {}, h)).status, 201); // the 500 was forgotten: retry runs
    assert.equal(runs, 2);
  });
});

test("outbox: signature is HMAC-SHA256 of the body; backoff grows and is capped", () => {
  assert.notEqual(sign("{}", "s"), sign("{}", "t"));
  assert.match(sign("{}", "s"), /^[0-9a-f]{64}$/);
  assert.deepEqual([1, 2, 3].map(backoffSeconds), [10, 20, 40]);
  assert.equal(backoffSeconds(30), 3600);
});
