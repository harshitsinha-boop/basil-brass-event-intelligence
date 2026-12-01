/** Helpers for turning a raw inbound email into (eventId, sender, clean reply text). Pure & testable. */

export function extractEventIdFromSubject(subject: string): string | null {
  const m = subject.match(/\[([A-Za-z0-9][A-Za-z0-9_.-]{0,39})\]/);
  return m ? m[1] : null;
}

/** Reply-to token (Gmail plus-addressing): you+EV-01.G001@gmail.com → { eventId: "EV-01", guestId: "G001" } (guest id = text after the last dot). */
export function parseReplyToken(address: string): { eventId: string; guestId?: string } | null {
  const m = address.match(/\+([^@\s>]+)@/);
  if (!m) return null;
  const token = m[1];
  const i = token.lastIndexOf(".");
  return i > 0 ? { eventId: token.slice(0, i), guestId: token.slice(i + 1) } : { eventId: token };
}

export function parseSender(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

/** Strips quoted history so only the guest's new words reach the interpreter. Handles Gmail's wrapped "On … wrote:" line. */
export function stripQuotedReply(text: string): string {
  let t = text.replace(/\r\n/g, "\n").replace(/[\u202f\u00a0]/g, " ");
  const cuts = [
    t.search(/^[ \t]*On\s[\s\S]{5,400}?\swrote:/m), // Gmail / Apple Mail (may wrap over two lines)
    t.search(/^[ \t]*-{2,}\s*Original Message\s*-{2,}/im),
    t.search(/^[ \t]*-{2,}\s*Forwarded message\s*-{2,}/im),
    t.search(/^[ \t]*From:\s.+@[^\n]+\n(?:[ \t]*(?:Sent|Date|To|Subject):)/im), // Outlook
  ].filter((i) => i >= 0);
  if (cuts.length) t = t.slice(0, Math.min(...cuts));
  return t.split("\n").filter((l) => !/^\s*>/.test(l)).join("\n").trim();
}

export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ").trim();
}

export const isBounce = (from: string) => /mailer-daemon|postmaster/i.test(from);
/** Addresses mentioned in a delivery-failure notice (the recipient that bounced). */
export function bouncedRecipients(text: string): string[] {
  return Array.from(new Set((text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((x) => x.toLowerCase())));
}
