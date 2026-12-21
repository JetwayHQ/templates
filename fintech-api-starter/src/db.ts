import pg from "pg";

// Money is bigint (kobo) in Postgres; amounts here stay far below 2^53, so read int8 as a number.
pg.types.setTypeParser(20, (v) => Number(v));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A new container may not reach the database for its first moments (the network
 *  is still being set up for it, or the database is restarting): try for half a minute. */
export async function connectClient(url: string | undefined): Promise<pg.Client> {
  if (!url) throw new Error("DATABASE_URL is not set");
  const end = Date.now() + 30_000;
  for (;;) {
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
      return client;
    } catch (err) {
      await client.end().catch(() => {});
      if (Date.now() > end) throw err;
      await sleep(1000);
    }
  }
}

/** The pool does not connect until the first query, so the app starts without
 *  the database and /health reports it. */
export function createPool(url: string | undefined): pg.Pool {
  if (!url) throw new Error("DATABASE_URL is not set");
  return new pg.Pool({ connectionString: url, max: 10 });
}
