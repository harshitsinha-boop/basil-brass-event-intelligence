import { allocate, partiesFromGuests, type Party } from "./allocation-engine";
import { toDietaryItems } from "./dietary";
import { buildFinalReport } from "./report";
import { CONFIDENCE_FLOOR, ClassifierUnavailable, type ClassifyOutcome } from "../ai/gemini";
import * as T from "../email/templates";
import { assertRecipientAllowed, replyToAddress, type Mailer } from "../email/email-service";
import { isAuthFailure } from "../email/gmail-api";
import type { ValidRoster } from "../excel/workbook-validator";
import type {
  AuditEntry, Classification, EventState, Guest, InboundMessage, InboundProcessing, MessageKind, Mode, OutboundMessage, ScheduledJob,
} from "../types";

/** The deterministic RSVP engine. Used identically by LIVE and SIMULATION modes. No I/O except through `Deps`. */

export const MAX_REMINDERS = 2;
export const MAX_CLARIFICATIONS = 1;

export interface Deps {
  mailer: Mailer;
  classify: (message: string, mode: Mode) => Promise<ClassifyOutcome>;
  uuid: () => string;
  /** Optional AI-composed clarification text; engine falls back to the template when absent/failing. */
  composeClarification?: (guest: Guest, originalMessage: string, eventName: string) => Promise<string | undefined>;
  /** Max invitations to dispatch in one call (serverless time limits). */
  inviteBatchSize?: number;
}

const iso = (d: Date | string | number) => new Date(d).toISOString();
const addMin = (t: string, m: number) => iso(Date.parse(t) + m * 60_000);

export class EngineError extends Error {
  constructor(message: string, public code: string, public status = 400) {
    super(message);
  }
}

// ───────────────────────────── helpers ─────────────────────────────
export function effectiveNow(state: EventState, wall: Date = new Date()): string {
  return state.mode === "SIMULATION" ? state.clock : wall.toISOString();
}

export function log(state: EventState, deps: Pick<Deps, "uuid">, at: string, type: string, message: string, guestId: string | null = null, data?: Record<string, unknown>) {
  const e: AuditEntry = { id: deps.uuid(), at, type, guestId, message, data };
  state.audit.push(e);
}

const isContactable = (g: Guest) => !g.optedOut && g.status !== "DO_NOT_CONTACT" && g.status !== "DECLINED";

// ───────────────────────────── creation ─────────────────────────────
export function createEventState(roster: ValidRoster, opts: { mode: Mode; isSample?: boolean; now: string; uuid: () => string }): EventState {
  const guests: Guest[] = roster.guests.map((g) => ({
    guestId: g.guestId, name: g.name, email: g.email, vip: g.vip, status: "INVITED", plusOnes: 0, dietary: [],
    confirmedAt: null, firstReplyAt: null, lastReplyAt: null, invitedAt: null, reminderCount: 0, clarificationCount: 0,
    resolutionReason: null, optedOut: false, waitlistReason: null,
  }));
  return {
    id: opts.uuid(), mode: opts.mode, isSample: !!opts.isSample, config: roster.config, status: "DRAFT", createdAt: opts.now,
    startedAt: null, closesAt: null, closedAt: null, clock: opts.now, guests, outbound: [], inbound: [], jobs: [],
    escalations: [], allocations: [], audit: [], report: null, version: 0,
  };
}

// ───────────────────────────── outbound ─────────────────────────────
interface SendSpec {
  kind: MessageKind;
  guest: Guest | null;
  to: string;
  rendered: T.Rendered;
  key: string;
  at: string;
}

