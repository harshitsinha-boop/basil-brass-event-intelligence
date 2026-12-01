import { getConfig } from "../config/env";
import type { DeliveryStatus, EventState, OutboundMessage } from "../types";

export interface SendRequest {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
  replyTo?: string;
}
export interface SendResult {
  status: DeliveryStatus;
  providerId?: string;
  error?: string;
}
export interface Mailer {
  send(req: SendRequest): Promise<SendResult>;
}

/** Simulation mailer: nothing leaves the process; the engine's outbound log is the "virtual outbox". */
export class SimulatedMailer implements Mailer {
  async send(req: SendRequest): Promise<SendResult> {
    return { status: "simulated", providerId: `sim_${req.idempotencyKey}` };
  }
}

let lastSentAt = 0;

/** Sends through the Gmail API (users.messages.send) with OAuth. Spaces sends ~1/s; the API retries transient errors. */
export class GmailMailer implements Mailer {
  async send(req: SendRequest): Promise<SendResult> {
    const cfg = getConfig();
    if (!cfg.gmail.configured) return { status: "failed", error: "Gmail is not configured (GMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN)" };
    const wait = 1000 - (Date.now() - lastSentAt);
    if (wait > 0 && !process.env.VITEST) await new Promise((r) => setTimeout(r, wait));
    lastSentAt = Date.now();
    try {
      const { default: MailComposer } = await import("nodemailer/lib/mail-composer");
      const raw = await new Promise<Buffer>((resolve, reject) =>
        new MailComposer({
          from: `"${cfg.gmail.fromName}" <${cfg.gmail.user}>`, to: req.to, subject: req.subject, text: req.text, html: req.html,
          ...(req.replyTo ? { replyTo: req.replyTo } : {}), headers: { "X-BB-Idempotency-Key": req.idempotencyKey },
        }).compile().build((err, msg) => (err ? reject(err) : resolve(msg))),
      );
      const { gmailFetch, b64url } = await import("./gmail-api");
      const r = await gmailFetch<{ id: string }>("messages/send", { method: "POST", body: { raw: b64url(raw) } });
      return { status: "sent", providerId: r.id };
    } catch (e) {
      return { status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    }
  }
}

export function getMailer(mode: "LIVE" | "SIMULATION"): Mailer {
  return mode === "LIVE" ? new GmailMailer() : new SimulatedMailer();
}

/**
 * Reply-to token using Gmail plus-addressing: you+EV-01.G001@gmail.com still lands in your inbox, and tells us
 * which event/guest the reply belongs to without trusting the message body.
 */
export function replyToAddress(eventId: string, guestId?: string | null): string | undefined {
  const user = getConfig().gmail.user;
  const [local, domain] = user.split("@");
  if (!local || !domain) return undefined;
  return `${local}+${eventId}${guestId ? `.${guestId}` : ""}@${domain}`;
}

/**
 * Hard business guard: the platform talks to guests and the host only — never the caterer.
 * Any recipient that is not the event host or a rostered guest is refused.
 */
export class RecipientNotAllowedError extends Error {}
export function assertRecipientAllowed(state: Pick<EventState, "config" | "guests">, to: string): void {
  const t = to.trim().toLowerCase();
  const allowed = t === state.config.hostEmail.toLowerCase() || state.guests.some((g) => g.email.toLowerCase() === t);
  if (!allowed) throw new RecipientNotAllowedError(`Refusing to email ${to}: not the host or a rostered guest of ${state.config.eventId}.`);
}

export const isFailed = (m: OutboundMessage) => m.status === "failed" || m.status === "bounced";
