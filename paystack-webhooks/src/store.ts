import type pg from "pg";

export interface Payment {
  reference: string;
  email: string;
  amount: number; // kobo
  currency: string;
  status: "pending" | "success" | "failed";
  paid_at: string | null;
}

export interface ChargeEvent {
  key: string; // idempotency key
  type: string;
  reference: string;
  email: string;
  amount: number;
  currency: string;
  payload: unknown;
}

export interface Store {
  createPayment(p: { reference: string; email: string; amount: number; currency: string }): Promise<void>;
  getPayment(reference: string): Promise<Payment | null>;
  /** Marks a payment paid (verify endpoint). Returns the payment, or null if unknown. */
  markPaid(reference: string, amount: number): Promise<Payment | null>;
  /** Records the event and applies a successful charge in ONE transaction.
   *  Returns false when the event was already recorded: nothing is applied twice. */
  applyChargeSuccess(e: ChargeEvent): Promise<boolean>;
  /** Records an event we do not act on. Returns false for a duplicate. */
  recordEvent(key: string, type: string, payload: unknown): Promise<boolean>;
  ping(): Promise<void>;
}

const COLS = "reference, email, amount::int8 AS amount, currency, status, paid_at";
const toPayment = (r: Record<string, unknown>): Payment => ({
  ...(r as unknown as Payment),
  amount: Number(r.amount),
  paid_at: r.paid_at ? new Date(r.paid_at as string | Date).toISOString() : null,
});

export class PgStore implements Store {
  private pool: pg.Pool;
  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

  async ping() {
    await this.pool.query("SELECT 1");
  }

  async createPayment(p: { reference: string; email: string; amount: number; currency: string }) {
    await this.pool.query("INSERT INTO payments (reference, email, amount, currency) VALUES ($1, $2, $3, $4)", [
      p.reference, p.email, p.amount, p.currency,
    ]);
  }

  async getPayment(reference: string) {
    const { rows } = await this.pool.query(`SELECT ${COLS} FROM payments WHERE reference = $1`, [reference]);
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async markPaid(reference: string, amount: number) {
    const { rows } = await this.pool.query(
      `UPDATE payments SET status = 'success', paid_at = COALESCE(paid_at, now())
        WHERE reference = $1 AND amount = $2 RETURNING ${COLS}`,
      [reference, amount],
    );
    return rows[0] ? toPayment(rows[0]) : null;
  }

  async recordEvent(key: string, type: string, payload: unknown) {
    const res = await this.pool.query(
      "INSERT INTO webhook_events (event_key, event_type, payload) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [key, type, JSON.stringify(payload)],
    );
    return res.rowCount === 1;
  }

  async applyChargeSuccess(e: ChargeEvent) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const ins = await client.query(
        "INSERT INTO webhook_events (event_key, event_type, payload) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [e.key, e.type, JSON.stringify(e.payload)],
      );
      if (ins.rowCount !== 1) {
        await client.query("ROLLBACK");
        return false;
      }
      // A payment started elsewhere (e.g. a payment page) has no row yet: create it.
      await client.query(
        `INSERT INTO payments (reference, email, amount, currency, status, paid_at)
         VALUES ($1, $2, $3, $4, 'success', now())
         ON CONFLICT (reference) DO UPDATE
           SET status = 'success', paid_at = COALESCE(payments.paid_at, now())
           WHERE payments.amount = EXCLUDED.amount`,
        [e.reference, e.email, e.amount, e.currency],
      );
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
  async createPayment(p: { reference: string; email: string; amount: number; currency: string }) {
    if (this.payments.has(p.reference)) throw new Error("duplicate reference");
    this.payments.set(p.reference, { ...p, status: "pending", paid_at: null });
  }
  async getPayment(reference: string) {
    return this.payments.get(reference) ?? null;
  }
  async markPaid(reference: string, amount: number) {
    const p = this.payments.get(reference);
    if (!p || p.amount !== amount) return null;
    p.status = "success";
    p.paid_at ??= new Date().toISOString();
    return p;
  }
  async recordEvent(key: string, _type: string, payload: unknown) {
    if (this.events.has(key)) return false;
    this.events.set(key, payload);
    return true;
  }
  async applyChargeSuccess(e: ChargeEvent) {
    if (!(await this.recordEvent(e.key, e.type, e.payload))) return false;
    const p = this.payments.get(e.reference);
    if (!p) {
      this.payments.set(e.reference, { reference: e.reference, email: e.email, amount: e.amount, currency: e.currency, status: "success", paid_at: new Date().toISOString() });
    } else if (p.amount === e.amount) {
      p.status = "success";
      p.paid_at ??= new Date().toISOString();
    }
    return true;
  }
}