/** The only way mail leaves the engine. Enforces: idempotency, recipient allow-list, contact suppression. */
export async function sendOnce(state: EventState, deps: Deps, spec: SendSpec): Promise<OutboundMessage | null> {
  const existing = state.outbound.find((m) => m.idempotencyKey === spec.key);
  if (existing && existing.status !== "failed") return existing; // duplicate action prevented
  if (spec.guest && !isContactable(spec.guest)) {
    log(state, deps, spec.at, "email_suppressed", `Suppressed ${spec.kind} to ${spec.guest.guestId}: guest has declined or opted out.`, spec.guest.guestId);
    return null;
  }
  try {
    assertRecipientAllowed(state, spec.to);
  } catch (e) {
    log(state, deps, spec.at, "email_blocked", (e as Error).message, spec.guest?.guestId ?? null);
    return null;
  }
  const msg: OutboundMessage = existing ?? {
    id: deps.uuid(), kind: spec.kind, guestId: spec.guest?.guestId ?? null, to: spec.to, subject: spec.rendered.subject,
    text: spec.rendered.text, html: spec.rendered.html, status: "queued", idempotencyKey: spec.key, providerId: null,
    error: null, attempts: 0, createdAt: spec.at,
  };
  if (!existing) state.outbound.push(msg);
  msg.attempts += 1;
  try {
    const r = await deps.mailer.send({
      to: spec.to, subject: msg.subject, text: msg.text, html: msg.html, idempotencyKey: spec.key,
      replyTo: spec.guest ? replyToAddress(state.config.eventId, spec.guest.guestId) : undefined,
    });
    msg.status = r.status;
    msg.providerId = r.providerId ?? null;
    msg.error = r.error ?? null;
    if (r.status === "failed") log(state, deps, spec.at, "email_failed", `${spec.kind} to ${spec.to} failed: ${r.error}`, spec.guest?.guestId ?? null);
  } catch (e) {
    msg.status = "failed";
    msg.error = e instanceof Error ? e.message : String(e);
    log(state, deps, spec.at, "email_failed", `${spec.kind} to ${spec.to} failed: ${msg.error}`, spec.guest?.guestId ?? null);
  }
  return msg;
}

// ───────────────────────────── start ─────────────────────────────
export function scheduleJobs(state: EventState, deps: Deps) {
  if (!state.startedAt) return;
  const eid = state.config.eventId;
  const want: Omit<ScheduledJob, "id" | "status" | "ranAt">[] = [];
  const closeAt = Date.parse(state.closesAt!);
  for (let r = 1; r <= MAX_REMINDERS; r++) {
    const at = Date.parse(state.startedAt) + r * state.config.reminderGapMinutes * 60_000;
    if (at < closeAt) want.push({ kind: "REMINDER", round: r, runAt: iso(at), idempotencyKey: `${eid}:job:reminder:${r}` });
  }
  want.push({ kind: "CLOSE", round: 0, runAt: state.closesAt!, idempotencyKey: `${eid}:job:close` });
  for (const j of want)
    if (!state.jobs.some((x) => x.idempotencyKey === j.idempotencyKey))
      state.jobs.push({ ...j, id: deps.uuid(), status: "pending", ranAt: null });
}

/** Sends the initial invitation to each guest still INVITED. Each guest is isolated: one failure never stops the rest. */
export async function dispatchInvitations(state: EventState, deps: Deps, at: string, limit = Infinity) {
  let sent = 0;
  for (const g of state.guests) {
    if (g.status !== "INVITED" || sent >= limit) continue;
    const prior = state.outbound.find((m) => m.idempotencyKey === `${state.config.eventId}:invite:${g.guestId}`);
    if (prior && prior.status === "failed" && prior.attempts >= 3 && !isAuthFailure(prior.error)) continue; // permanent failure (e.g. bad address): stop hammering, surface it
    try {
      const m = await sendOnce(state, deps, { kind: "INVITATION", guest: g, to: g.email, rendered: T.invitation(state.config, g), key: `${state.config.eventId}:invite:${g.guestId}`, at });
      sent++;
      if (m && m.status !== "failed") {
        g.status = "AWAITING_RESPONSE";
        g.invitedAt = at;
      }
    } catch (e) {
      log(state, deps, at, "guest_error", `Invitation processing failed for ${g.guestId}: ${(e as Error).message}`, g.guestId);
    }
  }
}

