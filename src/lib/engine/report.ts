import type { EventState, FinalReport, GuestStatus } from "../types";
import { CORE_DIETARY_CATEGORIES, summariseDietary } from "./dietary";

export const OPT_OUT_REPORT_STATUS = "DO_NOT_CONTACT"; // change here if the evaluator contract needs a different label

function reportStatus(s: GuestStatus): string {
  switch (s) {
    case "ATTENDING": return "ATTENDING";
    case "DECLINED": return "DECLINED";
    case "WAITLISTED": return "WAITLISTED";
    case "DO_NOT_CONTACT": return OPT_OUT_REPORT_STATUS;
    default: return "NO_REPLY";
  }
}

/** Pure function of persisted state (guests + allocations) — therefore reproducible at any time. */
export function buildFinalReport(state: EventState, generatedAt?: string): FinalReport {
  const alloc = new Map(state.allocations.map((a) => [a.guestId, a]));
  const lines = state.guests.map((g) => {
    const status = reportStatus(g.status);
    const seats = status === "ATTENDING" ? (alloc.get(g.guestId)?.allocatedSeats ?? 1 + g.plusOnes) : 0;
    return { guestId: g.guestId, status, seats };
  });
  const total = lines.reduce((s, l) => s + l.seats, 0);
  const admitted = state.guests.filter((g) => g.status === "ATTENDING");
  const dietary = summariseDietary(admitted);
  const names = [...CORE_DIETARY_CATEGORIES.map(String), ...Object.keys(dietary).filter((k) => !(CORE_DIETARY_CATEGORIES as readonly string[]).includes(k) && dietary[k] > 0).sort()];

  const waitlisted = state.guests.filter((g) => g.status === "WAITLISTED");
  const notes: string[] = [];
  if (waitlisted.length)
    notes.push(`Waitlisted parties were not seated and were told so by email: ${waitlisted.map((g) => `${g.guestId} (party of ${1 + g.plusOnes})`).join(", ")}.`);
  if (state.escalations.length)
    notes.push(`VIPs without a confirmed reply were left out of the headcount and escalated to you separately: ${state.escalations.map((e) => e.guestId).join(", ")}.`);
  const unresolved = state.inbound.filter((m) => m.processing === "needs_review" || m.processing === "pending_ai").length;
  if (unresolved) notes.push(`${unresolved} guest repl${unresolved === 1 ? "y" : "ies"} could not be interpreted automatically and ${unresolved === 1 ? "needs" : "need"} a manual look.`);
  const allergyGuests = admitted.filter((g) => g.dietary.some((d) => d.category === "Allergies")).map((g) => g.guestId);
  if (allergyGuests.length) notes.push(`Allergy alert — please pass this on to the caterer yourself for guest IDs ${allergyGuests.join(", ")}. Allergies are never treated as preferences.`);

  const body = [
    `Final headcount for ${state.config.eventName} (${state.config.eventId}). Each line below gives the guest ID, their status and the seats allocated to that guest's party (guest plus plus-ones).`,
    "",
    ...lines.map((l) => `${l.guestId} | ${l.status} | ${l.seats}`),
    "",
    `TOTAL HEADCOUNT: ${total}`,
    "DIETARY SUMMARY:",
    ...names.map((n) => `${n}: ${dietary[n] ?? 0}`),
    ...(notes.length ? ["", "NOTES FOR THE HOST", ...notes.map((n) => `- ${n}`)] : []),
  ].join("\n");

  return {
    subject: `[${state.config.eventId}] Final headcount`,
    body,
    totalHeadcount: total,
    generatedAt: generatedAt ?? state.closedAt ?? state.clock,
    lines,
    dietary,
  };
}
