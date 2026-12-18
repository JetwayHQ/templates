import express from "express";
import { createClient } from "redis";

const port = Number(process.env.PORT ?? 3000);

// REDIS_URL is set by Jetway when a Redis/Valkey database is attached.
const redis = createClient({ url: process.env.REDIS_URL });
redis.on("error", (err) => console.error("redis:", err.message));
await redis.connect();

const app = express();
// Requests reach the app through Jetway's proxy: trust one hop for req.ip.
// Raise this if you put another proxy (e.g. a CDN) in front.
app.set("trust proxy", 1);

// A page-view counter shared by every instance of the service.
app.get("/", async (req, res) => {
  const hits = await redis.incr("hits");
  res.json({ message: "Hello from Express and Redis", hits });
});

// Fixed-window rate limit: LIMIT requests per WINDOW seconds per client IP.
const LIMIT = 10;
const WINDOW = 60;

async function rateLimit(req, res, next) {
  const key = `ratelimit:${req.ip}:${Math.floor(Date.now() / 1000 / WINDOW)}`;
  const [count] = await redis.multi().incr(key).expire(key, WINDOW).exec();
  res.set("RateLimit-Limit", String(LIMIT));
  res.set("RateLimit-Remaining", String(Math.max(0, LIMIT - count)));
  if (count > LIMIT) {
    res.set("Retry-After", String(WINDOW));
    return res.status(429).json({ error: "Too many requests, try again in a minute" });
  }
  next();
}

app.get("/api/limited", rateLimit, (req, res) => {
  res.json({ ok: true, ip: req.ip });
});

// Jetway's health check: 200 while the app can reach Redis.
app.get("/health", async (req, res) => {
  try {
    await redis.ping();
    res.json({ status: "ok" });
  } catch {
    res.status(503).json({ status: "redis unreachable" });
  }
});

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`listening on 0.0.0.0:${port}`);
});

// Jetway sends SIGTERM before stopping an instance: finish in-flight requests.
process.on("SIGTERM", () => {
  server.close(async () => {
    await redis.quit();
    process.exit(0);
  });
});