export async function startEvent(state: EventState, deps: Deps, at: string): Promise<EventState> {
  if (state.status !== "DRAFT") return state; // idempotent: starting twice does nothing
  state.status = "RUNNING";
  state.startedAt = at;
  state.closesAt = addMin(at, state.config.rsvpWindowMinutes);
  state.clock = at;
  log(state, deps, at, "event_started", `Event started with ${state.guests.length} guests; RSVP window closes at ${state.closesAt}.`);
  scheduleJobs(state, deps);
  await dispatchInvitations(state, deps, at, deps.inviteBatchSize ?? Infinity);
  return state;
}

// ───────────────────────────── replies ─────────────────────────────
export interface ReplyResult {
  ok: boolean;
  code: "PROCESSED" | "DUPLICATE" | "UNKNOWN_SENDER" | "CLOSED" | "OPTED_OUT" | "EMPTY" | "QUEUED_AI" | "NO_CHANGE" | "NOT_STARTED";
  guestId?: string;
  message: string;
  inbound?: InboundMessage;
}

export function matchGuest(state: EventState, ref: { guestId?: string; from?: string }): Guest | null {
  if (ref.guestId) {
    // never trust an id alone when a sender address is also supplied
    const g = state.guests.find((x) => x.guestId.toLowerCase() === ref.guestId!.toLowerCase());
    if (!g) return null;
    if (ref.from && g.email.toLowerCase() !== ref.from.trim().toLowerCase()) return null;
    return g;
  }
  if (ref.from) {
    const f = ref.from.trim().toLowerCase();
    const matches = state.guests.filter((g) => g.email.toLowerCase() === f);
    return matches.length === 1 ? matches[0] : null;
  }
  return null;
}

export async function receiveReply(
  state: EventState,
  deps: Deps,
  input: { guestId?: string; from?: string; subject?: string; message: string; receivedAt: string; externalId?: string | null },
): Promise<ReplyResult> {
  const at = input.receivedAt;
  if (input.externalId && state.inbound.some((m) => m.externalId === input.externalId))
    return { ok: true, code: "DUPLICATE", message: "Duplicate delivery ignored." };

  const guest = matchGuest(state, input);
  const record = (processing: InboundProcessing, note: string | null, g: Guest | null): InboundMessage => {
    const m: InboundMessage = {
      id: deps.uuid(), externalId: input.externalId ?? null, guestId: g?.guestId ?? null, from: input.from ?? g?.email ?? "unknown",
      subject: input.subject ?? "", body: input.message, receivedAt: at, processing, classification: null, classifierSource: null, attempts: 0, note,
    };
    state.inbound.push(m);
    return m;
  };

  if (!guest) {
    const m = record("rejected_unknown_sender", "Sender is not on this event's guest list.", null);
    log(state, deps, at, "unknown_sender", `Reply from unrecognised sender "${input.from ?? input.guestId}" rejected.`, null);
    return { ok: false, code: "UNKNOWN_SENDER", message: "Sender is not a guest of this event.", inbound: m };
  }
  if (state.status === "DRAFT") return { ok: false, code: "NOT_STARTED", message: "Event has not started.", guestId: guest.guestId };
  if (!input.message || !input.message.trim()) {
    log(state, deps, at, "empty_reply", `Empty reply from ${guest.guestId} ignored.`, guest.guestId);
    return { ok: false, code: "EMPTY", message: "Reply was empty.", guestId: guest.guestId };
  }
  if (state.status === "CLOSED" || (state.closesAt && Date.parse(at) > Date.parse(state.closesAt))) {
    const m = record("ignored_closed", "Received after the RSVP window closed.", guest);
    log(state, deps, at, guest.vip ? "late_vip_reply" : "late_reply", `${guest.vip ? "VIP " : ""}reply from ${guest.guestId} arrived after the window closed and was not applied.`, guest.guestId);
    return { ok: false, code: "CLOSED", message: "RSVP window is closed.", guestId: guest.guestId, inbound: m };
  }
  if (state.mode === "LIVE" && state.startedAt && Date.parse(at) < Date.parse(state.startedAt)) {
    const m = record("ignored_no_change", "Received before this run started: it answers an earlier run that used the same event ID.", guest);
    log(state, deps, at, "stale_reply", `Reply from ${guest.guestId} predates this run and was not applied.`, guest.guestId);
    return { ok: true, code: "NO_CHANGE", message: "Reply belongs to an earlier run.", guestId: guest.guestId, inbound: m };
  }
  if (guest.status === "DO_NOT_CONTACT") {
    const m = record("ignored_opted_out", "Guest previously opted out.", guest);
    log(state, deps, at, "reply_after_optout", `Reply from opted-out guest ${guest.guestId} preserved but not acted on.`, guest.guestId);
    return { ok: true, code: "OPTED_OUT", message: "Guest opted out earlier; reply recorded only.", guestId: guest.guestId, inbound: m };
  }

  const m = record("processed", null, guest);
  try {
    const out = await deps.classify(input.message, state.mode);
    return await applyClassification(state, deps, guest, m, out, at);
  } catch (e) {
    if (e instanceof ClassifierUnavailable) {
      m.processing = "pending_ai";
      m.attempts = 1;
      m.note = `AI unavailable: ${e.message}. Queued for retry; guest status unchanged.`;
      log(state, deps, at, "ai_failure", `Interpretation failed for ${guest.guestId}: ${e.message}. Message queued.`, guest.guestId);
      return { ok: true, code: "QUEUED_AI", message: "AI unavailable — reply queued, no classification invented.", guestId: guest.guestId, inbound: m };
    }
    m.processing = "needs_review";
    m.note = `Processing error: ${(e as Error).message}`;
    log(state, deps, at, "guest_error", `Processing failed for ${guest.guestId}: ${(e as Error).message}`, guest.guestId);
    return { ok: false, code: "NO_CHANGE", message: "Reply flagged for review.", guestId: guest.guestId, inbound: m };
  }
}

