import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { KV } from "./kv.ts";
import type { Termii } from "./termii.ts";

const TTL = 300; // a code lives 5 minutes
const MAX_SENDS = 3; // per phone, per 10 minutes: SMS costs money
const MAX_TRIES = 5; // wrong guesses per code

const digest = (phone: string, code: string) => createHash("sha256").update(`${phone}:${code}`).digest("hex");

export const validPhone = (p: unknown): p is string => typeof p === "string" && /^234\d{10}$/.test(p);

export type SendResult = "sent" | "rate_limited";

export async function sendOtp(kv: KV, termii: Termii, phone: string): Promise<SendResult> {
  if ((await kv.incr(`otp:sends:${phone}`, 600)) > MAX_SENDS) return "rate_limited";
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // Only a hash is kept, never the code itself.
  await kv.set(`otp:code:${phone}`, digest(phone, code), TTL);
  await kv.del(`otp:tries:${phone}`);
  await termii.sendSms(phone, `Your verification code is ${code}. It expires in 5 minutes.`);
  return "sent";
}

export type VerifyResult = "ok" | "invalid" | "expired" | "too_many_attempts";

export async function verifyOtp(kv: KV, phone: string, code: string): Promise<VerifyResult> {
  const stored = await kv.get(`otp:code:${phone}`);
  if (!stored) return "expired";
  if ((await kv.incr(`otp:tries:${phone}`, TTL)) > MAX_TRIES) {
    await kv.del(`otp:code:${phone}`);
    return "too_many_attempts";
  }
  const a = Buffer.from(stored);
  const b = Buffer.from(digest(phone, code));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return "invalid";
  await kv.del(`otp:code:${phone}`); // single use
  await kv.del(`otp:tries:${phone}`);
  return "ok";
}
