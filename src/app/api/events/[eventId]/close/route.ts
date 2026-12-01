import { ok, route } from "@/lib/api";
import { closeEventById, toDto } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Idempotent: closing twice returns the same report and sends nothing new. */
export const POST = route<{ eventId: string }>(async (_req, { eventId }) => {
  const { state } = await closeEventById(eventId);
  return ok({ event: toDto(state), report: state.report });
}, { limit: 30, name: "close" });
