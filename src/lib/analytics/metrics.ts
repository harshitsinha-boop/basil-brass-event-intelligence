import { allocate, partiesFromGuests } from "../engine/allocation-engine";
import type { Allocation, DietaryItem, EventState, Guest } from "../types";

export const HISTORICAL_COST_MIN = 40_000;
export const HISTORICAL_COST_MAX = 60_000;
export const HISTORICAL_ERROR_RATE = 1 / 3; // "one event in three" — from the business brief

/** Allocation as it stands: final after closure, otherwise a non-binding projection of current confirmations. */
export function currentAllocation(state: EventState): { allocations: Allocation[]; projected: boolean } {
  if (state.status === "CLOSED") return { allocations: state.allocations, projected: false };
  return { allocations: allocate(partiesFromGuests(state.guests.filter((g) => g.status === "ATTENDING")), state.config.venueCapacity), projected: true };
}

const pendingStatuses = new Set(["INVITED", "AWAITING_RESPONSE"]);
export const isPending = (g: Guest) => pendingStatuses.has(g.status);

export interface EventMetrics {
  total: number;
  byStatus: Record<string, number>;
  attendingGuests: number;
  confirmedSeats: number;
  requestedSeats: number;
  remainingSeats: number;
  waitlistedParties: number;
  waitlistedSeats: number;
  pending: number;
  clarification: number;
  vipTotal: number;
  vipAttention: number; // VIPs unresolved (pending/clarification) or escalated
  vipSeats: number;
  vipResponded: number;
  responded: number;
  invitationsSent: number;
  remindersSent: number;
  clarificationsSent: number;
  emailFailures: number;
  outboundTotal: number;
  autoInterpreted: number;
  exceptions: number;
  capacity: number;
  utilisation: number;
  projected: boolean;
}

export function eventMetrics(state: EventState): EventMetrics {
  const g = state.guests;
  const { allocations, projected } = currentAllocation(state);
  const byStatus: Record<string, number> = {};
  for (const x of g) byStatus[x.status] = (byStatus[x.status] ?? 0) + 1;
  const confirmedSeats = allocations.reduce((s, a) => s + a.allocatedSeats, 0);
  const waitlistedAllocs = allocations.filter((a) => a.decision === "WAITLISTED");
  const vips = g.filter((x) => x.vip);
  const vipAllocSeats = allocations.filter((a) => a.vip).reduce((s, a) => s + a.allocatedSeats, 0);
  const vipUnresolved = vips.filter((x) => isPending(x) || x.status === "CLARIFICATION_REQUIRED" || state.escalations.some((e) => e.guestId === x.guestId));
  const failed = state.outbound.filter((m) => m.status === "failed" || m.status === "bounced");
  const count = (k: string) => state.outbound.filter((m) => m.kind === k && m.status !== "failed").length;
  const needsReview = state.inbound.filter((m) => m.processing === "needs_review" || m.processing === "pending_ai").length;
  const clarif = g.filter((x) => x.status === "CLARIFICATION_REQUIRED").length;
  return {
    total: g.length,
    byStatus,
    attendingGuests: g.filter((x) => x.status === "ATTENDING").length,
    confirmedSeats,
    requestedSeats: allocations.reduce((s, a) => s + a.requestedSeats, 0),
    remainingSeats: Math.max(0, state.config.venueCapacity - confirmedSeats),
    waitlistedParties: waitlistedAllocs.length,
    waitlistedSeats: waitlistedAllocs.reduce((s, a) => s + a.requestedSeats, 0),
    pending: g.filter(isPending).length,
    clarification: clarif,
    vipTotal: vips.length,
    vipAttention: vipUnresolved.length,
    vipSeats: vipAllocSeats,
    vipResponded: vips.filter((x) => x.lastReplyAt).length,
    responded: g.filter((x) => x.lastReplyAt).length,
    invitationsSent: count("INVITATION"),
    remindersSent: count("REMINDER"),
    clarificationsSent: count("CLARIFICATION"),
    emailFailures: failed.length,
    outboundTotal: state.outbound.length,
    autoInterpreted: state.inbound.filter((m) => m.classification).length,
    exceptions: clarif + vipUnresolved.length + failed.length + needsReview,
    capacity: state.config.venueCapacity,
    utilisation: state.config.venueCapacity ? confirmedSeats / state.config.venueCapacity : 0,
    projected,
  };
}

// ─────────────────────────── Risk ───────────────────────────
export type RiskCategory = "LOW" | "MODERATE" | "HIGH";
export interface RiskComponent { key: string; label: string; weight: number; value: number; points: number; detail: string }
export interface RiskResult { score: number; category: RiskCategory; reason: string; components: RiskComponent[] }

