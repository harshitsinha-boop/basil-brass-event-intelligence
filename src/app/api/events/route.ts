import { ok, fail, route } from "@/lib/api";
import { readRosterRequest } from "@/lib/services/request";
import { createEventFromRoster, listEvents, notifyHostOfInvalidRoster, toDto, toSummary, validateInput, liveGuard } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = route(async () => ok({ events: (await listEvents()).map(toSummary) }));

/**
 * Create (and optionally start) an event from a workbook or JSON. Invalid roster → 422, nothing is sent to guests;
 * the host is told what to fix (when a valid host email and an email provider exist).
 */
export const POST = route(async (req) => {
  const input = await readRosterRequest(req);
  liveGuard(input.mode);
  const { validation, raw } = validateInput(input.roster);
  if (!validation.ok) {
    const hostNotice = input.mode === "LIVE" ? await notifyHostOfInvalidRoster(raw, validation).catch(() => ({ sent: false, reason: "failed" })) : { sent: false, reason: "Simulation mode: no email is sent." };
    return fail(422, "INVALID_ROSTER", "The roster is invalid. No emails were sent to any guest.", { errors: validation.errors, warnings: validation.warnings, hostNotice, emailsSent: 0 });
  }
  const state = await createEventFromRoster(validation, { mode: input.mode, start: input.start });
  return ok({ event: toDto(state), warnings: validation.warnings }, 201);
}, { limit: 20, name: "create-event" });
