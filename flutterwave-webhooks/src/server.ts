import { createPool } from "./db.ts";
import { createApp } from "./app.ts";
import { PgStore } from "./store.ts";

const pool = createPool(process.env.DATABASE_URL);
const app = createApp({
  store: new PgStore(pool),
  secretKey: process.env.FLW_SECRET_KEY || undefined,
  secretHash: process.env.FLW_SECRET_HASH || undefined,
});

const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, "0.0.0.0", () => console.log(JSON.stringify({ msg: "listening", port })));

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => server.close(() => pool.end().finally(() => process.exit(0))));
}