/** Applies one interpreted reply to the guest state machine. */
export async function applyClassification(
  state: EventState, deps: Deps, guest: Guest, m: InboundMessage, out: ClassifyOutcome, at: string,
): Promise<ReplyResult> {
  const c: Classification = out.classification;
  m.classification = c;
  m.classifierSource = out.source;
  m.processing = "processed";
  guest.lastReplyAt = at;
  guest.firstReplyAt ??= at;
  const done = (code: ReplyResult["code"], message: string): ReplyResult => ({ ok: true, code, message, guestId: guest.guestId, inbound: m });

  log(state, deps, at, "reply_interpreted", `${guest.guestId}: ${c.attendance} (+${c.plus_ones}), intent ${c.intent}, confidence ${c.confidence.toFixed(2)} via ${out.source}.`, guest.guestId, { classification: c });

  // 1. opt-out beats everything
  if (c.intent === "opt_out") {
    guest.status = "DO_NOT_CONTACT";
    guest.optedOut = true;
    guest.plusOnes = 0;
    guest.confirmedAt = null;
    guest.resolutionReason = "opt_out";
    log(state, deps, at, "opt_out", `${guest.guestId} asked for no further contact. All future emails suppressed.`, guest.guestId);
    return done("PROCESSED", "Opt-out recorded.");
  }

  const unclear = c.intent === "unclear" || c.attendance === "unclear" || c.confidence < CONFIDENCE_FLOOR;
  if (unclear) {
    if (guest.status === "AWAITING_RESPONSE" || guest.status === "INVITED") {
      if (guest.clarificationCount < MAX_CLARIFICATIONS) {
        guest.clarificationCount += 1;
        guest.status = "CLARIFICATION_REQUIRED";
        let body: string | undefined;
        try {
          body = await deps.composeClarification?.(guest, m.body, state.config.eventName);
        } catch {
          body = undefined;
        }
        await sendOnce(state, deps, { kind: "CLARIFICATION", guest, to: guest.email, rendered: T.clarification(state.config, guest, body), key: `${state.config.eventId}:clarify:${guest.guestId}`, at });
        log(state, deps, at, "clarification_sent", `One clarification requested from ${guest.guestId}.`, guest.guestId);
      }
      return done("PROCESSED", "Unclear reply — one clarification requested.");
    }
    if (guest.status === "CLARIFICATION_REQUIRED") {
      guest.status = "NO_REPLY";
      guest.resolutionReason = "unclear_after_clarification";
      log(state, deps, at, "unclear_after_clarification", `${guest.guestId} still unclear after clarification — counted as not attending.`, guest.guestId);
      return done("PROCESSED", "Still unclear after clarification — counted as not attending.");
    }
    m.processing = "ignored_no_change";
    m.note = "Unclear message after a decision was already recorded; state unchanged.";
    return done("NO_CHANGE", "Unclear follow-up ignored; existing answer kept.");
  }

  if (c.attendance === "declined") {
    guest.status = "DECLINED";
    guest.plusOnes = 0;
    guest.dietary = [];
    guest.confirmedAt = null;
    guest.resolutionReason = "declined";
    return done("PROCESSED", "Decline recorded. No further emails will be sent.");
  }

  // attending
  const wasAttending = guest.status === "ATTENDING" || guest.status === "WAITLISTED";
  guest.status = "ATTENDING";
  guest.plusOnes = c.plus_ones;
  guest.resolutionReason = null;
  guest.waitlistReason = null;
  if (!wasAttending || !guest.confirmedAt) guest.confirmedAt = at;
  const items = toDietaryItems(c.dietary_requirements);
  if (items.length) guest.dietary = items;
  if (guest.plusOnes === 0) guest.dietary = guest.dietary.filter((d) => d.person !== "plus_one");
  return done("PROCESSED", "Attendance recorded.");
}

