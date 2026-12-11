import { randomUUID } from "node:crypto";
import { generateClarificationBody, interpretReply } from "../ai/gemini";
import { getConfig } from "../config/env";
import { getStore, DuplicateEventError, VersionConflictError } from "../database/store";
import { getMailer } from "../email/email-service";
import { bouncedRecipients, extractEventIdFromSubject, htmlToText, isBounce, parseReplyToken, parseSender, stripQuotedReply } from "../email/inbound";
import type { InboundEmail } from "../email/gmail-inbound";
import * as T from "../email/templates";
import {
  advanceTime, closeEvent, createEventState, EngineError, effectiveNow, receiveReply, recordBounceByRecipient, startEvent, tick, type Deps, type ReplyResult,
} from "../engine/workflow";
import { parseWorkbookBuffer, rawRosterFromJson, WorkbookFormatError } from "../excel/parser";
import { describeIssues, validateRoster, type RawRoster, type ValidationResult } from "../excel/workbook-validator";
import { checkGmailHealth } from "../email/gmail-api";
import { attentionItems, type AttentionItem, currentAllocation, dietaryOverview, eventMetrics, financialImpact, riskScore } from "../analytics/metrics";
import { buildFinalReport } from "../engine/report";
import type { EventState, Mode } from "../types";

// ───────────────────────── dependency wiring ─────────────────────────
let depsOverride: Partial<Deps> | null = null;
/** Test hook: inject a fake mailer / classifier. */
export function __setDepsOverride(o: Partial<Deps> | null) {
  depsOverride = o;
}

let heuristicOnly = 0;
/** Runs `fn` with the deterministic interpreter instead of Gemini (used by the one-click demo for speed and reproducibility). */
export async function withHeuristicInterpreter<T>(fn: () => Promise<T>): Promise<T> {
  heuristicOnly++;
  try {
    return await fn();
  } finally {
    heuristicOnly--;
  }
}

export function buildDeps(mode: Mode): Deps {
  const cfg = getConfig();
  return {
    mailer: getMailer(mode),
    classify: (m, md) => interpretReply(m, md, heuristicOnly > 0 ? { geminiFn: null } : {}),
    uuid: () => randomUUID(),
    composeClarification: cfg.gemini.configured ? (g, orig, ev) => generateClarificationBody(g.name, ev, orig) : undefined,
    inviteBatchSize: mode === "LIVE" ? 40 : Infinity,
    ...(depsOverride ?? {}),
  };
}

// ───────────────────────── concurrency-safe mutation ─────────────────────────
const chains = new Map<string, Promise<void>>();

/** Load → mutate → save with a per-event in-process lock plus optimistic version check (cross-instance safety). */
export async function withEvent<T>(eventId: string, fn: (state: EventState, deps: Deps) => Promise<T>): Promise<{ result: T; state: EventState }> {
  const key = eventId.toLowerCase();
  const prev = chains.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  const chain = prev.then(() => mine);
  chains.set(key, chain);
  await prev.catch(() => undefined);
  try {
    const store = await getStore();
    for (let attempt = 0; ; attempt++) {
      const state = await store.get(eventId);
      if (!state) throw new EngineError(`Event ${eventId} was not found.`, "NOT_FOUND", 404);
      const result = await fn(state, buildDeps(state.mode));
      try {
        await store.save(state);
        return { result, state };
      } catch (e) {
        if (e instanceof VersionConflictError && attempt < 2) continue;
        throw e;
      }
    }
  } finally {
    release();
    if (chains.get(key) === chain) chains.delete(key);
  }
}

export async function getEvent(eventId: string): Promise<EventState> {
  const s = await (await getStore()).get(eventId);
  if (!s) throw new EngineError(`Event ${eventId} was not found.`, "NOT_FOUND", 404);
  return s;
}

/** Lazy scheduler for LIVE events: if a job is due, run it before serving. Cheap no-op otherwise. */
export async function getEventFresh(eventId: string): Promise<EventState> {
  const s = await getEvent(eventId);
  if (s.mode === "LIVE" && s.status === "RUNNING") {
    await maybePollInbox();
    const fresh = await getEvent(eventId);
    Object.assign(s, fresh);
    const now = Date.now();
    const due = s.jobs.some((j) => j.status === "pending" && Date.parse(j.runAt) <= now) || s.inbound.some((m) => m.processing === "pending_ai") || s.guests.some((g) => g.status === "INVITED");
    if (due) return (await withEvent(eventId, async (st, deps) => { await tick(st, deps); })).state;
  }
  return s;
}

