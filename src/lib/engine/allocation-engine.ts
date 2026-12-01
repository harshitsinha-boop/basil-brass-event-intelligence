import type { Allocation, Guest } from "../types";

export interface Party {
  guestId: string;
  vip: boolean;
  confirmedAt: string;
  requestedSeats: number; // 1 + plus_ones
}

/**
 * Deterministic capacity allocation.
 *  1. VIP parties first (by reply timestamp, then guest id), then non-VIP parties (same ordering).
 *  2. A party (guest + plus-ones) is never split: it is fully seated or fully waitlisted.
 *  3. Capacity is never exceeded. A later, smaller party may still fit after a larger one was waitlisted.
 */
export function allocate(parties: Party[], capacity: number): Allocation[] {
  const ordered = [...parties].sort((a, b) => {
    if (a.vip !== b.vip) return a.vip ? -1 : 1;
    const t = Date.parse(a.confirmedAt) - Date.parse(b.confirmedAt);
    if (t !== 0) return t;
    return a.guestId.localeCompare(b.guestId);
  });
  let remaining = Math.max(0, Math.floor(capacity));
  return ordered.map((p, i) => {
    if (p.requestedSeats <= remaining) {
      remaining -= p.requestedSeats;
      return {
        guestId: p.guestId,
        vip: p.vip,
        requestedSeats: p.requestedSeats,
        allocatedSeats: p.requestedSeats,
        decision: "ALLOCATED" as const,
        order: i + 1,
        reason: p.vip ? "VIP party seated first" : "Seated in reply order",
      };
    }
    return {
      guestId: p.guestId,
      vip: p.vip,
      requestedSeats: p.requestedSeats,
      allocatedSeats: 0,
      decision: "WAITLISTED" as const,
      order: i + 1,
      reason:
        `Party of ${p.requestedSeats} does not fit: only ${remaining} seat${remaining === 1 ? "" : "s"} left when this party's turn came. ` +
        `Parties are never split.`,
    };
  });
}

export function partiesFromGuests(guests: Guest[]): Party[] {
  return guests
    .filter((g) => g.status === "ATTENDING" || g.status === "WAITLISTED")
    .map((g) => ({
      guestId: g.guestId,
      vip: g.vip,
      confirmedAt: g.confirmedAt ?? g.lastReplyAt ?? new Date(0).toISOString(),
      requestedSeats: 1 + g.plusOnes,
    }));
}

export function seatsUsed(allocs: Allocation[]): number {
  return allocs.reduce((s, a) => s + a.allocatedSeats, 0);
}
