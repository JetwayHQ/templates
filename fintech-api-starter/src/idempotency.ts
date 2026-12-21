import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";

export type Begin = { state: "new" } | { state: "replay"; status: number; body: unknown } | { state: "busy" } | { state: "mismatch" };

export interface IdemStore {
  begin(key: string, hash: string): Promise<Begin>;
  complete(key: string, status: number, body: unknown): Promise<void>;
  abort(key: string): Promise<void>;
}

// A request that crashed mid-way leaves its key "processing"; after this long a retry may take it over.
const LOCK_SECONDS = 60;

export class PgIdemStore implements IdemStore {
  private pool: pg.Pool;
  constructor(pool: pg.Pool) {
    this.pool = pool;
  }
  async begin(key: string, hash: string): Promise<Begin> {
    const ins = await this.pool.query(
      `INSERT INTO idempotency_keys (key, request_hash) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET locked_at = now()
         WHERE idempotency_keys.status = 'processing'
           AND idempotency_keys.request_hash = EXCLUDED.request_hash
           AND idempotency_keys.locked_at < now() - make_interval(secs => $3)
       RETURNING key`,
      [key, hash, LOCK_SECONDS],
    );
    if (ins.rowCount === 1) return { state: "new" };
    const { rows } = await this.pool.query("SELECT request_hash, status, response_status, response_body FROM idempotency_keys WHERE key = $1", [key]);
    const r = rows[0];
    if (!r) return { state: "busy" }; // deleted in between: let the client retry
    if (r.request_hash !== hash) return { state: "mismatch" };
    return r.status === "done" ? { state: "replay", status: r.response_status, body: r.response_body } : { state: "busy" };
  }
  async complete(key: string, status: number, body: unknown) {
    await this.pool.query("UPDATE idempotency_keys SET status = 'done', response_status = $2, response_body = $3 WHERE key = $1", [
      key, status, JSON.stringify(body ?? null),
    ]);
  }
  async abort(key: string) {
    await this.pool.query("DELETE FROM idempotency_keys WHERE key = $1 AND status = 'processing'", [key]);
  }
}

export class MemoryIdemStore implements IdemStore {
  rows = new Map<string, { hash: string; done: boolean; status?: number; body?: unknown }>();
  async begin(key: string, hash: string): Promise<Begin> {
    const r = this.rows.get(key);
    if (!r) {
      this.rows.set(key, { hash, done: false });
      return { state: "new" };
    }
    if (r.hash !== hash) return { state: "mismatch" };
    return r.done ? { state: "replay", status: r.status!, body: r.body } : { state: "busy" };
  }
  async complete(key: string, status: number, body: unknown) {
    this.rows.set(key, { ...this.rows.get(key)!, done: true, status, body });
  }
  async abort(key: string) {
    if (!this.rows.get(key)?.done) this.rows.delete(key);
  }
}

/** Requires an `Idempotency-Key` header. The first request with a key runs and its response
 *  is stored; a retry with the same key and body gets the stored response and runs nothing.
 *  Same key with a different body is 422. Server errors are not stored, so they can be retried. */
export function idempotent(store: IdemStore) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.header("idempotency-key");
    if (!key || key.length > 200) {
      return void res.status(400).json({ error: "an Idempotency-Key header (max 200 characters) is required" });
    }
    const hash = createHash("sha256").update(`${req.method} ${req.path}\n${JSON.stringify(req.body ?? null)}`).digest("hex");
    const begun = await store.begin(key, hash);
    if (begun.state === "mismatch") return void res.status(422).json({ error: "this Idempotency-Key was used with a different request" });
    if (begun.state === "busy") return void res.status(409).json({ error: "a request with this Idempotency-Key is in progress" });
    if (begun.state === "replay") {
      res.set("idempotent-replayed", "true");
      return void res.status(begun.status).json(begun.body);
    }

    let finished = false;
    const send = res.json.bind(res);
    res.json = (body: unknown) => {
      finished = true;
      const save = res.statusCode >= 500 ? store.abort(key) : store.complete(key, res.statusCode, body);
      save.then(() => send(body), next);
      return res;
    };
    res.on("close", () => {
      if (!finished) void store.abort(key).catch(() => {});
    });
    next();
  };
}