/** Retry replies queued because the AI was unavailable. Safe to run repeatedly. */
export async function retryPendingInterpretations(state: EventState, deps: Deps, at: string) {
  for (const m of state.inbound.filter((x) => x.processing === "pending_ai")) {
    const guest = state.guests.find((g) => g.guestId === m.guestId);
    if (!guest) continue;
    try {
      m.attempts += 1;
      const out = await deps.classify(m.body, state.mode);
      await applyClassification(state, deps, guest, m, out, m.receivedAt);
      log(state, deps, at, "ai_recovered", `Queued reply from ${guest.guestId} interpreted on retry ${m.attempts}.`, guest.guestId);
    } catch (e) {
      if (m.attempts >= 5) {
        m.processing = "needs_review";
        m.note = "AI unavailable after 5 attempts — needs manual review.";
        log(state, deps, at, "needs_review", `Reply from ${guest.guestId} needs manual review.`, guest.guestId);
      } else m.note = `AI still unavailable (${(e as Error).message}); attempt ${m.attempts}.`;
    }
  }
}

// ───────────────────────────── scheduler ─────────────────────────────
async function runReminderJob(state: EventState, deps: Deps, job: ScheduledJob, at: string) {
  for (const g of state.guests) {
    try {
      if (g.status !== "AWAITING_RESPONSE" || g.reminderCount >= MAX_REMINDERS || g.optedOut) continue;
      const m = await sendOnce(state, deps, { kind: "REMINDER", guest: g, to: g.email, rendered: T.reminder(state.config, g, job.round), key: `${state.config.eventId}:reminder:${job.round}:${g.guestId}`, at });
      if (m && !state.audit.some((a) => a.type === "reminder_sent" && a.guestId === g.guestId && a.data?.round === job.round)) {
        g.reminderCount += 1;
        log(state, deps, at, "reminder_sent", `Reminder ${job.round} sent to ${g.guestId}.`, g.guestId, { round: job.round });
      }
    } catch (e) {
      log(state, deps, at, "guest_error", `Reminder failed for ${g.guestId}: ${(e as Error).message}`, g.guestId);
    }
  }
}

