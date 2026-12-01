import { ok, route } from "@/lib/api";
import { allocate, partiesFromGuests } from "@/lib/engine/allocation-engine";
import { getEventFresh } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";

/**
 * What-if capacity planner. Query: capacity=<n>, extra=<seats,seats,...> (hypothetical additional parties, VIP with "v" suffix e.g. 3v).
 * Never persists anything and never touches the official report.
 */
export const GET = route<{ eventId: string }>(async (req, { eventId }) => {
  const s = await getEventFresh(eventId);
  const q = new URL(req.url).searchParams;
  const capacity = Math.max(1, Math.min(10_000, Number(q.get("capacity")) || s.config.venueCapacity));
  const parties = partiesFromGuests(s.guests.filter((g) => g.status === "ATTENDING" || g.status === "WAITLISTED"));
  const extra = (q.get("extra") ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 50);
  extra.forEach((x, i) => {
    const seats = parseInt(x, 10);
    if (seats > 0 && seats <= 50) parties.push({ guestId: `HYPO-${i + 1}`, vip: x.toLowerCase().endsWith("v"), confirmedAt: new Date(Date.UTC(2100, 0, 1, 0, i)).toISOString(), requestedSeats: seats });
  });
  const allocations = allocate(parties, capacity);
  const used = allocations.reduce((a, b) => a + b.allocatedSeats, 0);
  return ok({
    simulation: true, note: "What-if only. The official report and persisted allocation are not changed.",
    capacity, official: { capacity: s.config.venueCapacity }, allocations, seatsUsed: used,
    requestedSeats: allocations.reduce((a, b) => a + b.requestedSeats, 0), remaining: capacity - used,
    waitlistedSeats: allocations.filter((a) => a.decision === "WAITLISTED").reduce((a, b) => a + b.requestedSeats, 0),
  });
});
