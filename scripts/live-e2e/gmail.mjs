// Tiny Gmail helper for the e2e harness (reads credentials from .env.local; never prints them).
process.loadEnvFile(new URL("../../.env.local", import.meta.url).pathname);
let tok = null, exp = 0;
export async function token() {
  if (tok && Date.now() < exp - 60000) return tok;
  const r = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GMAIL_CLIENT_ID, client_secret: process.env.GMAIL_CLIENT_SECRET, refresh_token: process.env.GMAIL_REFRESH_TOKEN, grant_type: "refresh_token" }) })).json();
  tok = r.access_token; exp = Date.now() + r.expires_in * 1000; return tok;
}
export const ME = process.env.GMAIL_USER;
export const g = async (p, init = {}) => (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${p}`, { ...init, headers: { Authorization: `Bearer ${await token()}`, ...(init.body ? { "content-type": "application/json" } : {}) } })).json();
const b64 = (s) => Buffer.from(s).toString("base64url");
export async function sendAs(from, to, subject, text) {
  const raw = `From: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}`;
  return g("messages/send", { method: "POST", body: JSON.stringify({ raw: b64(raw) }) });
}
export async function headers(id) {
  const m = await g(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`);
  return { id, labels: m.labelIds || [], at: new Date(+m.internalDate).toISOString(), ...Object.fromEntries((m.payload?.headers || []).map((h) => [h.name.toLowerCase(), h.value])) };
}
export async function search(q, max = 200) {
  const out = []; let pageToken = "";
  do { const r = await g(`messages?q=${encodeURIComponent(q)}&maxResults=100${pageToken ? "&pageToken=" + pageToken : ""}`); out.push(...(r.messages || [])); pageToken = r.nextPageToken || ""; } while (pageToken && out.length < max);
  return out;
}
export async function bodyText(id) {
  const m = await g(`messages/${id}?format=full`);
  const find = (p) => p.mimeType === "text/plain" && p.body?.data ? p : (p.parts || []).map(find).find(Boolean);
  const part = find(m.payload) || m.payload;
  return Buffer.from(part.body?.data || "", "base64url").toString();
}
