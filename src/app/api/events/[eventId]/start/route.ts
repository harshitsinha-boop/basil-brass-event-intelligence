import { ok, route } from "@/lib/api";
import { startEventById, toDto } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Idempotent: starting a running or closed event changes nothing and sends nothing. */
export const POST = route<{ eventId: string }>(async (_req, { eventId }) => ok({ event: toDto((await startEventById(eventId)).state) }), { limit: 30, name: "start" });
