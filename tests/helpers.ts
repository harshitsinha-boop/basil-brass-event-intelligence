import { createEventState, startEvent, receiveReply, tick, closeEvent, advanceTime, type Deps } from "@/lib/engine/workflow";
import { classifyHeuristically } from "@/lib/ai/heuristic-classifier";
import type { ClassifyOutcome } from "@/lib/ai/gemini";
import { SimulatedMailer, type Mailer, type SendRequest, type SendResult } from "@/lib/email/email-service";
import type { ValidRoster } from "@/lib/excel/workbook-validator";
import type { EventState, Mode } from "@/lib/types";

export const T0 = "2026-12-01T10:00:00.000Z";
export const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();

export class RecordingMailer implements Mailer {
  sent: SendRequest[] = [];
  failFor: (r: SendRequest) => boolean = () => false;
  errorText = "simulated provider outage";
  async send(req: SendRequest): Promise<SendResult> {
    this.sent.push(req);
    if (this.failFor(req)) return { status: "failed", error: this.errorText };
    return { status: "simulated", providerId: `p_${this.sent.length}` };
  }
  subjects() { return this.sent.map((s) => s.subject); }
  to(addr: string) { return this.sent.filter((s) => s.to === addr); }
}

let n = 0;
export function makeDeps(over: Partial<Deps> = {}): Deps & { mailer: RecordingMailer } {
  const mailer = new RecordingMailer();
  return {
    mailer,
    classify: async (m: string): Promise<ClassifyOutcome> => ({ classification: classifyHeuristically(m), source: "simulation-heuristic" }),
    uuid: () => `id-${++n}`,
    ...over,
  } as Deps & { mailer: RecordingMailer };
}

export function roster(opts: { capacity?: number; gap?: number; window?: number; guests?: { id: string; name?: string; vip?: boolean }[] } = {}): ValidRoster {
  const guests = opts.guests ?? [{ id: "G001", vip: true }, { id: "G002" }, { id: "G003" }, { id: "G004", vip: true }];
  return {
    config: { eventId: "EV-01", eventName: "Annual Client Dinner", venueCapacity: opts.capacity ?? 60, hostEmail: "host@example.com", reminderGapMinutes: opts.gap ?? 15, rsvpWindowMinutes: opts.window ?? 45 },
    guests: guests.map((g) => ({ guestId: g.id, name: g.name ?? `Guest ${g.id}`, email: `${g.id.toLowerCase()}@example.com`, vip: !!g.vip })),
  };
}

export async function startedEvent(opts: Parameters<typeof roster>[0] = {}, mode: Mode = "SIMULATION", deps = makeDeps()) {
  const state: EventState = createEventState(roster(opts), { mode, now: T0, uuid: deps.uuid });
  await startEvent(state, deps, T0);
  return { state, deps };
}

export const reply = (state: EventState, deps: Deps, guestId: string, message: string, min: number, externalId?: string) =>
  receiveReply(state, deps, { guestId, message, receivedAt: at(min), externalId });

export { createEventState, startEvent, tick, closeEvent, advanceTime, SimulatedMailer };