/** Executes every pending job due at `upTo`, in time order. Idempotent: running it twice does nothing new. */
export async function runDueJobs(state: EventState, deps: Deps, upTo: string): Promise<void> {
  const due = state.jobs
    .filter((j) => j.status === "pending" && Date.parse(j.runAt) <= Date.parse(upTo))
    .sort((a, b) => Date.parse(a.runAt) - Date.parse(b.runAt) || (a.kind === "REMINDER" ? -1 : 1));
  for (const job of due) {
    if (state.status !== "RUNNING") {
      job.status = "skipped";
      continue;
    }
    const at = state.mode === "SIMULATION" ? job.runAt : upTo;
    if (state.mode === "SIMULATION" && Date.parse(job.runAt) > Date.parse(state.clock)) state.clock = job.runAt;
    job.status = "done";
    job.ranAt = at;
    if (job.kind === "REMINDER") await runReminderJob(state, deps, job, at);
    else await closeEvent(state, deps, at);
  }
}

/** One scheduler pass: retries, outstanding invitations, then due jobs. */
export async function tick(state: EventState, deps: Deps, wall: Date = new Date()): Promise<EventState> {
  if (state.status !== "RUNNING") return state;
  const now = effectiveNow(state, wall);
  await dispatchInvitations(state, deps, now, deps.inviteBatchSize ?? Infinity);
  await retryPendingInterpretations(state, deps, now);
  await retryFailedEmails(state, deps, now);
  await runDueJobs(state, deps, now);
  if (state.mode === "LIVE") state.clock = now;
  return state;
}

async function retryFailedEmails(state: EventState, deps: Deps, at: string) {
  // Ordinary failures are retried 3 times. Authorization failures (expired/revoked Gmail grant) are retried every tick until the host reconnects,
  // so queued invitations/reports are never abandoned just because the token was down for a few minutes.
  for (const m of state.outbound.filter((x) => x.status === "failed" && (x.attempts < 3 || (isAuthFailure(x.error) && x.attempts < 5000)))) {
    const g = state.guests.find((x) => x.guestId === m.guestId) ?? null;
    if (g && !isContactable(g)) continue;
    await sendOnce(state, deps, { kind: m.kind, guest: g, to: m.to, rendered: { subject: m.subject, text: m.text, html: m.html }, key: m.idempotencyKey, at });
    if (g && m.kind === "INVITATION" && m.status !== "failed" && g.status === "INVITED") {
      g.status = "AWAITING_RESPONSE";
      g.invitedAt = at;
    }
  }
}

/** Simulation clock: move forward, firing every job that falls inside the interval, in order. */
export async function advanceTime(state: EventState, deps: Deps, minutes: number): Promise<EventState> {
  if (state.mode !== "SIMULATION") throw new EngineError("Time can only be advanced in simulation mode.", "NOT_SIMULATION", 409);
  if (state.status !== "RUNNING") throw new EngineError("Event is not running.", "NOT_RUNNING", 409);
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) throw new EngineError("minutes must be between 1 and 1440.", "BAD_MINUTES", 400);
  const target = addMin(state.clock, minutes);
  await retryPendingInterpretations(state, deps, state.clock);
  await runDueJobs(state, deps, target);
  if (state.status === "RUNNING") state.clock = target;
  return state;
}

// ───────────────────────────── closure ─────────────────────────────
export function projectAllocation(state: EventState) {
  return allocate(partiesFromGuests(state.guests), state.config.venueCapacity);
}

