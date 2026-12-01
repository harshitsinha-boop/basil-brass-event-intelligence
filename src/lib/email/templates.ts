import type { EventConfig, FinalReport, Guest } from "../types";

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const tag = (cfg: EventConfig) => `[${cfg.eventId}]`;

function layout(cfg: EventConfig, heading: string, paragraphs: string[], extraHtml = ""): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.6;color:#2b2b2b">${escapeHtml(p)}</p>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#f4f4f2;font-family:Inter,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #e6e6e1">
<tr><td style="padding:22px 28px;border-bottom:1px solid #eeeeea"><span style="letter-spacing:.18em;font-size:12px;font-weight:700;color:#1b1b1b">BASIL &amp; BRASS</span> <span style="font-size:11px;color:#8a8a8a;letter-spacing:.12em">· EVENT INTELLIGENCE</span></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:20px;color:#111">${escapeHtml(heading)}</h1>${body}${extraHtml}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #eeeeea;font-size:12px;color:#8a8a8a">${escapeHtml(cfg.eventName)} · ${escapeHtml(cfg.eventId)} — just reply to this email; there is no form to fill in.</td></tr>
</table></td></tr></table></body></html>`;
}

const QUESTIONS = [
  "1. Will you be attending?",
  "2. Are you bringing anyone with you? If so, how many people?",
  "3. Do you (or anyone joining you) have dietary requirements or allergies?",
];

export function invitation(cfg: EventConfig, g: Guest): Rendered {
  const intro = `Dear ${g.name}, we would be delighted to host you at ${cfg.eventName}. To plan the evening properly, could you reply to this email and tell us:`;
  const text = [intro, "", ...QUESTIONS, "", "A short reply in your own words is perfect — for example “Yes, I’ll be there with my wife; I’m vegetarian.”", "", "Warm regards,", "Basil & Brass"].join("\n");
  return {
    subject: `${tag(cfg)} You're Invited — ${cfg.eventName}`,
    text,
    html: layout(cfg, `You're invited to ${cfg.eventName}`, [intro], `<ol style="padding-left:18px;margin:0 0 14px;color:#2b2b2b;line-height:1.7">${QUESTIONS.map((q) => `<li>${escapeHtml(q.slice(3))}</li>`).join("")}</ol>` + layoutNote("A short reply in your own words is perfect — for example “Yes, I’ll be there with my wife; I’m vegetarian.”")),
  };
}
const layoutNote = (s: string) => `<p style="margin:0;color:#6b6b6b;font-size:13px;line-height:1.6">${escapeHtml(s)}</p>`;

export function reminder(cfg: EventConfig, g: Guest, round: number): Rendered {
  const p = `Dear ${g.name}, a gentle reminder about ${cfg.eventName}. We haven't heard from you yet and would love to know if you can join us.`;
  const text = [p, "", ...QUESTIONS, "", "Warm regards,", "Basil & Brass"].join("\n");
  return {
    subject: `${tag(cfg)} Reminder${round > 1 ? ` ${round}` : ""} — ${cfg.eventName}`,
    text,
    html: layout(cfg, `Reminder: ${cfg.eventName}`, [p], `<ol style="padding-left:18px;margin:0;color:#2b2b2b;line-height:1.7">${QUESTIONS.map((q) => `<li>${escapeHtml(q.slice(3))}</li>`).join("")}</ol>`),
  };
}

export function clarification(cfg: EventConfig, g: Guest, customBody?: string): Rendered {
  const p =
    customBody?.trim() ||
    `Dear ${g.name}, thank you for getting back to us about ${cfg.eventName}. We want to be sure we plan the right number of seats. Could you reply with a clear yes or no — and, if yes, whether you are bringing anyone and any dietary requirements?`;
  const text = [p, "", "Warm regards,", "Basil & Brass"].join("\n");
  return { subject: `${tag(cfg)} Quick confirmation needed — ${cfg.eventName}`, text, html: layout(cfg, "One quick question", [p]) };
}

export function waitlistNotice(cfg: EventConfig, g: Guest, seatsRequested: number): Rendered {
  const p1 = `Dear ${g.name}, thank you for confirming for ${cfg.eventName}. Unfortunately the venue is now at capacity and your party of ${seatsRequested} could not be seated together, so you have been placed on the waitlist.`;
  const p2 = "We keep parties together, so we cannot offer part of your group a seat. If space opens up, the host will be in touch. We're sorry for the disappointment.";
  return { subject: `${tag(cfg)} You're on the waitlist — ${cfg.eventName}`, text: [p1, "", p2, "", "Warm regards,", "Basil & Brass"].join("\n"), html: layout(cfg, "You're on the waitlist", [p1, p2]) };
}

export function escalation(cfg: EventConfig, g: Guest, reason: "no_response" | "unclear_unresolved"): Rendered {
  const why =
    reason === "no_response"
      ? `VIP guest ${g.name} (${g.guestId}, ${g.email}) has not responded and the RSVP window for ${cfg.eventName} has closed.`
      : `VIP guest ${g.name} (${g.guestId}, ${g.email}) has not given a clear answer and the RSVP window for ${cfg.eventName} has closed.`;
  const p2 = "They are NOT included in the headcount and no seat has been allocated. Your decision is required: please contact them directly and let us know if a seat should be held.";
  return { subject: `${tag(cfg)} ESCALATION [${g.guestId}]`, text: [why, "", p2, "", `Guest ID: ${g.guestId}`].join("\n"), html: layout(cfg, `VIP needs your decision — ${g.guestId}`, [why, p2]) };
}

export function validationFailure(cfg: Partial<EventConfig>, issuesText: string): Rendered {
  const id = cfg.eventId ? `[${cfg.eventId}]` : "[ROSTER]";
  const intro = "The guest roster you uploaded could not be used, so no invitations were sent. Please correct the items below and upload it again.";
  return {
    subject: `${id} Roster needs corrections`,
    text: [intro, "", issuesText].join("\n"),
    html: `<p>${escapeHtml(intro)}</p><pre style="font-family:ui-monospace,Menlo,monospace;font-size:13px;white-space:pre-wrap">${escapeHtml(issuesText)}</pre>`,
  };
}

export function finalReportEmail(cfg: EventConfig, report: FinalReport): Rendered {
  return {
    subject: report.subject,
    text: report.body,
    html: layout(cfg, "Final headcount", [], `<pre style="font-family:ui-monospace,Menlo,monospace;font-size:13px;line-height:1.7;white-space:pre-wrap;background:#f7f7f5;border-radius:8px;padding:14px;margin:0">${escapeHtml(report.body)}</pre>`),
  };
}
