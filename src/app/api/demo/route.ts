import { z } from "zod";
import { ok, readJson, route } from "@/lib/api";
import { runDemo } from "@/lib/simulation/demo";
import { deleteSampleEvents, toDto } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const schema = z.object({ stage: z.enum(["full", "interactive"]).default("full") });

/** Builds an isolated SAMPLE event and runs it through the real engine. */
export const POST = route(async (req) => {
  const body = schema.parse(await readJson(req).catch(() => ({})));
  return ok({ event: toDto(await runDemo(body.stage)) }, 201);
}, { limit: 10, name: "demo" });

/** Removes sample/simulated demo events only. Real events are never touched. */
export const DELETE = route(async () => ok({ removed: await deleteSampleEvents() }), { limit: 10, name: "demo-reset" });
