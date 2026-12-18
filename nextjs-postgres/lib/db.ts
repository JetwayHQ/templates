import { Pool } from "pg";

// One pool per server process. DATABASE_URL is set by Jetway at runtime
// (it is not available during `next build`, so nothing here runs at build time).
const globalForPool = globalThis as unknown as { pool?: Pool };

export function db(): Pool {
  if (!globalForPool.pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is not set");
    }
    globalForPool.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
    });
  }
  return globalForPool.pool;
}
