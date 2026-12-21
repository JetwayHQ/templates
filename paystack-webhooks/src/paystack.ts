import { createHmac, timingSafeEqual } from "node:crypto";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface PaystackConfig {
  secretKey: string;
  fetch?: FetchLike;
  baseUrl?: string;
}

export interface InitializedTransaction {
  authorization_url: string;
  access_code: string;
  reference: string;
}

export interface VerifiedTransaction {
  id: number;
  status: string; // "success" | "failed" | "abandoned" | ...
  reference: string;
  amount: number; // kobo
  currency: string;
}

/** Paystack signs the raw request body with HMAC-SHA512 using your secret key and
 *  sends the hex digest in `x-paystack-signature`. */
export function signatureValid(rawBody: Buffer, header: string | undefined, secretKey: string): boolean {
  if (!header || !secretKey) return false;
  const expected = createHmac("sha512", secretKey).update(rawBody).digest();
  const given = Buffer.from(header, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export class PaystackError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export class Paystack {
  private key: string;
  private fetch: FetchLike;
  private base: string;

  constructor(cfg: PaystackConfig) {
    this.key = cfg.secretKey;
    this.fetch = cfg.fetch ?? fetch;
    this.base = cfg.baseUrl ?? "https://api.paystack.co";
  }

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetch(this.base + path, {
      ...init,
      headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
    if (!res.ok || !body.status || !body.data) {
      throw new PaystackError(body.message ?? `Paystack answered ${res.status}`, res.status);
    }
    return body.data;
  }

  /** amount is in kobo. */
  initialize(input: { email: string; amount: number; reference: string; callbackUrl?: string }) {
    return this.call<InitializedTransaction>("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: input.email,
        amount: input.amount,
        reference: input.reference,
        callback_url: input.callbackUrl,
      }),
    });
  }

  verify(reference: string) {
    return this.call<VerifiedTransaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
  }
}