export const RISK_WEIGHTS = { pending: 35, vip: 25, ambiguous: 15, capacity: 15, comms: 10 } as const;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Transparent, rule-based, 0–100. Same inputs always give the same score; no AI involved. */
export function riskScore(state: EventState): RiskResult {
  const m = eventMetrics(state);
  const pendingPct = m.total ? m.pending / m.total : 0;
  const vipUnanswered = m.vipAttention;
  const vipFrac = m.vipTotal ? vipUnanswered / m.vipTotal : 0;
  const ambiguousFrac = m.total ? (m.clarification + state.guests.filter((x) => x.resolutionReason === "unclear_after_clarification").length) / m.total : 0;
  // capacity pressure: 0 at <=80% requested, 1 at >=110% requested
  const reqRatio = state.config.venueCapacity ? m.requestedSeats / state.config.venueCapacity : 0;
  const capFrac = clamp01((reqRatio - 0.8) / 0.3);
  const commsFrac = m.outboundTotal ? clamp01(m.emailFailures / m.outboundTotal / 0.1) : 0;

  const W = RISK_WEIGHTS;
  const components: RiskComponent[] = [
    { key: "pending", label: "Pending RSVPs", weight: W.pending, value: pendingPct, points: W.pending * pendingPct, detail: `${m.pending} of ${m.total} guests unanswered` },
    { key: "vip", label: "Unanswered VIPs", weight: W.vip, value: vipFrac, points: W.vip * vipFrac, detail: `${vipUnanswered} of ${m.vipTotal} VIPs unresolved` },
    { key: "ambiguous", label: "Ambiguous replies", weight: W.ambiguous, value: clamp01(ambiguousFrac / 0.2), points: W.ambiguous * clamp01(ambiguousFrac / 0.2), detail: `${Math.round(ambiguousFrac * 100)}% of guests unclear` },
    { key: "capacity", label: "Capacity pressure", weight: W.capacity, value: capFrac, points: W.capacity * capFrac, detail: `${m.requestedSeats} seats requested for ${state.config.venueCapacity}` },
    { key: "comms", label: "Communication failures", weight: W.comms, value: commsFrac, points: W.comms * commsFrac, detail: `${m.emailFailures} of ${m.outboundTotal} emails failed` },
  ];
  const score = Math.round(components.reduce((s, c) => s + c.points, 0));
  const category: RiskCategory = score >= 55 ? "HIGH" : score >= 25 ? "MODERATE" : "LOW";

  const bits: string[] = [];
  if (vipUnanswered) bits.push(`${vipUnanswered} VIP${vipUnanswered === 1 ? " has" : "s have"} not responded`);
  if (m.pending) bits.push(`${m.pending} guest${m.pending === 1 ? " remains" : "s remain"} unconfirmed`);
  if (m.clarification) bits.push(`${m.clarification} reply${m.clarification === 1 ? " is" : "ies are"} ambiguous`);
  if (capFrac > 0) bits.push(`seat requests are at ${Math.round(reqRatio * 100)}% of capacity`);
  if (m.emailFailures) bits.push(`${m.emailFailures} email${m.emailFailures === 1 ? "" : "s"} failed to deliver`);
  const label = category === "HIGH" ? "High attention required" : category === "MODERATE" ? "Moderate attention" : "On track";
  const reason = bits.length ? `${label}: ${bits.slice(0, 3).join(" and ")}.` : `${label}: no open issues.`;
  return { score, category, reason, components };
}

// ─────────────────────────── Financial ───────────────────────────
export interface FinancialImpact {
  historical: { min: number; max: number; errorRate: number; note: string };
  calculated: { eventsProcessed: number; eventsRequiringAttention: number; sampleEvents: number };
  estimate: { exposureMin: number; exposureMax: number; baselineMin: number; baselineMax: number; note: string };
  disclaimer: string;
}

export function financialImpact(states: EventState[]): FinancialImpact {
  const real = states.filter((s) => !s.isSample);
  const scope = real.length ? real : states; // fall back to sample data, clearly labelled in the UI
  const attention = scope.filter((s) => s.status !== "DRAFT" && (riskScore(s).category !== "LOW" || s.escalations.length > 0));
  const processed = scope.filter((s) => s.status !== "DRAFT").length;
  return {
    historical: { min: HISTORICAL_COST_MIN, max: HISTORICAL_COST_MAX, errorRate: HISTORICAL_ERROR_RATE, note: "From the business brief: about 1 in 3 events had a wrong headcount, costing ₹40,000–₹60,000 each in catering over-orders." },
    calculated: { eventsProcessed: processed, eventsRequiringAttention: attention.length, sampleEvents: states.filter((s) => s.isSample).length },
    estimate: {
      exposureMin: attention.length * HISTORICAL_COST_MIN,
      exposureMax: attention.length * HISTORICAL_COST_MAX,
      baselineMin: Math.round(processed * HISTORICAL_ERROR_RATE * HISTORICAL_COST_MIN),
      baselineMax: Math.round(processed * HISTORICAL_ERROR_RATE * HISTORICAL_COST_MAX),
      note: "Exposure assumes every event needing attention ended with a wrong headcount. Baseline applies the historical 1-in-3 rate to events processed. Both are estimates, not results.",
    },
    disclaimer: "No savings are claimed: there is not yet enough evidence to attribute avoided costs to this platform.",
  };
}

