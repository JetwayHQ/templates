import { createHmac } from "node:crypto";
import type pg from "pg";
import { log } from "./log.ts";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export const MAX_ATTEMPTS = 8;

/** Seconds to wait after the nth failed attempt: 10, 20, 40 ... capped at an hour. */
export const backoffSeconds = (attempt: number) => Math.min(5 * 2 ** attempt, 3600);

/** The receiver should check this: HMAC-SHA256 of the raw body, hex, in `x-signature`. */
export const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");

/** Delivers due events once. Rows are locked with SKIP LOCKED, so several workers can run. */
export async function deliverBatch(pool: pg.Pool, opts: { url: string; secret: string; fetch?: FetchLike; limit?: number }) {
  const send = opts.fetch ?? fetch;
  const client = await pool.connect();
  let delivered = 0;
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT id, event_type, payload, attempts FROM webhook_deliveries
        WHERE status = 'pending' AND next_attempt_at <= now()
        ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [opts.limit ?? 10],
    );
    for (const row of rows) {
      const body = JSON.stringify(row.payload);
      let error: string | null = null;
      try {
        const res = await send(opts.url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-signature": sign(body, opts.secret), "x-event-id": String(row.id) },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) error = `receiver answered ${res.status}`;
      } catch (err) {
        error = String(err);
      }
      if (!error) {
        await client.query("UPDATE webhook_deliveries SET status = 'delivered', attempts = attempts + 1, last_error = NULL WHERE id = $1", [row.id]);
        delivered++;
      } else {
        const attempts = row.attempts + 1;
        const status = attempts >= MAX_ATTEMPTS ? "failed" : "pending";
        await client.query(
          "UPDATE webhook_deliveries SET status = $2, attempts = $3, last_error = $4, next_attempt_at = now() + make_interval(secs => $5) WHERE id = $1",
          [row.id, status, attempts, error, backoffSeconds(attempts)],
        );
        log("webhook delivery failed", { id: row.id, attempts, status, error });
      }
    }
    await client.query("COMMIT");
    return { due: rows.length, delivered };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
