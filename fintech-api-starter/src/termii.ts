export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Sends SMS through Termii (https://developers.termii.com). Optional: without
 *  TERMII_API_KEY the OTP routes answer 503 and the rest of the API works. */
export class Termii {
  private apiKey: string;
  private senderId: string;
  private fetch: FetchLike;
  private base: string;

  constructor(cfg: { apiKey: string; senderId?: string; fetch?: FetchLike; baseUrl?: string }) {
    this.apiKey = cfg.apiKey;
    this.senderId = cfg.senderId || "N-Alert";
    this.fetch = cfg.fetch ?? fetch;
    this.base = cfg.baseUrl ?? "https://api.ng.termii.com";
  }

  /** `to` in international format without +, e.g. 2348012345678. */
  async sendSms(to: string, text: string) {
    const res = await this.fetch(`${this.base}/api/sms/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api_key: this.apiKey, to, from: this.senderId, sms: text, type: "plain", channel: "dnd" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Termii answered ${res.status}`);
  }
}
