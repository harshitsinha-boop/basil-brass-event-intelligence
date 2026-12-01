import { getConfig } from "../config/env";

/** Minimal Gmail API client (OAuth2 refresh-token flow). No Google SDK: plain fetch, easy to mock and audit. */
let token: { value: string; exp: number } | null = null;
export const __resetGmailAuthForTests = () => { token = null; };

export class GmailApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
  get permanent() { return this.status >= 400 && this.status < 500 && this.status !== 429 && this.status !== 408; }
}

export async function getAccessToken(force = false): Promise<string> {
  if (!force && token && token.exp - 60_000 > Date.now()) return token.value;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_CLIENT_ID ?? "", client_secret: process.env.GMAIL_CLIENT_SECRET ?? "",
      refresh_token: process.env.GMAIL_REFRESH_TOKEN ?? "", grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    let reason = "";
    try { reason = ((await res.json()) as { error?: string }).error ?? ""; } catch { /* ignore */ }
    throw new GmailApiError(`Google rejected the OAuth credentials (${res.status}${reason ? ` ${reason}` : ""}). Re-run npm run gmail:auth.`, res.status);
  }
  const j = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return token.value;
}

/** Authorised request with one token refresh on 401 and backoff on 429/5xx. */
export async function gmailFetch<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!getConfig().gmail.configured) throw new GmailApiError("Gmail is not configured", 0);
  let last: GmailApiError = new GmailApiError("Gmail request failed", 0);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
        method: init.method ?? "GET",
        headers: { Authorization: `Bearer ${await getAccessToken()}`, ...(init.body ? { "content-type": "application/json" } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 401) { await getAccessToken(true); last = new GmailApiError("Gmail returned 401", 401); continue; }
      let detail = "";
      try { detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ""; } catch { /* ignore */ }
      last = new GmailApiError(`Gmail API ${res.status}${detail ? `: ${detail}` : ""}`.slice(0, 300), res.status);
      if (last.permanent) throw last;
    } catch (e) {
      if (e instanceof GmailApiError && e.permanent) throw e;
      last = e instanceof GmailApiError ? e : new GmailApiError(e instanceof Error ? e.message : String(e), 0);
    }
    await new Promise((r) => setTimeout(r, process.env.VITEST ? 1 : 500 * 2 ** attempt));
  }
  throw last;
}

export const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromB64url = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
