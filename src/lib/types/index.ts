// Core domain types for Basil & Brass. The engine depends only on these — never on UI, HTTP or vendors.

export type Mode = "LIVE" | "SIMULATION";

export type GuestStatus =
  | "INVITED"
  | "AWAITING_RESPONSE"
  | "ATTENDING"
  | "DECLINED"
  | "CLARIFICATION_REQUIRED"
  | "NO_REPLY"
  | "WAITLISTED"
  | "DO_NOT_CONTACT";

export type EventStatus = "DRAFT" | "RUNNING" | "CLOSED";

export type DietaryType = "allergy" | "preference" | "restriction" | "unknown";
export type Person = "guest" | "plus_one";

export interface DietaryItem {
  person: Person;
  requirement: string;
  type: DietaryType;
  category: string; // derived deterministically, see engine/dietary.ts
}

export type Attendance = "attending" | "declined" | "unclear";
export type Intent = "clear" | "unclear" | "opt_out";

/** Result of interpreting one free-text reply. Produced by Gemini or the deterministic fallback. */
export interface Classification {
  attendance: Attendance;
  plus_ones: number;
  dietary_requirements: { person: Person; requirement: string; type: DietaryType }[];
  intent: Intent;
  confidence: number;
  reason: string;
}

export type ClassifierSource = "gemini" | "simulation-heuristic" | "heuristic-fallback" | "opt-out-guard";

export interface Guest {
  guestId: string;
  name: string;
  email: string;
  vip: boolean;
  status: GuestStatus;
  plusOnes: number;
  dietary: DietaryItem[];
  /** Timestamp of the clear reply that produced the current attendance decision (allocation order). */
  confirmedAt: string | null;
  firstReplyAt: string | null;
  lastReplyAt: string | null;
  invitedAt: string | null;
  reminderCount: number;
  clarificationCount: number;
  resolutionReason: string | null;
  optedOut: boolean;
  waitlistReason: string | null;
}

export interface EventConfig {
  eventId: string;
  eventName: string;
  venueCapacity: number;
  hostEmail: string;
  reminderGapMinutes: number;
  rsvpWindowMinutes: number;
}

export type MessageKind =
  | "INVITATION"
  | "REMINDER"
  | "CLARIFICATION"
  | "WAITLIST_NOTICE"
  | "ESCALATION"
  | "FINAL_REPORT"
  | "VALIDATION_ERROR";

export type DeliveryStatus = "queued" | "sent" | "delivered" | "failed" | "bounced" | "simulated";

export interface OutboundMessage {
  id: string;
  kind: MessageKind;
  guestId: string | null; // null for host messages
  to: string;
  subject: string;
  text: string;
  html: string;
  status: DeliveryStatus;
  idempotencyKey: string;
  providerId: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
}

export type InboundProcessing =
  | "processed"
  | "pending_ai" // Gemini unavailable — retried by the scheduler
  | "ignored_opted_out"
  | "ignored_closed"
  | "ignored_no_change"
  | "needs_review"
  | "rejected_unknown_sender";

export interface InboundMessage {
  id: string;
  externalId: string | null; // webhook id for dedupe
  guestId: string | null;
  from: string;
  subject: string;
  body: string; // original, preserved verbatim
  receivedAt: string;
  processing: InboundProcessing;
  classification: Classification | null;
  classifierSource: ClassifierSource | null;
  attempts: number;
  note: string | null;
}

export type JobKind = "REMINDER" | "CLOSE";
export interface ScheduledJob {
  id: string;
  kind: JobKind;
  round: number; // reminder round 1..2, 0 for close
  runAt: string;
  status: "pending" | "done" | "skipped";
  idempotencyKey: string;
  ranAt: string | null;
}

export interface Escalation {
  guestId: string;
  createdAt: string;
  reason: "no_response" | "unclear_unresolved";
}

export interface Allocation {
  guestId: string;
  vip: boolean;
  requestedSeats: number;
  allocatedSeats: number;
  decision: "ALLOCATED" | "WAITLISTED";
  order: number;
  reason: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  type: string;
  guestId: string | null;
  message: string;
  data?: Record<string, unknown>;
}

export interface FinalReport {
  subject: string;
  body: string;
  totalHeadcount: number;
  generatedAt: string;
  lines: { guestId: string; status: string; seats: number }[];
  dietary: Record<string, number>;
}

export interface EventState {
  id: string; // internal uuid
  mode: Mode;
  isSample: boolean;
  config: EventConfig;
  status: EventStatus;
  createdAt: string;
  startedAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
  /** Simulation clock (ISO). In LIVE mode the wall clock is used and this mirrors the last tick. */
  clock: string;
  guests: Guest[];
  outbound: OutboundMessage[];
  inbound: InboundMessage[];
  jobs: ScheduledJob[];
  escalations: Escalation[];
  allocations: Allocation[];
  audit: AuditEntry[];
  report: FinalReport | null;
  version: number;
}
