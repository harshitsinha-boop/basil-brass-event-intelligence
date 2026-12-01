import { simpleParser } from "mailparser";
import { getConfig } from "../config/env";
import { fromB64url, gmailFetch } from "./gmail-api";
import { extractEventIdFromSubject, isBounce, parseReplyToken } from "./inbound";

export interface InboundEmail {
  messageId: string | null;
  from: string;
  to: string[];
  subject: string;
  text: string;
  html?: string;
}

/** Only mail that belongs to us is touched: tagged subject, plus-address token, or a bounce notice. Everything else stays unread. */
export function isRelevant(m: Pick<InboundEmail, "from" | "to" | "subject">): boolean {
  return !!extractEventIdFromSubject(m.subject) || m.to.some((t) => !!parseReplyToken(t)) || isBounce(m.from);
}

export interface InboxHandle {
  emails: (InboundEmail & { uid: string })[];
  markSeen(ids: string[]): Promise<void>;
  close(): Promise<void>;
}

interface MsgMeta { id: string; payload?: { headers?: { name: string; value: string }[] } }
const header = (m: MsgMeta, n: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? "";
const addrs = (v: string) => (v.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((x) => x.toLowerCase());

/** Reads unread inbox mail from the last 14 days through the Gmail API. Headers first; full bodies only for relevant mail. */
export async function openInbox(): Promise<InboxHandle> {
  const cfg = getConfig();
  if (!cfg.gmail.configured) throw new Error("Gmail is not configured");
  const list = await gmailFetch<{ messages?: { id: string }[] }>("messages?labelIds=INBOX&labelIds=UNREAD&maxResults=100"); // label listing is immediate; q= search lags new mail
  const emails: InboxHandle["emails"] = [];
  for (const { id } of list.messages ?? []) {
    const meta = await gmailFetch<MsgMeta>(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`);
    const from = addrs(header(meta, "from"))[0] ?? header(meta, "from");
    const head = { from: header(meta, "from"), to: [...addrs(header(meta, "to")), ...addrs(header(meta, "cc"))], subject: header(meta, "subject") };
    if (from.toLowerCase() === cfg.gmail.user.toLowerCase() && !isBounce(head.from)) continue; // our own copies
    if (!isRelevant(head)) continue;
    const full = await gmailFetch<{ raw: string }>(`messages/${id}?format=raw`);
    const p = await simpleParser(fromB64url(full.raw));
    emails.push({ uid: id, messageId: p.messageId ?? null, from: head.from, to: head.to, subject: head.subject, text: p.text ?? "", html: typeof p.html === "string" ? p.html : undefined });
  }
  return {
    emails,
    async markSeen(ids) {
      for (const id of ids) await gmailFetch(`messages/${id}/modify`, { method: "POST", body: { removeLabelIds: ["UNREAD"] } });
    },
    async close() { /* stateless HTTP */ },
  };
}
