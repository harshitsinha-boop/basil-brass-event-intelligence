import { z } from "zod";

/** Strict schema every classifier output (Gemini or heuristic) must satisfy before it touches state. */
export const classificationSchema = z.object({
  attendance: z.enum(["attending", "declined", "unclear"]),
  plus_ones: z.number().int().min(0).max(20),
  dietary_requirements: z
    .array(
      z.object({
        person: z.enum(["guest", "plus_one"]),
        requirement: z.string().min(1).max(120),
        type: z.enum(["allergy", "preference", "restriction", "unknown"]),
      }),
    )
    .max(20),
  intent: z.enum(["clear", "unclear", "opt_out"]),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(300),
});

export const replyInputSchema = z.object({
  guest_id: z.string().min(1).optional(),
  from: z.string().email().optional(),
  message: z.string(),
  received_at: z.string().datetime({ offset: true }).optional(),
});
export type ReplyInput = z.infer<typeof replyInputSchema>;

export const createEventQuerySchema = z.object({
  mode: z.enum(["LIVE", "SIMULATION"]).default("SIMULATION"),
  start: z.enum(["true", "false"]).default("false"),
});
