import { z } from "zod";
import { EngineError } from "@/lib/engine/workflow";
import { ok, readJson, route } from "@/lib/api";
import { pickScenario, scenarioById, SCENARIOS, seededRng } from "@/lib/simulation/scenarios";
import { advanceEvent, getEventFresh, submitReply, toDto, withEvent } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("scenario"), guest_id: z.string(), scenario_id: z.string() }),
  z.object({ action: z.literal("autofill"), seed: z.number().int().optional(), count: z.number().int().min(1).max(200).optional(), include_vips: z.boolean().optional() }),
  z.object({ action: z.literal("non_response"), guest_id: z.string() }),
  z.object({ action: z.literal("trigger_reminders") }),
]);

export const GET = route<{ eventId: string }>(async () => ok({ scenarios: SCENARIOS }));

/** Simulation-only inbox actions. All replies flow through the same engine path as live inbound email. */
export const POST = route<{ eventId: string }>(async (req, { eventId }) => {
  const body = schema.parse(await readJson(req));
  const ev = await getEventFresh(eventId);
  if (ev.mode !== "SIMULATION") throw new EngineError("Simulation actions are only available for SIMULATION events.", "NOT_SIMULATION", 409);

  if (body.action === "scenario") {
    const sc = scenarioById(body.scenario_id);
    if (!sc) throw new EngineError(`Unknown scenario "${body.scenario_id}".`, "UNKNOWN_SCENARIO", 404);
    const { result, state } = await submitReply(eventId, { guestId: body.guest_id, message: sc.message });
    return ok({ result: { code: result.code, message: result.message }, scenario: sc, event: toDto(state) });
  }
  if (body.action === "non_response") {
    const { state } = await withEvent(eventId, async (s, deps) => {
      s.audit.push({ id: deps.uuid(), at: s.clock, type: "simulated_non_response", guestId: body.guest_id, message: `Simulated: ${body.guest_id} stays silent.` });
    });
    return ok({ result: { code: "PROCESSED", message: "Guest will stay silent." }, event: toDto(state) });
  }
  if (body.action === "trigger_reminders") {
    const next = ev.jobs.filter((j) => j.kind === "REMINDER" && j.status === "pending").sort((a, b) => Date.parse(a.runAt) - Date.parse(b.runAt))[0];
    if (!next) throw new EngineError("No reminders are left to trigger for this event.", "NO_REMINDERS_LEFT", 409);
    const minutes = Math.max(1, Math.ceil((Date.parse(next.runAt) - Date.parse(ev.clock)) / 60000));
    return ok({ result: { code: "PROCESSED", message: `Clock advanced ${minutes} min to reminder ${next.round}.` }, event: toDto((await advanceEvent(eventId, minutes)).state) });
  }
  // autofill: realistic replies for guests who have not answered yet (reproducible via seed)
  const rng = seededRng(body.seed ?? 42);
  const targets = ev.guests.filter((g) => g.status === "AWAITING_RESPONSE" && (body.include_vips ?? false ? true : !g.vip)).slice(0, body.count ?? 200);
  const applied: { guestId: string; scenario: string; code: string }[] = [];
  let last = ev;
  for (const g of targets) {
    // ~15% of guests stay silent, which is realistic and exercises the reminder/NO_REPLY paths
    if (rng() < 0.15) continue;
    const sc = pickScenario(rng);
    const { result, state } = await submitReply(eventId, { guestId: g.guestId, message: sc.message });
    last = state;
    applied.push({ guestId: g.guestId, scenario: sc.id, code: result.code });
  }
  return ok({ result: { code: "PROCESSED", message: `${applied.length} simulated replies submitted.` }, applied, event: toDto(last) });
}, { limit: 200, name: "simulate" });
