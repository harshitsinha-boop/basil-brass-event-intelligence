import { z } from "zod";
import { ok, readJson, route } from "@/lib/api";
import { interpretReply, ClassifierUnavailable } from "@/lib/ai/gemini";
import { toDietaryItems } from "@/lib/engine/dietary";
import { fail } from "@/lib/api";

export const dynamic = "force-dynamic";
const schema = z.object({ message: z.string().min(1).max(4000) });

/** Interpretation playground: classifies a message without touching any event state. */
export const POST = route(async (req) => {
  const { message } = schema.parse(await readJson(req));
  try {
    const out = await interpretReply(message, "SIMULATION");
    return ok({ ...out, dietary: toDietaryItems(out.classification.dietary_requirements), persisted: false });
  } catch (e) {
    if (e instanceof ClassifierUnavailable) return fail(503, "AI_UNAVAILABLE", e.message);
    throw e;
  }
}, { limit: 40, name: "classify" });