// ─────────────────────────── Dietary overview ───────────────────────────
export interface DietaryEntry { guestId: string; name: string; person: "guest" | "plus_one"; requirement: string; type: DietItemType }
type DietItemType = DietaryItem["type"];
export interface DietaryGroup { category: string; people: number; allergy: boolean; entries: DietaryEntry[] }
export interface DietaryOverview { admitted: DietaryGroup[]; waitlisted: DietaryGroup[]; allergyAlerts: DietaryEntry[]; admittedPeopleWithNeeds: number; projected: boolean }

function groupDietary(guests: Guest[]): DietaryGroup[] {
  const map = new Map<string, DietaryGroup>();
  const persons = new Map<string, Set<string>>();
  for (const g of guests)
    for (const d of g.dietary) {
      const grp = map.get(d.category) ?? { category: d.category, people: 0, allergy: d.category === "Allergies", entries: [] };
      grp.entries.push({ guestId: g.guestId, name: g.name, person: d.person, requirement: d.requirement, type: d.type });
      map.set(d.category, grp);
      const set = persons.get(d.category) ?? new Set<string>();
      set.add(`${g.guestId}|${d.person}`);
      persons.set(d.category, set);
    }
  for (const [k, grp] of map) grp.people = persons.get(k)!.size;
  return [...map.values()].sort((a, b) => (b.allergy ? 1 : 0) - (a.allergy ? 1 : 0) || b.people - a.people);
}

export function dietaryOverview(state: EventState): DietaryOverview {
  const { allocations, projected } = currentAllocation(state);
  const seated = new Set(allocations.filter((a) => a.decision === "ALLOCATED").map((a) => a.guestId));
  const wait = new Set(allocations.filter((a) => a.decision === "WAITLISTED").map((a) => a.guestId));
  const admittedGuests = state.guests.filter((g) => seated.has(g.guestId));
  const waitGuests = state.guests.filter((g) => wait.has(g.guestId));
  const admitted = groupDietary(admittedGuests);
  const allergyAlerts = admitted.find((x) => x.allergy)?.entries ?? [];
  const people = new Set<string>();
  for (const g of admittedGuests) for (const d of g.dietary) people.add(`${g.guestId}|${d.person}`);
  return { admitted, waitlisted: groupDietary(waitGuests), allergyAlerts, admittedPeopleWithNeeds: people.size, projected };
}

// ─────────────────────────── Portfolio ───────────────────────────
export interface AttentionItem { eventId: string; severity: "high" | "medium" | "low"; kind: string; message: string }

export function attentionItems(states: EventState[]): AttentionItem[] {
  const out: AttentionItem[] = [];
  for (const s of states) {
    if (s.status === "DRAFT") continue;
    const m = eventMetrics(s);
    const id = s.config.eventId;
    if (s.status === "RUNNING") {
      if (m.vipAttention) out.push({ eventId: id, severity: "high", kind: "vip", message: `${m.vipAttention} VIP${m.vipAttention === 1 ? "" : "s"} without a clear response` });
      if (m.clarification) out.push({ eventId: id, severity: "medium", kind: "ambiguous", message: `${m.clarification} ambiguous response${m.clarification === 1 ? "" : "s"} awaiting clarification` });
      if (m.requestedSeats > m.capacity) out.push({ eventId: id, severity: "medium", kind: "capacity", message: `Seat requests (${m.requestedSeats}) exceed capacity (${m.capacity}) — ${m.waitlistedParties} part${m.waitlistedParties === 1 ? "y" : "ies"} will be waitlisted` });
      else if (m.capacity && m.requestedSeats / m.capacity >= 0.9) out.push({ eventId: id, severity: "low", kind: "capacity", message: `Capacity pressure: ${m.requestedSeats} of ${m.capacity} seats requested` });
      if (s.closesAt) {
        const left = (Date.parse(s.closesAt) - Date.parse(s.mode === "SIMULATION" ? s.clock : new Date().toISOString())) / 60000;
        if (left <= Math.max(10, s.config.rsvpWindowMinutes * 0.25) && left > 0) out.push({ eventId: id, severity: "medium", kind: "closing", message: `RSVP window closes in ${Math.max(1, Math.round(left))} min with ${m.pending} unanswered` });
      }
    }
    if (m.emailFailures) out.push({ eventId: id, severity: "high", kind: "delivery", message: `${m.emailFailures} email${m.emailFailures === 1 ? "" : "s"} failed to deliver` });
    const nr = s.inbound.filter((x) => x.processing === "needs_review" || x.processing === "pending_ai").length;
    if (nr) out.push({ eventId: id, severity: "high", kind: "ai", message: `${nr} repl${nr === 1 ? "y" : "ies"} waiting for AI interpretation or review` });
    if (s.status === "CLOSED" && s.escalations.length) out.push({ eventId: id, severity: "high", kind: "escalation", message: `${s.escalations.length} VIP escalation${s.escalations.length === 1 ? "" : "s"} awaiting the host's decision` });
  }
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