export async function listEvents(): Promise<EventState[]> {
  const store = await getStore();
  const all = await store.list();
  const out: EventState[] = [];
  for (const s of all) out.push(s.mode === "LIVE" && s.status === "RUNNING" ? await getEventFresh(s.config.eventId).catch(() => s) : s);
  return out;
}

// ───────────────────────── ingest ─────────────────────────
export interface ValidateInput { file?: { buffer: Buffer; name: string }; json?: unknown }

export function validateInput(input: ValidateInput): { validation: ValidationResult; raw: RawRoster } {
  let raw: RawRoster;
  if (input.file) raw = parseWorkbookBuffer(input.file.buffer, input.file.name);
  else if (input.json !== undefined) raw = rawRosterFromJson(input.json);
  else throw new WorkbookFormatError("No workbook or JSON payload was provided.", "EMPTY_FILE");
  return { validation: validateRoster(raw), raw };
}

export function liveGuard(mode: Mode) {
  if (mode !== "LIVE") return;
  const cfg = getConfig();
  const missing: string[] = [];
  if (!cfg.gmail.configured) missing.push("GMAIL_USER / GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REFRESH_TOKEN");
  if (!cfg.gemini.configured) missing.push("GEMINI_API_KEY");
  if (!cfg.supabase.configured) missing.push("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  if (missing.length) throw new EngineError(`LIVE mode is not configured yet. Missing: ${missing.join(", ")}. Use SIMULATION mode in the meantime.`, "LIVE_NOT_CONFIGURED", 409);
}

export async function createEventFromRoster(validation: ValidationResult, opts: { mode: Mode; start: boolean; isSample?: boolean; now?: string }): Promise<EventState> {
  if (!validation.ok || !validation.roster) throw new EngineError("Roster is invalid.", "INVALID_ROSTER", 422);
  liveGuard(opts.mode);
  const store = await getStore();
  const now = opts.now ?? new Date().toISOString();
  const state = createEventState(validation.roster, { mode: opts.mode, isSample: opts.isSample, now, uuid: randomUUID });
  try {
    await store.create(state);
  } catch (e) {
    if (!(e instanceof DuplicateEventError)) throw e;
    // A CLOSED event is finished business: archive it under a new name so the same event ID (e.g. the supplied template's EV-01) can be run again.
    const existing = await store.get(state.config.eventId);
    if (!existing || existing.status !== "CLOSED")
      throw new EngineError(`An event with ID ${state.config.eventId} already exists${existing ? ` and is ${existing.status === "RUNNING" ? "still collecting RSVPs" : "an unstarted draft"}` : ""}. Close it or use a different event ID.`, "DUPLICATE_EVENT", 409);
    const stamp = (existing.closedAt ?? existing.createdAt).replace(/[-:.TZ]/g, "").slice(0, 14);
    await store.rename(existing.config.eventId, `${existing.config.eventId}~archived-${stamp}`);
    await store.create(state);
  }
  if (opts.start) return (await startEventById(state.config.eventId)).state;
  return state;
}

/** Host is told what is wrong (LIVE only, when we can), guests are never contacted. */
export async function notifyHostOfInvalidRoster(raw: RawRoster, validation: ValidationResult): Promise<{ sent: boolean; reason: string }> {
  const hostRow = raw.event?.[0]?.values.host_email;
  const host = typeof hostRow === "string" ? hostRow.trim() : "";
  if (!host || validation.errors.some((e) => e.code === "INVALID_HOST_EMAIL" || e.code === "MISSING_HOST_EMAIL")) return { sent: false, reason: "No valid host email in the roster." };
  const cfg = getConfig();
  if (!cfg.gmail.configured) return { sent: false, reason: "Email provider not configured — error summary returned in the API response only." };
  const r = T.validationFailure({ eventId: validation.summary.eventId ?? undefined }, describeIssues(validation.errors));
  const res = await getMailer("LIVE").send({ to: host, subject: r.subject, text: r.text, html: r.html, idempotencyKey: `roster-error:${validation.summary.eventId ?? "x"}:${host}:${validation.errors.length}` });
  return { sent: res.status !== "failed", reason: res.error ?? "sent" };
}

// ───────────────────────── operations ─────────────────────────
export const startEventById = (eventId: string) =>
  withEvent(eventId, async (s, deps) => {
    liveGuard(s.mode);
    await startEvent(s, deps, effectiveNow(s));
  });

export interface ReplyArgs { guestId?: string; from?: string; message: string; receivedAt?: string; externalId?: string; subject?: string }

/** Core of "apply one reply": lazy catch-up, simulation-clock handling, then the engine. Shared by the API path and the demo runner. */
export async function replyOnState(s: EventState, deps: Deps, a: ReplyArgs): Promise<ReplyResult> {
  if (s.status === "RUNNING") await tick(s, deps); // lazy catch-up so jobs due before this reply run first
  let at: string;
  if (s.mode === "SIMULATION") {
    at = a.receivedAt ?? s.clock;
    if (s.status === "RUNNING" && Date.parse(at) > Date.parse(s.clock)) await advanceTime(s, deps, Math.ceil((Date.parse(at) - Date.parse(s.clock)) / 60000));
    if (s.status === "RUNNING" && Date.parse(at) > Date.parse(s.clock)) at = s.clock;
  } else at = a.receivedAt ?? new Date().toISOString();
  return receiveReply(s, deps, { guestId: a.guestId, from: a.from, subject: a.subject, message: a.message, receivedAt: at, externalId: a.externalId });
}

export async function submitReply(eventId: string, a: ReplyArgs): Promise<{ result: ReplyResult; state: EventState }> {
  return withEvent(eventId, (s, deps) => replyOnState(s, deps, a));
}

export const advanceEvent = (eventId: string, minutes: number) => withEvent(eventId, (s, deps) => advanceTime(s, deps, minutes));
export const closeEventById = (eventId: string) => withEvent(eventId, (s, deps) => closeEvent(s, deps, effectiveNow(s)));
export const tickEvent = (eventId: string) => withEvent(eventId, (s, deps) => tick(s, deps));

export async function tickAll(): Promise<{ checked: number; ran: string[]; inbox: InboxResult }> {
  const inbox = await pollInbox().catch((e): InboxResult => ({ polled: false, processed: 0, error: e instanceof Error ? e.message : String(e) }));
  const all = await (await getStore()).listActive();
  const ran: string[] = [];
  for (const e of all) {
    try {
      await tickEvent(e.config.eventId);
      ran.push(e.config.eventId);
    } catch {
      /* isolate per-event failures */
    }
  }
  return { checked: all.length, ran, inbox };
}

export async function deleteSampleEvents(): Promise<number> {
  const store = await getStore();
  let n = 0;
  for (const e of await store.list()) if (e.isSample) { await store.remove(e.config.eventId); n++; }
  return n;
}

// ───────────────────────── read models ─────────────────────────
export function toDto(s: EventState) {
  const { allocations, projected } = currentAllocation(s);
  return {
    ...s,
    outbound: s.outbound.map(({ html: _html, ...m }) => m),
    metrics: eventMetrics(s),
    risk: riskScore(s),
    allocation: { allocations, projected },
    dietary: dietaryOverview(s),
    now: effectiveNow(s),
  };
}
export type EventDto = ReturnType<typeof toDto>;

export function toSummary(s: EventState) {
  return {
    id: s.id, eventId: s.config.eventId, eventName: s.config.eventName, mode: s.mode, isSample: s.isSample, status: s.status,
    startedAt: s.startedAt, closesAt: s.closesAt, closedAt: s.closedAt, now: effectiveNow(s), config: s.config,
    metrics: eventMetrics(s), risk: riskScore(s),
  };
}

export async function portfolio() {
  const all = await listEvents();
  const gmail = await checkGmailHealth();
  const alerts: AttentionItem[] = getConfig().gmail.configured && !gmail.ok ? [{ eventId: "—", severity: "high", kind: "gmail", message: gmail.message }] : [];
  return {
    events: all.map(toSummary),
    attention: [...alerts, ...attentionItems(all)],
    financial: financialImpact(all),
    totals: {
      activeEvents: all.filter((e) => e.status === "RUNNING").length,
      confirmedSeats: all.filter((e) => e.status !== "DRAFT").reduce((s, e) => s + eventMetrics(e).confirmedSeats, 0),
      pendingRsvps: all.filter((e) => e.status === "RUNNING").reduce((s, e) => s + eventMetrics(e).pending, 0),
      needAttention: attentionItems(all.filter((e) => e.status === "RUNNING")).filter((a) => a.severity !== "low").map((a) => a.eventId).filter((v, i, a) => a.indexOf(v) === i).length,
      invitations: all.reduce((s, e) => s + eventMetrics(e).invitationsSent, 0),
      reminders: all.reduce((s, e) => s + eventMetrics(e).remindersSent, 0),
      clarifications: all.reduce((s, e) => s + eventMetrics(e).clarificationsSent, 0),
      interpreted: all.reduce((s, e) => s + eventMetrics(e).autoInterpreted, 0),
      exceptions: all.reduce((s, e) => s + (e.status === "CLOSED" ? 0 : eventMetrics(e).exceptions), 0),
      escalations: all.reduce((s, e) => s + e.escalations.length, 0),
    },
  };
}

export { buildFinalReport };


// ───────────────────────── inbound email (Gmail) ─────────────────────────
export interface InboxResult { polled: boolean; processed: number; error?: string; outcomes?: string[]; found?: number }
export type InboundOutcome = { outcome: string; eventId?: string };

/**
 * Applies one received email. Event comes from the [EV-xx] subject tag or the plus-address token; the guest comes from the
 * SENDER ADDRESS (and must agree with the token when both exist). Message text is never used for identity.
 */
export async function processInboundEmail(email: InboundEmail): Promise<InboundOutcome> {
  const store = await getStore();
  const text = email.text || (email.html ? htmlToText(email.html) : "");
  if (isBounce(email.from)) {
    const events = (await store.list()).filter((e) => e.mode === "LIVE" && e.status !== "DRAFT");
    let marked = 0;
    for (const addr of bouncedRecipients(text)) {
      for (const ev of events) {
        if (!ev.outbound.some((m) => m.to.toLowerCase() === addr)) continue;
        await withEvent(ev.config.eventId, async (s, deps) => {
          if (recordBounceByRecipient(s, addr)) {
            marked++;
            s.audit.push({ id: deps.uuid(), at: new Date().toISOString(), type: "email_failed", guestId: s.guests.find((g) => g.email.toLowerCase() === addr)?.guestId ?? null, message: `Delivery failure reported by the mail server for ${addr}.` });
          }
        });
      }
    }
    return { outcome: marked ? "BOUNCE_RECORDED" : "BOUNCE_UNMATCHED" };
  }

  const from = parseSender(email.from);
  let eventId = extractEventIdFromSubject(email.subject);
  let tokenGuest: string | undefined;
  for (const t of email.to) {
    const tok = parseReplyToken(t);
    if (tok) { tokenGuest = tok.guestId; eventId ??= tok.eventId; }
  }
  let match: EventState | undefined;
  if (eventId) {
    const e = await store.get(eventId); // one event, not the whole table
    if (e && e.mode === "LIVE" && e.status !== "DRAFT") match = e;
  } else {
    const cands = (await store.listActive()).filter((e) => e.guests.some((g) => g.email.toLowerCase() === from));
    if (cands.length === 1) match = cands[0];
  }
  if (!match) return { outcome: "UNKNOWN_EVENT" };
  const message = stripQuotedReply(text) || text;
  const { result } = await submitReply(match.config.eventId, { from, guestId: tokenGuest, subject: email.subject, message, externalId: email.messageId ?? undefined, receivedAt: email.receivedAt });
  return { outcome: result.code, eventId: match.config.eventId };
}

/** Test seam + production path: process a batch, returning the uids that are safe to mark as read. */
export async function processInboxBatch(emails: (InboundEmail & { uid: string })[]): Promise<{ done: string[]; outcomes: InboundOutcome[] }> {
  const done: string[] = [];
  const outcomes: InboundOutcome[] = [];
  for (const e of [...emails].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))) {
    try {
      outcomes.push(await processInboundEmail(e));
      done.push(e.uid); // one bad email never blocks the rest; failures stay unread and are retried next poll
    } catch (err) {
      outcomes.push({ outcome: `ERROR: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
  return { done, outcomes };
}

let polling: Promise<InboxResult> | null = null;
let lastPoll = 0;

export async function pollInbox(): Promise<InboxResult> {
  if (!getConfig().gmail.configured) return { polled: false, processed: 0 };
  if (polling) return polling;
  polling = (async () => {
    const { openInbox } = await import("../email/gmail-inbound");
    const inbox = await openInbox();
    try {
      const { done, outcomes } = await processInboxBatch(inbox.emails);
      await inbox.markSeen(done);
      return { polled: true, processed: done.length, found: inbox.emails.length, outcomes: outcomes.map((o) => o.outcome) };
    } finally {
      await inbox.close();
      lastPoll = Date.now();
    }
  })().finally(() => { polling = null; });
  return polling;
}

/** Lazy poll for dashboards: at most once every 20 s; never throws. */
export async function maybePollInbox(): Promise<void> {
  if (!getConfig().gmail.configured || Date.now() - lastPoll < 20_000) return;
  lastPoll = Date.now();
  await pollInbox().catch(() => undefined);
}
