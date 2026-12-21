import type pg from "pg";

export const CASH_ACCOUNT = "00000000-0000-0000-0000-000000000001";

export class LedgerError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}

export interface Account {
  id: string;
  name: string;
  currency: string;
  kind: "wallet" | "system";
  balance: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const isAmount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

// A wallet is credit-normal (money we owe the customer); the cash account is debit-normal.
const BALANCE = `COALESCE(SUM(CASE WHEN (a.kind = 'wallet') = (l.direction = 'credit') THEN l.amount ELSE -l.amount END), 0)::int8`;

export async function getAccount(db: pg.Pool | pg.PoolClient, id: string): Promise<Account | null> {
  const { rows } = await db.query(
    `SELECT a.id, a.name, a.currency, a.kind, ${BALANCE} AS balance
       FROM accounts a LEFT JOIN ledger_lines l ON l.account_id = a.id
      WHERE a.id = $1 GROUP BY a.id`,
    [id],
  );
  return rows[0] ?? null;
}

export async function createWallet(pool: pg.Pool, name: string, currency = "NGN"): Promise<Account> {
  const { rows } = await pool.query(
    "INSERT INTO accounts (name, currency, kind) VALUES ($1, $2, 'wallet') RETURNING id, name, currency, kind, 0::int8 AS balance",
    [name, currency],
  );
  return rows[0];
}

interface Line {
  account: string;
  direction: "debit" | "credit";
  amount: number;
}

/** Inserts one journal entry and its lines, plus the outbox event, inside the caller's transaction. */
async function post(client: pg.PoolClient, description: string, lines: Line[], event: { type: string; data: Record<string, unknown> }) {
  const { rows } = await client.query("INSERT INTO journal_entries (description) VALUES ($1) RETURNING id", [description]);
  const entryId: string = rows[0].id;
  for (const l of lines) {
    await client.query("INSERT INTO ledger_lines (entry_id, account_id, direction, amount) VALUES ($1, $2, $3, $4)", [
      entryId, l.account, l.direction, l.amount,
    ]);
  }
  await client.query("INSERT INTO webhook_deliveries (event_type, payload) VALUES ($1, $2)", [
    event.type,
    JSON.stringify({ type: event.type, data: { entry_id: entryId, ...event.data } }),
  ]);
  return entryId;
}

async function inTx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT"); // the balanced-entry check runs here
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Money in from outside (a bank transfer, a card payment): debit cash, credit the wallet. */
export function deposit(pool: pg.Pool, to: string, amount: number) {
  return inTx(pool, async (c) => {
    const { rows } = await c.query("SELECT currency, kind FROM accounts WHERE id = $1", [to]);
    if (!rows[0] || rows[0].kind !== "wallet") throw new LedgerError("unknown wallet", 404);
    const entry = await post(
      c, "deposit",
      [{ account: CASH_ACCOUNT, direction: "debit", amount }, { account: to, direction: "credit", amount }],
      { type: "deposit.completed", data: { to, amount, currency: rows[0].currency } },
    );
    return { entry_id: entry };
  });
}

/** Moves money between two wallets. The paying wallet is locked while its balance is checked,
 *  so two concurrent transfers cannot both spend the same money. */
export function transfer(pool: pg.Pool, from: string, to: string, amount: number, description = "transfer") {
  if (from === to) throw new LedgerError("from and to must differ", 400);
  return inTx(pool, async (c) => {
    const { rows } = await c.query("SELECT id, currency, kind FROM accounts WHERE id = ANY($1) ORDER BY id FOR UPDATE", [[from, to]]);
    const a = rows.find((r) => r.id === from);
    const b = rows.find((r) => r.id === to);
    if (!a || !b || a.kind !== "wallet" || b.kind !== "wallet") throw new LedgerError("unknown wallet", 404);
    if (a.currency !== b.currency) throw new LedgerError("currency mismatch");
    const bal = await getAccount(c, from);
    if (bal!.balance < amount) throw new LedgerError("insufficient funds");
    const entry = await post(
      c, description,
      [{ account: from, direction: "debit", amount }, { account: to, direction: "credit", amount }],
      { type: "transfer.completed", data: { from, to, amount, currency: a.currency } },
    );
    return { entry_id: entry };
  });
}

export async function listEntries(pool: pg.Pool, account: string, limit = 50) {
  const { rows } = await pool.query(
    `SELECT e.id AS entry_id, e.description, e.created_at, l.direction, l.amount
       FROM ledger_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE l.account_id = $1 ORDER BY l.id DESC LIMIT $2`,
    [account, limit],
  );
  return rows;
}
