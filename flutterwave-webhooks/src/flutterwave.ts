import { timingSafeEqual } from "node:crypto";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface VerifiedTransaction {
  id: number;
  tx_ref: string;
  status: string; // "successful" | "failed" | ...
  amount: number; // major units (NGN 100.5), as Flutterwave sends it
  currency: string;
}

/** Flutterwave does not sign the body. You choose a "secret hash" in the dashboard
 *  and it sends it back, unchanged, in the `verif-hash` header. */
export function hashValid(header: string | undefined, secretHash: string): boolean {
  if (!header || !secretHash) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secretHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const toMinor = (major: number) => Math.round(major * 100);

export class FlutterwaveError extends Error {}

export class Flutterwave {
  private key: string;
  private fetch: FetchLike;
  private base: string;

  constructor(cfg: { secretKey: string; fetch?: FetchLike; baseUrl?: string }) {
    this.key = cfg.secretKey;
    this.fetch = cfg.fetch ?? fetch;
    this.base = cfg.baseUrl ?? "https://api.flutterwave.com/v3";
  }

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetch(this.base + path, {
      ...init,
      headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: string; message?: string; data?: T };
    if (!res.ok || body.status !== "success" || !body.data) {
      throw new FlutterwaveError(body.message ?? `Flutterwave answered ${res.status}`);
    }
    return body.data;
  }

  /** amount is in major units (NGN 100.50 = 100.5). Returns the hosted payment link. */
  async initialize(input: { txRef: string; amount: number; currency: string; email: string; redirectUrl: string }) {
    const data = await this.call<{ link: string }>("/payments", {
      method: "POST",
      body: JSON.stringify({
        tx_ref: input.txRef,
        amount: input.amount,
        currency: input.currency,
        redirect_url: input.redirectUrl,
        customer: { email: input.email },
      }),
    });
    return data.link;
  }

  /** Verify by Flutterwave's transaction id (the `id` in the webhook, or `transaction_id` on the redirect). */
  verify(id: number | string) {
    return this.call<VerifiedTransaction>(`/transactions/${encodeURIComponent(String(id))}/verify`);
  }
}
