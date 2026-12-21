import { createPool } from "./db.ts";
import { createApp } from "./app.ts";
import { PgIdemStore } from "./idempotency.ts";
import { redisKV } from "./kv.ts";
import { log } from "./log.ts";
import { Termii } from "./termii.ts";

const pool = createPool(process.env.DATABASE_URL);
const app = createApp({
  pool,
  kv: redisKV(process.env.REDIS_URL),
  idem: new PgIdemStore(pool),
  apiKey: process.env.API_KEY,
  termii: process.env.TERMII_API_KEY
    ? new Termii({ apiKey: process.env.TERMII_API_KEY, senderId: process.env.TERMII_SENDER_ID })
    : undefined,
});
if (!process.env.API_KEY) log("API_KEY is not set: every /v1 request will be refused");
if (!process.env.TERMII_API_KEY) log("TERMII_API_KEY is not set: OTP routes are disabled");

const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, "0.0.0.0", () => log("listening", { port }));

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => server.close(() => pool.end().finally(() => process.exit(0))));
}
