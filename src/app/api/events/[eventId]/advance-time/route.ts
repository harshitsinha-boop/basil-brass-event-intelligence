import { z } from "zod";
import { ok, readJson, route } from "@/lib/api";
import { advanceEvent, toDto } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const schema = z.object({ minutes: z.number().int().min(1).max(1440) });
/** Simulation clock only. Fires reminders and closure deterministically at their scheduled instants. */
export const POST = route<{ eventId: string }>(async (req, { eventId }) => {
  const { minutes } = schema.parse(await readJson(req));
  return ok({ event: toDto((await advanceEvent(eventId, minutes)).state) });
}, { limit: 120, name: "advance" });
