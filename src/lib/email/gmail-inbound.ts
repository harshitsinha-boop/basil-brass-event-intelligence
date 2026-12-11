import { simpleParser } from "mailparser";
import { getConfig } from "../config/env";
import { fromB64url, gmailFetch } from "./gmail-api";
import { extractEventIdFromSubject, isBounce, parseReplyToken } from "./inbound";

export interface InboundEmail {
  /** When Gmail actually received the message (internalDate). Used for the RSVP-window check and reply ordering — never the processing time. */
  receivedAt: string;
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

/** Ids of unread messages already judged irrelevant (newsletters, our own copies). Warm serverless instances reuse this. */
const irrelevant = new Set<string>();

interface MsgMeta { id: string; internalDate?: string; payload?: { headers?: { name: string; value: string }[] } }
const header = (m: MsgMeta, n: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? "";
const addrs = (v: string) => (v.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((x) => x.toLowerCase());

/** Reads unread inbox mail from the last 14 days through the Gmail API. Headers first; full bodies only for relevant mail. */
export async function openInbox(): Promise<InboxHandle> {
  const cfg = getConfig();
  if (!cfg.gmail.configured) throw new Error("Gmail is not configured");
  const list = await gmailFetch<{ messages?: { id: string }[] }>("messages?labelIds=INBOX&labelIds=UNREAD&maxResults=100"); // label listing is immediate; q= search lags new mail
  const emails: InboxHandle["emails"] = [];
  const ids = (list.messages ?? []).map((m) => m.id).filter((id) => !irrelevant.has(id)); // message headers never change: skip known-irrelevant mail
  const CONCURRENCY = 10;
  for (let i = 0; i < ids.length; i += CONCURRENCY) {
    const batch = await Promise.all(
      ids.slice(i, i + CONCURRENCY).map(async (id) => {
        const meta = await gmailFetch<MsgMeta>(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`);
        const from = addrs(header(meta, "from"))[0] ?? header(meta, "from");
        const head = { from: header(meta, "from"), to: [...addrs(header(meta, "to")), ...addrs(header(meta, "cc"))], subject: header(meta, "subject") };
        if ((from.toLowerCase() === cfg.gmail.user.toLowerCase() && !isBounce(head.from)) || !isRelevant(head)) {
          irrelevant.add(id);
          return null;
        }
        const full = await gmailFetch<{ raw: string }>(`messages/${id}?format=raw`);
        const p = await simpleParser(fromB64url(full.raw));
        return { uid: id, receivedAt: new Date(Number(meta.internalDate) || Date.now()).toISOString(), messageId: p.messageId ?? null, from: head.from, to: head.to, subject: head.subject, text: p.text ?? "", html: typeof p.html === "string" ? p.html : undefined };
      }),
    );
    for (const m of batch) if (m) emails.push(m);
  }
  emails.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)); // oldest first: Gmail lists newest first, which would invert 'reply order'
  return {
    emails,
    async markSeen(ids) {
      for (const id of ids) await gmailFetch(`messages/${id}/modify`, { method: "POST", body: { removeLabelIds: ["UNREAD"] } });
    },
    async close() { /* stateless HTTP */ },
  };
}
