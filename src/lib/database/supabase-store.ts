import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { EventState, Guest, InboundMessage, OutboundMessage } from "../types";
import { DuplicateEventError, VersionConflictError, type Store } from "./store";

/** Deterministic UUID so repeated saves upsert the same row. */
const stableUuid = (...parts: string[]) => {
  const h = createHash("sha1").update(parts.join("|")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function toPayload(s: EventState) {
  const ev = s.id;
  return {
    event: {
      id: ev, event_id: s.config.eventId, mode: s.mode, is_sample: s.isSample, status: s.status, event_name: s.config.eventName,
      venue_capacity: s.config.venueCapacity, host_email: s.config.hostEmail, reminder_gap_minutes: s.config.reminderGapMinutes,
      rsvp_window_minutes: s.config.rsvpWindowMinutes, created_at: s.createdAt, started_at: s.startedAt, closes_at: s.closesAt,
      closed_at: s.closedAt, sim_clock: s.clock, report: s.report,
    },
    guests: s.guests.map((g, i) => ({
      position: i, id: stableUuid(ev, g.guestId), event_uuid: ev, guest_id: g.guestId, name: g.name, email: g.email, vip: g.vip, status: g.status,
      plus_ones: g.plusOnes, confirmed_at: g.confirmedAt, first_reply_at: g.firstReplyAt, last_reply_at: g.lastReplyAt, invited_at: g.invitedAt,
      reminder_count: g.reminderCount, clarification_count: g.clarificationCount, resolution_reason: g.resolutionReason,
      opted_out: g.optedOut, waitlist_reason: g.waitlistReason,
    })),
    dietary: s.guests.flatMap((g) =>
      g.dietary.map((d) => ({ id: stableUuid(ev, g.guestId, d.person, d.requirement), event_uuid: ev, guest_id: g.guestId, person: d.person, requirement: d.requirement, type: d.type, category: d.category })),
    ),
    outbound: s.outbound.map((m) => ({
      id: m.id, event_uuid: ev, kind: m.kind, guest_id: m.guestId, to_email: m.to, subject: m.subject, body_text: m.text, body_html: m.html,
      status: m.status, idempotency_key: m.idempotencyKey, provider_id: m.providerId, error: m.error, attempts: m.attempts, created_at: m.createdAt,
    })),
    invitations: s.outbound.filter((m) => m.kind === "INVITATION" && m.status !== "failed" && m.guestId).map((m) => ({ id: stableUuid(ev, "inv", m.guestId!), event_uuid: ev, guest_id: m.guestId, outbound_message_id: m.id, sent_at: m.createdAt })),
    inbound: s.inbound.map((m) => ({
      id: m.id, event_uuid: ev, external_id: m.externalId, guest_id: m.guestId, from_email: m.from, subject: m.subject, body: m.body,
      received_at: m.receivedAt, processing: m.processing, classification: m.classification, classifier_source: m.classifierSource, attempts: m.attempts, note: m.note,
    })),
    responses: s.inbound.filter((m) => m.classification && m.guestId).map((m) => ({
      id: m.id, event_uuid: ev, guest_id: m.guestId, attendance: m.classification!.attendance, plus_ones: m.classification!.plus_ones,
      intent: m.classification!.intent, confidence: m.classification!.confidence, reason: m.classification!.reason, source: m.classifierSource, created_at: m.receivedAt,
    })),
    jobs: s.jobs.map((j) => ({ id: j.id, event_uuid: ev, kind: j.kind, round: j.round, run_at: j.runAt, status: j.status, idempotency_key: j.idempotencyKey, ran_at: j.ranAt })),
    escalations: s.escalations.map((x) => ({ id: stableUuid(ev, "esc", x.guestId), event_uuid: ev, guest_id: x.guestId, reason: x.reason, created_at: x.createdAt })),
    allocations: s.allocations.map((a) => ({ id: stableUuid(ev, "alloc", a.guestId), event_uuid: ev, guest_id: a.guestId, vip: a.vip, requested_seats: a.requestedSeats, allocated_seats: a.allocatedSeats, decision: a.decision, alloc_order: a.order, reason: a.reason })),
    audit: s.audit.map((a) => ({ id: a.id, event_uuid: ev, at: a.at, type: a.type, guest_id: a.guestId, message: a.message, data: a.data ?? null })),
  };
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

function fromRows(e: Row, r: { guests: Row[]; dietary: Row[]; outbound: Row[]; inbound: Row[]; jobs: Row[]; escalations: Row[]; allocations: Row[]; audit: Row[] }): EventState {
  const guests: Guest[] = r.guests.map((g) => ({
    guestId: g.guest_id, name: g.name, email: g.email, vip: g.vip, status: g.status, plusOnes: g.plus_ones,
    dietary: r.dietary.filter((d) => d.guest_id === g.guest_id).map((d) => ({ person: d.person, requirement: d.requirement, type: d.type, category: d.category })),
    confirmedAt: iso(g.confirmed_at), firstReplyAt: iso(g.first_reply_at), lastReplyAt: iso(g.last_reply_at), invitedAt: iso(g.invited_at),
    reminderCount: g.reminder_count, clarificationCount: g.clarification_count, resolutionReason: g.resolution_reason, optedOut: g.opted_out, waitlistReason: g.waitlist_reason,
  }));
  const pos = new Map(r.guests.map((g) => [g.guest_id as string, (g.position as number) ?? 0]));
  guests.sort((a, b) => (pos.get(a.guestId) ?? 0) - (pos.get(b.guestId) ?? 0));
  return {
    id: e.id, mode: e.mode, isSample: e.is_sample, status: e.status,
    config: { eventId: e.event_id, eventName: e.event_name, venueCapacity: e.venue_capacity, hostEmail: e.host_email, reminderGapMinutes: e.reminder_gap_minutes, rsvpWindowMinutes: e.rsvp_window_minutes },
    createdAt: iso(e.created_at)!, startedAt: iso(e.started_at), closesAt: iso(e.closes_at), closedAt: iso(e.closed_at), clock: iso(e.sim_clock)!,
    guests,
    outbound: r.outbound.map((m): OutboundMessage => ({ id: m.id, kind: m.kind, guestId: m.guest_id, to: m.to_email, subject: m.subject, text: m.body_text, html: m.body_html, status: m.status, idempotencyKey: m.idempotency_key, providerId: m.provider_id, error: m.error, attempts: m.attempts, createdAt: iso(m.created_at)! })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    inbound: r.inbound.map((m): InboundMessage => ({ id: m.id, externalId: m.external_id, guestId: m.guest_id, from: m.from_email, subject: m.subject, body: m.body, receivedAt: iso(m.received_at)!, processing: m.processing, classification: m.classification, classifierSource: m.classifier_source, attempts: m.attempts, note: m.note })).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)),
    jobs: r.jobs.map((j) => ({ id: j.id, kind: j.kind, round: j.round, runAt: iso(j.run_at)!, status: j.status, idempotencyKey: j.idempotency_key, ranAt: iso(j.ran_at) })),
    escalations: r.escalations.map((x) => ({ guestId: x.guest_id, createdAt: iso(x.created_at)!, reason: x.reason })),
    allocations: r.allocations.map((a) => ({ guestId: a.guest_id, vip: a.vip, requestedSeats: a.requested_seats, allocatedSeats: a.allocated_seats, decision: a.decision, order: a.alloc_order, reason: a.reason })).sort((a, b) => a.order - b.order),
    audit: r.audit.map((a) => ({ id: a.id, at: iso(a.at)!, type: a.type, guestId: a.guest_id, message: a.message, data: a.data ?? undefined })).sort((a, b) => a.at.localeCompare(b.at)),
    report: e.report ?? null,
    version: e.version,
  };
}

export class SupabaseStore implements Store {
  readonly kind = "supabase" as const;
  private db: SupabaseClient;

  constructor() {
    this.db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  /** Reads every row of `table` for these events. Pages through PostgREST's 1,000-row response cap so nothing is silently truncated. */
  private async fetchAll(table: string, ids: string[]): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.db.from(table).select("*").in("event_uuid", ids).order("id").range(from, from + 999);
      if (error) throw new Error(`Database read failed (${table}): ${error.message}`);
      out.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000) return out;
    }
  }

  /** Hydrates many events with ONE query per table (not per event). */
  private async hydrateMany(events: Row[]): Promise<EventState[]> {
    if (!events.length) return [];
    const ids = events.map((e) => e.id as string);
    const [guests, dietary, outbound, inbound, jobs, escalations, allocations, audit] = await Promise.all(
      ["guests", "dietary_requirements", "outbound_messages", "inbound_messages", "scheduled_jobs", "event_escalations", "capacity_allocations", "audit_logs"].map((t) => this.fetchAll(t, ids)),
    );
    const by = (rows: Row[], id: string) => rows.filter((r) => r.event_uuid === id);
    return events.map((e) => fromRows(e, { guests: by(guests, e.id), dietary: by(dietary, e.id), outbound: by(outbound, e.id), inbound: by(inbound, e.id), jobs: by(jobs, e.id), escalations: by(escalations, e.id), allocations: by(allocations, e.id), audit: by(audit, e.id) }));
  }

  private async hydrate(e: Row): Promise<EventState> {
    return (await this.hydrateMany([e]))[0];
  }

  async list(): Promise<EventState[]> {
    const { data, error } = await this.db.from("events").select("*").order("created_at", { ascending: false });
    if (error) throw new Error(`Database read failed (events): ${error.message}`);
    return this.hydrateMany(data ?? []);
  }

  async listActive(): Promise<EventState[]> {
    const { data, error } = await this.db.from("events").select("*").eq("mode", "LIVE").eq("status", "RUNNING");
    if (error) throw new Error(`Database read failed (events): ${error.message}`);
    return this.hydrateMany(data ?? []);
  }

  async get(eventId: string): Promise<EventState | null> {
    const { data, error } = await this.db.from("events").select("*").ilike("event_id", eventId).maybeSingle();
    if (error) throw new Error(`Database read failed (events): ${error.message}`);
    return data ? this.hydrate(data) : null;
  }

  async create(state: EventState): Promise<void> {
    const existing = await this.get(state.config.eventId);
    if (existing) throw new DuplicateEventError(`Event ${state.config.eventId} already exists.`);
    const { error } = await this.db.rpc("bb_save_event", { p: toPayload(state), p_expected_version: 0 });
    if (error) {
      if (/duplicate key|23505/.test(error.message) || error.code === "23505") throw new DuplicateEventError(`Event ${state.config.eventId} already exists.`);
      throw new Error(`Database write failed: ${error.message}`);
    }
  }

  async save(state: EventState): Promise<void> {
    const { data, error } = await this.db.rpc("bb_save_event", { p: toPayload(state), p_expected_version: state.version });
    if (error) {
      if (/version_conflict/.test(error.message)) throw new VersionConflictError("Event was modified concurrently.");
      throw new Error(`Database write failed: ${error.message}`);
    }
    state.version = typeof data === "number" ? data : state.version + 1;
  }

  async rename(eventId: string, newEventId: string): Promise<void> {
    const { error } = await this.db.from("events").update({ event_id: newEventId }).ilike("event_id", eventId);
    if (error) throw new Error(`Database update failed: ${error.message}`);
  }

  async remove(eventId: string): Promise<void> {
    const { error } = await this.db.from("events").delete().ilike("event_id", eventId);
    if (error) throw new Error(`Database delete failed: ${error.message}`);
  }
}
