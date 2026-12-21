import { randomUUID, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";
import { createWallet, deposit, getAccount, isAmount, isUuid, LedgerError, listEntries, transfer } from "./ledger.ts";
import { idempotent, type IdemStore } from "./idempotency.ts";
import type { KV } from "./kv.ts";
import { log } from "./log.ts";
import { sendOtp, validPhone, verifyOtp } from "./otp.ts";
import type { Termii } from "./termii.ts";

export interface AppDeps {
  pool: pg.Pool;
  kv: KV;
  idem: IdemStore;
  apiKey: string | undefined; // API_KEY
  termii?: Termii; // present when TERMII_API_KEY is set
}

export function createApp({ pool, kv, idem, apiKey, termii }: AppDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  // One structured log line per request.
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    const id = req.header("x-request-id") ?? randomUUID();
    res.set("x-request-id", id);
    res.on("finish", () => {
      log("request", { request_id: id, method: req.method, path: req.path, status: res.statusCode, ms: Number(process.hrtime.bigint() - start) / 1e6 });
    });
    next();
  });

  app.get("/health", async (_req, res) => {
    const [db, redis] = await Promise.allSettled([pool.query("SELECT 1"), kv.ping()]);
    const ok = db.status === "fulfilled" && redis.status === "fulfilled";
    res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "unavailable", postgres: db.status === "fulfilled", redis: redis.status === "fulfilled" });
  });

  // Everything below needs `Authorization: Bearer $API_KEY`.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const given = Buffer.from((req.header("authorization") ?? "").replace(/^Bearer /i, ""));
    const want = Buffer.from(apiKey ?? "");
    if (!apiKey || given.length !== want.length || !timingSafeEqual(given, want)) {
      return void res.status(401).json({ error: "missing or invalid API key" });
    }
    next();
  });

  const money = idempotent(idem);

  app.post("/v1/accounts", async (req, res) => {
    const name = req.body?.name;
    if (typeof name !== "string" || !name.trim()) return void res.status(400).json({ error: "name is required" });
    res.status(201).json(await createWallet(pool, name.trim().slice(0, 100)));
  });

  app.get("/v1/accounts/:id", async (req, res) => {
    const a = isUuid(req.params.id) ? await getAccount(pool, req.params.id) : null;
    a ? res.json(a) : res.status(404).json({ error: "not found" });
  });

  app.get("/v1/accounts/:id/entries", async (req, res) => {
    if (!isUuid(req.params.id)) return void res.status(404).json({ error: "not found" });
    res.json({ entries: await listEntries(pool, req.params.id) });
  });

  // amount is an integer in kobo.
  app.post("/v1/deposits", money, async (req, res) => {
    const { to, amount } = req.body ?? {};
    if (!isUuid(to) || !isAmount(amount)) return void res.status(400).json({ error: "to (account id) and amount (integer kobo > 0) are required" });
    res.status(201).json(await deposit(pool, to, amount));
  });

  app.post("/v1/transfers", money, async (req, res) => {
    const { from, to, amount, description } = req.body ?? {};
    if (!isUuid(from) || !isUuid(to) || !isAmount(amount)) {
      return void res.status(400).json({ error: "from, to (account ids) and amount (integer kobo > 0) are required" });
    }
    res.status(201).json(await transfer(pool, from, to, amount, typeof description === "string" ? description.slice(0, 200) : "transfer"));
  });

  // SMS OTP through Termii. Optional: needs TERMII_API_KEY.
  app.post("/v1/otp/send", async (req, res) => {
    if (!termii) return void res.status(503).json({ error: "TERMII_API_KEY is not set" });
    const phone = req.body?.phone;
    if (!validPhone(phone)) return void res.status(400).json({ error: "phone must look like 2348012345678" });
    try {
      const r = await sendOtp(kv, termii, phone);
      r === "sent" ? res.json({ sent: true }) : res.status(429).json({ error: "too many codes requested, try again in a few minutes" });
    } catch (err) {
      log("otp send failed", { error: String(err) });
      res.status(502).json({ error: "could not send the SMS" });
    }
  });

  app.post("/v1/otp/verify", async (req, res) => {
    const { phone, code } = req.body ?? {};
    if (!validPhone(phone) || typeof code !== "string" || !/^\d{6}$/.test(code)) return void res.status(400).json({ error: "phone and a 6 digit code are required" });
    const r = await verifyOtp(kv, phone, code);
    r === "ok" ? res.json({ verified: true }) : res.status(r === "too_many_attempts" ? 429 : 400).json({ verified: false, reason: r });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof LedgerError) return void res.status(err.status).json({ error: err.message });
    log("unhandled error", { path: req.path, error: String(err) });
    if (!res.headersSent) res.status(500).json({ error: "internal error" });
  });

  return app;
}
