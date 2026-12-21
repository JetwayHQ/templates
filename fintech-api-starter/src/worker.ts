// Delivers outbox events to WEBHOOK_URL, and prunes old idempotency keys.
import { writeFileSync } from "node:fs";
import { createPool } from "./db.ts";
import { deliverBatch } from "./outbox.ts";
import { log } from "./log.ts";

const pool = createPool(process.env.DATABASE_URL);
const url = process.env.WEBHOOK_URL;
const secret = process.env.WEBHOOK_SIGNING_SECRET ?? "";
const HEARTBEAT = "/tmp/worker-heartbeat"; // read by the health command in jetway.json

let stopping = false;
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => (stopping = true));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (!url) log("WEBHOOK_URL is not set: events stay queued until it is");
let lastPrune = 0;

while (!stopping) {
  try {
    if (url) {
      const r = await deliverBatch(pool, { url, secret });
      if (r.due > 0) log("webhooks", r);
    }
    if (Date.now() - lastPrune > 600_000) {
      lastPrune = Date.now();
      await pool.query("DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours'");
    }
    writeFileSync(HEARTBEAT, String(Date.now())); // only when the database answered
  } catch (err) {
    log("worker error", { error: String(err) }); // the database may be starting: try again
  }
  await sleep(2000);
}
await pool.end();
