import { randomUUID } from "node:crypto";
import express from "express";
import { Flutterwave, FlutterwaveError, hashValid, toMinor } from "./flutterwave.ts";
import type { Paid, Store } from "./store.ts";

export interface AppConfig {
  store: Store;
  secretKey: string | undefined; // FLW_SECRET_KEY: calls the Flutterwave API
  secretHash: string | undefined; // FLW_SECRET_HASH: checks webhooks
  flutterwave?: Flutterwave; // injected in tests
}

interface FlwEvent {
  event?: string;
  data?: { id?: number; tx_ref?: string };
}

export function createApp({ store, secretKey, secretHash, flutterwave }: AppConfig) {
  const app = express();
  const flw = flutterwave ?? (secretKey ? new Flutterwave({ secretKey }) : undefined);

  app.get("/health", async (_req, res) => {
    try {
      await store.ping();
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ status: "database unavailable" });
    }
  });

  app.post("/webhooks/flutterwave", express.json({ limit: "1mb" }), async (req, res) => {
    if (!secretHash || !flw) return void res.status(503).json({ error: "FLW_SECRET_HASH and FLW_SECRET_KEY must be set" });
    if (!hashValid(req.header("verif-hash"), secretHash)) {
      return void res.status(401).json({ error: "invalid verif-hash" });
    }
    const evt = (req.body ?? {}) as FlwEvent;
    const id = evt.data?.id;
    const txRef = evt.data?.tx_ref;
    // "<event>:<transaction id>" is the same on every retry of one delivery.
    const key = `${evt.event}:${id ?? txRef}`;
    try {
      let pay: Paid | undefined;
      if (evt.event === "charge.completed" && id && txRef) {
        // Never trust the webhook body alone: ask Flutterwave what really happened.
        const tx = await flw.verify(id);
        const local = await store.getPayment(txRef);
        if (tx.status === "successful" && tx.tx_ref === txRef && local) {
          if (toMinor(tx.amount) >= local.amount && tx.currency === local.currency) {
            // Credit what we asked for, not what arrived: an overpayment is a manual refund.
            pay = { txRef, amount: local.amount, currency: local.currency, flwId: tx.id };
          } else {
            console.error(JSON.stringify({ msg: "amount or currency mismatch", txRef }));
          }
        }
      }
      const fresh = await store.recordEvent(key, evt.event ?? "unknown", evt, pay);
      res.json({ received: true, duplicate: !fresh });
    } catch (err) {
      console.error(JSON.stringify({ msg: "webhook failed", key, error: String(err) }));
      res.status(500).json({ error: "processing failed, retry later" }); // Flutterwave will retry
    }
  });

  app.use(express.json());

  // Start a payment. amount is in major units of the currency (NGN 100.50 = 100.5).
  app.post("/payments", async (req, res) => {
    if (!flw) return void res.status(503).json({ error: "FLW_SECRET_KEY is not set" });
    const { email, amount, redirect_url } = req.body ?? {};
    if (typeof email !== "string" || !email.includes("@") || typeof amount !== "number" || !(amount >= 1)) {
      return void res.status(400).json({ error: "email and a numeric amount (NGN, >= 1) are required" });
    }
    const txRef = `pay_${randomUUID().replaceAll("-", "")}`;
    const redirectUrl = typeof redirect_url === "string" ? redirect_url : `${req.protocol}://${req.get("host")}/payments/callback`;
    try {
      const link = await flw.initialize({ txRef, amount, currency: "NGN", email, redirectUrl });
      await store.createPayment({ tx_ref: txRef, email, amount: toMinor(amount), currency: "NGN" });
      res.status(201).json({ tx_ref: txRef, link });
    } catch (err) {
      res.status(err instanceof FlutterwaveError ? 502 : 500).json({ error: err instanceof Error ? err.message : "failed" });
    }
  });

  // Flutterwave redirects the customer here with ?status=...&tx_ref=...&transaction_id=...
  app.get("/payments/callback", (req, res) => {
    const { tx_ref, transaction_id } = req.query;
    if (typeof tx_ref !== "string" || typeof transaction_id !== "string") {
      return void res.status(400).json({ error: "tx_ref and transaction_id are required" });
    }
    res.redirect(303, `/payments/${encodeURIComponent(tx_ref)}/verify?transaction_id=${encodeURIComponent(transaction_id)}`);
  });

  app.get("/payments/:txRef", async (req, res) => {
    const p = await store.getPayment(req.params.txRef);
    p ? res.json(p) : res.status(404).json({ error: "not found" });
  });

  // Verify with Flutterwave and mark paid (use it on your redirect page before giving value).
  app.get("/payments/:txRef/verify", async (req, res) => {
    if (!flw) return void res.status(503).json({ error: "FLW_SECRET_KEY is not set" });
    const txRef = req.params.txRef;
    const id = req.query.transaction_id;
    const local = await store.getPayment(txRef);
    if (!local) return void res.status(404).json({ error: "not found" });
    if (typeof id !== "string") return void res.status(400).json({ error: "transaction_id is required" });
    try {
      const tx = await flw.verify(id);
      if (tx.tx_ref !== txRef) return void res.status(409).json({ error: "transaction belongs to another payment" });
      if (tx.status !== "successful") return void res.json({ ...local, flutterwave_status: tx.status });
      const ok = toMinor(tx.amount) >= local.amount && tx.currency === local.currency;
      const paid = ok ? await store.markPaid({ txRef, amount: local.amount, currency: local.currency, flwId: tx.id }) : null;
      if (!paid) return void res.status(409).json({ error: "amount or currency mismatch" });
      res.json(paid);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "failed" });
    }
  });

  return app;
}
