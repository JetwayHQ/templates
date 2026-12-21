import type pg from "pg";

export interface Payment {
  tx_ref: string;
  email: string;
  amount: number; // minor units
  currency: string;
  status: "pending" | "success";
  flw_id: number | null;
  paid_at: string | null;
}

export interface Paid {
  txRef: string;
  amount: number;
  currency: string;
  flwId: number;
}

export interface Store {
  createPayment(p: { tx_ref: string; email: string; amount: number; currency: string }): Promise<void>;
  getPayment(txRef: string): Promise<Payment | null>;
  /** Marks a payment paid if amount and currency match. Null when unknown or mismatched. */
  markPaid(p: Paid): Promise<Payment | null>;
  /** Records the event; if `pay` is given, also marks that payment paid, in ONE transaction.
   *  Returns false when the event was already recorded: nothing is applied twice. */
  recordEvent(key: string, type: string, payload: unknown, pay?: Paid): Promise<boolean>;
  ping(): Promise<void>;
}

const COLS = "tx_ref, email, amount::int8 AS amount, currency, status, flw_id::int8 AS flw_id, paid_at";
const toPayment = (r: Record<string, unknown>): Payment => ({
  ...(r as unknown as Payment),
  amount: Number(r.amount),
  flw_id: r.flw_id == null ? null : Number(r.flw_id),
  paid_at: r.paid_at ? new Date(r.paid_at as string | Date).toISOString() : null,
});

const MARK_PAID = `UPDATE payments SET status = 'success', flw_id = COALESCE(flw_id, $4), paid_at = COALESCE(paid_at, now())
                    WHERE tx_ref = $1 AND amount = $2 AND currency = $3 RETURNING ${COLS}`;
const args = (p: Paid) => [p.txRef, p.amount, p.currency, p.flwId];

export class PgStore implements Store {
  private pool: pg.Pool;
  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

  async ping() {
    await this.pool.query("SELECT 1");
  }

  async createPayment(p: { tx_ref: string; email: string; amount: number; currency: string }) {
    await this.pool.query("INSERT INTO payments (tx_ref, email, amount, currency) VALUES ($1, $2, $3, $4)", [
      p.tx_ref, p.email, p.amount, p.currency,
    ]);
  }

  async getPayment(txRef: string) {
    const { rows } = await this.pool.query(`SELECT ${COLS} FROM payments WHERE tx_ref = $1`, [txRef]);
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async markPaid(p: Paid) {
    const { rows } = await this.pool.query(MARK_PAID, args(p));
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async recordEvent(key: string, type: string, payload: unknown, pay?: Paid) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const ins = await client.query(
        "INSERT INTO webhook_events (event_key, event_type, payload) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [key, type, JSON.stringify(payload)],
      );
      if (ins.rowCount !== 1) {
        await client.query("ROLLBACK");
        return false;
      }
      if (pay) await client.query(MARK_PAID, args(pay));
      await client.query("COMMIT");
      return true;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}

/** Same behaviour in memory: used by the offline tests. */
export class MemoryStore implements Store {
  payments = new Map<string, Payment>();
  events = new Map<string, unknown>();

  async ping() {}
  async createPayment(p: { tx_ref: string; email: string; amount: number; currency: string }) {
    if (this.payments.has(p.tx_ref)) throw new Error("duplicate tx_ref");
    this.payments.set(p.tx_ref, { ...p, status: "pending", flw_id: null, paid_at: null });
  }
  async getPayment(txRef: string) {
    return this.payments.get(txRef) ?? null;
  }
  async markPaid(p: Paid) {
    const row = this.payments.get(p.txRef);
    if (!row || row.amount !== p.amount || row.currency !== p.currency) return null;
    row.status = "success";
    row.flw_id ??= p.flwId;
    row.paid_at ??= new Date().toISOString();
    return row;
  }
  async recordEvent(key: string, _type: string, payload: unknown, pay?: Paid) {
    if (this.events.has(key)) return false;
    this.events.set(key, payload);
    if (pay) await this.markPaid(pay);
    return true;
  }
}
