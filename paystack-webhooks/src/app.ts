import { randomUUID } from "node:crypto";
import express from "express";
import { Paystack, PaystackError, signatureValid } from "./paystack.ts";
import type { Store } from "./store.ts";

export interface AppConfig {
  store: Store;
  secretKey: string | undefined; // PAYSTACK_SECRET_KEY
  paystack?: Paystack; // injected in tests
}

interface PaystackEvent {
  event?: string;
  data?: {
    id?: number;
    reference?: string;
    amount?: number;
    currency?: string;
    customer?: { email?: string };
  };
}

export function createApp({ store, secretKey, paystack }: AppConfig) {
  const app = express();
  const ps = paystack ?? (secretKey ? new Paystack({ secretKey }) : undefined);

  app.get("/health", async (_req, res) => {
    try {
      await store.ping();
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ status: "database unavailable" });
    }
  });

  // The webhook needs the RAW body: the signature is computed over the exact bytes.
  // Keep this route before express.json().
  app.post("/webhooks/paystack", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
    if (!secretKey) return void res.status(503).json({ error: "PAYSTACK_SECRET_KEY is not set" });
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!signatureValid(raw, req.header("x-paystack-signature"), secretKey)) {
      return void res.status(401).json({ error: "invalid signature" });
    }
    let evt: PaystackEvent;
    try {
      evt = JSON.parse(raw.toString("utf8"));
    } catch {
      return void res.status(400).json({ error: "invalid JSON" });
    }
    const d = evt.data ?? {};
    // Paystack sends no event id: "<event>:<transaction id>" is stable across retries.
    const key = `${evt.event}:${d.id ?? d.reference}`;
    try {
      let fresh: boolean;
      if (evt.event === "charge.success" && d.reference && typeof d.amount === "number") {
        fresh = await store.applyChargeSuccess({
          key, type: evt.event, reference: d.reference, email: d.customer?.email ?? "",
          amount: d.amount, currency: d.currency ?? "NGN", payload: evt,
        });
      } else {
        fresh = await store.recordEvent(key, evt.event ?? "unknown", evt);
      }
      // Always 200 for a valid, known-or-ignored event: a non-2xx makes Paystack retry.
      res.json({ received: true, duplicate: !fresh });
    } catch (err) {
      console.error(JSON.stringify({ msg: "webhook failed", key, error: String(err) }));
      res.status(500).json({ error: "processing failed, retry later" }); // Paystack will retry
    }
  });

  app.use(express.json());

  // Start a payment. amount is in kobo (NGN 100.00 = 10000).
  app.post("/payments", async (req, res) => {
    if (!ps) return void res.status(503).json({ error: "PAYSTACK_SECRET_KEY is not set" });
    const { email, amount, callback_url } = req.body ?? {};
    if (typeof email !== "string" || !email.includes("@") || !Number.isInteger(amount) || amount < 100) {
      return void res.status(400).json({ error: "email and an integer amount in kobo (>= 100) are required" });
    }
    const reference = `pay_${randomUUID().replaceAll("-", "")}`;
    try {
      const tx = await ps.initialize({ email, amount, reference, callbackUrl: callback_url });
      await store.createPayment({ reference, email, amount, currency: "NGN" });
      res.status(201).json({ reference, authorization_url: tx.authorization_url });
    } catch (err) {
      const status = err instanceof PaystackError ? 502 : 500;
      res.status(status).json({ error: err instanceof Error ? err.message : "failed" });
    }
  });

  app.get("/payments/:reference", async (req, res) => {
    const p = await store.getPayment(req.params.reference);
    p ? res.json(p) : res.status(404).json({ error: "not found" });
  });

  // Ask Paystack for the truth (use it on your callback page, before giving value).
  app.get("/payments/:reference/verify", async (req, res) => {
    if (!ps) return void res.status(503).json({ error: "PAYSTACK_SECRET_KEY is not set" });
    const reference = req.params.reference;
    const local = await store.getPayment(reference);
    if (!local) return void res.status(404).json({ error: "not found" });
    try {
      const tx = await ps.verify(reference);
      if (tx.status !== "success") return void res.json({ ...local, paystack_status: tx.status });
      // The amount must match what we asked for, or it is not our payment.
      const paid = await store.markPaid(reference, tx.amount);
      if (!paid) return void res.status(409).json({ error: "amount mismatch", expected: local.amount, got: tx.amount });
      res.json(paid);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "failed" });
    }
  });

  return app;
}