/** Idempotent. Closing twice returns the same persisted report and sends nothing new. */
export async function closeEvent(state: EventState, deps: Deps, at: string): Promise<EventState> {
  if (state.status === "CLOSED") return state;
  if (state.status === "DRAFT") throw new EngineError("Event has not started.", "NOT_STARTED", 409);

  await retryPendingInterpretations(state, deps, at);
  for (const m of state.inbound.filter((x) => x.processing === "pending_ai")) {
    m.processing = "needs_review";
    m.note = "AI was unavailable until the window closed — needs manual review.";
  }

  // 1. resolve non-responders. A failure for one guest never blocks the others.
  for (const g of state.guests) {
    try {
      if (g.status === "AWAITING_RESPONSE" || g.status === "INVITED") {
        g.status = "NO_REPLY";
        g.resolutionReason = "no_response";
        if (g.vip) await escalate(state, deps, g, "no_response", at);
      } else if (g.status === "CLARIFICATION_REQUIRED") {
        g.status = "NO_REPLY";
        g.resolutionReason = "clarification_unanswered";
        if (g.vip) await escalate(state, deps, g, "unclear_unresolved", at);
      } else if (g.status === "NO_REPLY" && g.vip && g.resolutionReason === "unclear_after_clarification") {
        await escalate(state, deps, g, "unclear_unresolved", at);
      }
    } catch (e) {
      log(state, deps, at, "guest_error", `Closure step failed for ${g.guestId}: ${(e as Error).message}`, g.guestId);
    }
  }

  // 2. deterministic allocation (VIP first, reply order, whole parties only)
  const parties: Party[] = partiesFromGuests(state.guests.filter((g) => g.status === "ATTENDING"));
  state.allocations = allocate(parties, state.config.venueCapacity);
  for (const a of state.allocations) {
    const g = state.guests.find((x) => x.guestId === a.guestId)!;
    if (a.decision === "WAITLISTED") {
      g.status = "WAITLISTED";
      g.waitlistReason = a.reason;
      try {
        await sendOnce(state, deps, { kind: "WAITLIST_NOTICE", guest: g, to: g.email, rendered: T.waitlistNotice(state.config, g, a.requestedSeats), key: `${state.config.eventId}:waitlist:${g.guestId}`, at });
      } catch (e) {
        log(state, deps, at, "guest_error", `Waitlist notice failed for ${g.guestId}: ${(e as Error).message}`, g.guestId);
      }
    }
  }

  // 3. close + final report (single host email)
  state.status = "CLOSED";
  state.closedAt = at;
  for (const j of state.jobs) if (j.status === "pending") j.status = "skipped";
  state.report = buildFinalReport(state, at);
  await sendOnce(state, deps, { kind: "FINAL_REPORT", guest: null, to: state.config.hostEmail, rendered: T.finalReportEmail(state.config, state.report), key: `${state.config.eventId}:final-report`, at });
  log(state, deps, at, "event_closed", `Event closed. Headcount ${state.report.totalHeadcount} of ${state.config.venueCapacity} seats.`, null);
  return state;
}

async function escalate(state: EventState, deps: Deps, g: Guest, reason: "no_response" | "unclear_unresolved", at: string) {
  if (state.escalations.some((e) => e.guestId === g.guestId)) return;
  state.escalations.push({ guestId: g.guestId, createdAt: at, reason });
  await sendOnce(state, deps, { kind: "ESCALATION", guest: null, to: state.config.hostEmail, rendered: T.escalation(state.config, g, reason), key: `${state.config.eventId}:escalation:${g.guestId}`, at });
  log(state, deps, at, "vip_escalation", `VIP ${g.guestId} has not responded — escalated to the host. Excluded from headcount.`, g.guestId);
}

// ───────────────────────────── delivery webhooks ─────────────────────────────
export function recordDelivery(state: EventState, providerId: string, status: "delivered" | "bounced" | "failed", error?: string): boolean {
  const m = state.outbound.find((x) => x.providerId === providerId);
  if (!m) return false;
  m.status = status;
  if (error) m.error = error;
  return true;
}

/** Marks the most recent sent email to this recipient as bounced (from a delivery-failure notice). */
export function recordBounceByRecipient(state: EventState, recipient: string): boolean {
  const r = recipient.toLowerCase();
  const m = [...state.outbound].reverse().find((x) => x.to.toLowerCase() === r && (x.status === "sent" || x.status === "delivered"));
  if (!m) return false;
  m.status = "bounced";
  m.error = "Delivery failure notice received from the mail server.";
  return true;
}
