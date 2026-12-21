import { createClient } from "redis";

/** The little Redis surface the app uses (OTP codes, rate limits). */
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Increments, and sets the TTL when the key is new. Returns the new count. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  del(key: string): Promise<void>;
  ping(): Promise<void>;
}

export function redisKV(url: string | undefined): KV {
  if (!url) throw new Error("REDIS_URL is not set");
  // Reconnects every second forever, so the app starts before Redis is reachable.
  const client = createClient({ url, socket: { reconnectStrategy: () => 1000 } });
  client.on("error", () => {}); // surfaced through ping() and failed commands
  void client.connect();
  return {
    get: (k) => client.get(k),
    set: async (k, v, ttl) => void (await client.set(k, v, { EX: ttl })),
    incr: async (k, ttl) => {
      const n = await client.incr(k);
      if (n === 1) await client.expire(k, ttl);
      return n;
    },
    del: async (k) => void (await client.del(k)),
    ping: async () => void (await client.ping()),
  };
}

export class MemoryKV implements KV {
  private m = new Map<string, { v: string; exp: number }>();
  private live(k: string) {
    const e = this.m.get(k);
    if (e && e.exp < Date.now()) this.m.delete(k);
    return this.m.get(k);
  }
  async get(k: string) {
    return this.live(k)?.v ?? null;
  }
  async set(k: string, v: string, ttl: number) {
    this.m.set(k, { v, exp: Date.now() + ttl * 1000 });
  }
  async incr(k: string, ttl: number) {
    const cur = this.live(k);
    const n = Number(cur?.v ?? 0) + 1;
    this.m.set(k, { v: String(n), exp: cur?.exp ?? Date.now() + ttl * 1000 });
    return n;
  }
  async del(k: string) {
    this.m.delete(k);
  }
  async ping() {}
}
