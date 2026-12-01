import { validateRoster, type RawRoster } from "../excel/workbook-validator";
import { createEventFromRoster, deleteSampleEvents, getEvent, replyOnState, withEvent, withHeuristicInterpreter } from "../services/event-service";
import { getStore } from "../database/store";
import { advanceTime, closeEvent, effectiveNow, EngineError, startEvent } from "../engine/workflow";
import type { EventState } from "../types";

export const DEMO_EVENT_ID = "EV-DEMO";

const NAMES: [string, string, boolean][] = [
  ["Neha Joshi", "G001", true], ["Rahul Sharma", "G002", false], ["Priya Nair", "G003", false], ["Arjun Mehta", "G004", true],
  ["Vikram Singh", "G005", false], ["Ananya Iyer", "G006", false], ["Sanjay Kulkarni", "G007", false], ["Meera Shah", "G008", false],
  ["Kavita Rao", "G009", true], ["Imran Sheikh", "G010", false], ["Pooja Verma", "G011", false], ["Aditya Rao", "G012", false],
  ["Sneha Kapoor", "G013", false], ["Rohan Desai", "G014", true], ["Tanvi Pillai", "G015", false], ["Nikhil Bose", "G016", false],
  ["Farah Khan", "G017", false], ["Deepak Menon", "G018", false], ["Isha Bhatt", "G019", false], ["Manish Gupta", "G020", false],
  ["Lakshmi Reddy", "G021", false], ["Rajat Malhotra", "G022", false], ["Zoya Ali", "G023", false], ["Harsh Vora", "G024", false],
];

/** (minute since start, guest, message). Event: gap 15 min, window 45 min, capacity 21. */
const REPLIES: [number, string, string][] = [
  [2, "G001", "Absolutely! My husband will join me. I'm vegetarian, but he has a nut allergy."],
  [3, "G002", "Yes, I'll be there."],
  [4, "G003", "Coming with my husband."],
  [5, "G005", "Please count me in. I am Jain."],
  [6, "G006", "Unfortunately, I cannot make it."],
  [7, "G007", "Maybe. I'll let you know."],
  [8, "G008", "Yes, but I need a gluten-free meal."],
  [9, "G010", "I'll bring my spouse and two children."],
  [10, "G011", "Please remove me from the mailing list."],
  [11, "G012", "Yes, I'll come. I have a severe peanut allergy."],
  [12, "G013", "No, I am travelling that week."],
  [13, "G009", "Not sure yet, will confirm."],
  [14, "G014", "Yes! I'll bring my wife and two kids."],
  [16, "G015", "Yes, plus one please."],
  [17, "G016", "Count us in — me and a colleague. I'm vegan, and my colleague is halal."],
  [18, "G017", "I'll be there with my husband. He has a shellfish allergy."],
  [20, "G007", "Still not sure, sorry."],
  [22, "G018", "Yes, bringing the family."],
  [24, "G018", "Yes, just me. No dietary requirements."],
  [25, "G009", "Let me check my calendar and get back to you."],
  [26, "G019", "Probably, but I'll get back to you."],
  [28, "G020", "Yes, I'll be there."],
  [31, "G021", "Yes, I'll be there."],
  [32, "G022", "Yes, coming with my wife. I'm vegetarian."],
  [33, "G023", "Yes please, with a friend."],
];

export function demoRaw(): RawRoster {
  const guests = NAMES.map(([name, id, vip], i) => ({
    row: i + 2,
    values: { guest_id: id, name, email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`, vip: vip ? "Yes" : "No" },
  }));
  const ev = { row: 2, values: { event_id: DEMO_EVENT_ID, event_name: "Annual Client Dinner (Sample)", venue_capacity: 21, host_email: "host@example.com", reminder_gap_minutes: 15, rsvp_window_minutes: 45 } };
  const gh = ["guest_id", "name", "email", "vip"];
  const eh = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
  return { guests, event: [ev], guestHeaders: gh, eventHeaders: eh };
}

export type DemoStage = "full" | "interactive";

/**
 * Builds an isolated SAMPLE event and drives it through the real engine via the same service calls the API uses.
 *  - "full": runs through reminders, clarifications, closure and the final report.
 *  - "interactive": stops at minute 40 with the window still open so a presenter can reply/close live.
 */
export const runDemo = (stage: DemoStage = "full", startAt = new Date().toISOString()): Promise<EventState> => withHeuristicInterpreter(() => runDemoInner(stage, startAt));

async function runDemoInner(stage: DemoStage, startAt: string): Promise<EventState> {
  const store = await getStore();
  const existing = await store.get(DEMO_EVENT_ID);
  if (existing && !existing.isSample) throw new EngineError(`Event ${DEMO_EVENT_ID} exists and is not sample data; refusing to overwrite it.`, "DEMO_ID_TAKEN", 409);
  await deleteSampleEvents();
  const v = validateRoster(demoRaw());
  if (!v.ok) throw new EngineError("Demo roster failed validation (bug).", "DEMO_INVALID", 500);
  await createEventFromRoster(v, { mode: "SIMULATION", start: false, isSample: true, now: startAt });
  const t0 = Date.parse(startAt);
  const limit = stage === "interactive" ? 40 : 999;
  // One load, one save: the whole scenario runs through the same engine in a single transaction-sized unit.
  await withEvent(DEMO_EVENT_ID, async (s, deps) => {
    await startEvent(s, deps, effectiveNow(s));
    for (const [min, guestId, message] of REPLIES) {
      if (min > limit) break;
      await replyOnState(s, deps, { guestId, message, receivedAt: new Date(t0 + min * 60_000).toISOString() });
    }
    if (stage === "full") {
      await advanceTime(s, deps, 60 - 33).catch(() => undefined); // past the window → closes automatically
      await closeEvent(s, deps, effectiveNow(s)); // idempotent safety net
    } else await advanceTime(s, deps, Math.max(1, limit - 33)).catch(() => undefined);
  });
  return getEvent(DEMO_EVENT_ID);
}
