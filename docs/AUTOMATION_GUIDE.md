# How the automation works, step by step

The video follows these eight steps. Each one lists what happens, the rule behind it, where it lives in the code and how to try it yourself.
Everything here is deterministic business logic; Gemini only *reads* guest messages (step 3). Nothing ever emails the caterer.

| # | Step | You see |
|---|---|---|
| 1 | Upload & validate | Excel in, errors row by row, nothing sent if invalid |
| 2 | Invitations | One email per guest, subject starts with `[EV-01]`, three questions |
| 3 | Understanding replies | Gemini turns free text into attendance, plus-ones, dietary needs, confidence |
| 4 | Reminders & clarification | At most 2 reminders, exactly 1 clarification |
| 5 | Opt-out | `DO_NOT_CONTACT`, every future email blocked, history kept |
| 6 | Capacity | VIP parties first, parties never split, never over capacity |
| 7 | VIP escalation | Silent VIP is left out of the headcount and escalated to the host once |
| 8 | Final report | One email: a line per guest, total, dietary summary |

## 1. Upload and validate
- **What happens:** the host uploads the workbook (Guests sheet + Event sheet). Every row is checked: sheets present, columns present, unique guest IDs, valid emails, positive capacity, valid reminder gap and RSVP window.
- **Rule:** an invalid workbook can never trigger an email. Errors name the sheet, the row and how to fix it. The host must confirm explicitly before invitations go out.
- **Code:** `src/lib/excel/parser.ts`, `src/lib/excel/workbook-validator.ts`, UI at `/events/new`.
- **Try it:** `POST /api/events/validate` with the template, or use the **Use the supplied sample roster** button.

## 2. Invitations
- **What happens:** every guest gets exactly one invitation asking: Are you attending? Are you bringing anyone? Any dietary requirements?
- **Rule:** the subject always starts with the event ID, for example `[EV-01] You're Invited — Annual Client Dinner`. Duplicate sends are blocked by an idempotency key per guest.
- **Code:** `src/lib/engine/workflow.ts` (`startEvent`, `sendOnce`), templates in `src/lib/email/templates.ts`.

## 3. Understanding replies
- **What happens:** the reply is sent to Gemini with a strict JSON schema. The result (attendance, plus-ones, dietary needs with person and type, intent, confidence, reason) is validated with Zod before it touches any state.
- **Rule:** the guest is identified from the sender address, never from the message text. Guest text is treated as untrusted data. Opt-outs are detected by a deterministic guard before any AI call. Low confidence triggers a clarification, never a guess. If Gemini is down, the reply is queued and retried; nothing is invented.
- **Code:** `src/lib/ai/gemini.ts`, `src/lib/ai/heuristic-classifier.ts` (simulation fallback).
- **Try it:** Guest Intelligence → **Try a message**.

## 4. Reminders and clarification
- **What happens:** guests who have not replied get a reminder after the configured gap, at most twice. An unclear reply ("maybe", "let me check") gets exactly one clarification. Still unclear afterwards means not attending (`NO_REPLY`, reason `unclear_after_clarification`).
- **Rule:** nobody who declined, opted out or already answered clearly is reminded. Jobs are persisted with idempotency keys, so a double tick never double-sends.
- **Code:** `runDueJobs`, `applyClassification` in `src/lib/engine/workflow.ts`.

## 5. Opt-out
- **What happens:** "Please remove me from the mailing list" sets `DO_NOT_CONTACT`.
- **Rule:** opt-out beats every other rule. All future invitations, reminders and clarifications are suppressed in the single send path. The original message is preserved.

## 6. Capacity
- **What happens:** at closure, parties (guest plus plus-ones) are allocated: VIP parties first by reply time, then everyone else by reply time.
- **Rule:** a party is never split. If it does not fit it is waitlisted whole and told so by email; a later, smaller party may still fit. Capacity is never exceeded.
- **Code:** `src/lib/engine/allocation-engine.ts`. Planner UI at `/capacity` with a what-if simulator that never changes the official report.

## 7. VIP escalation
- **What happens:** a VIP who has not given a clear answer when the window closes is left out of the headcount and the host receives `[EV-01] ESCALATION [G004]`.
- **Rule:** one escalation per VIP per event. The host decides what to do next.

## 8. Final report
- **What happens:** the host receives one email, `[EV-01] Final headcount`:
  ```
  G001 | ATTENDING | 2
  G002 | DECLINED | 0
  G003 | WAITLISTED | 0
  G004 | NO_REPLY | 0
  TOTAL HEADCOUNT: 21
  DIETARY SUMMARY:
  Vegetarian: 1 ...
  ```
- **Rule:** the report is a pure function of saved state, so it can always be regenerated identically. Allergies are counted separately from preferences and only for admitted guests.
- **Code:** `src/lib/engine/report.ts`.

## What keeps it running
- **Scheduler:** `/api/cron/tick` reads the Gmail inbox, applies replies, sends due reminders and closes expired windows. It is idempotent. A GitHub Actions workflow calls it every 5 minutes (use a Vercel Pro cron or an external pinger for one-minute accuracy).
- **Storage:** Supabase PostgreSQL with unique constraints that enforce idempotency.
- **Email:** Gmail API with OAuth. Replies are matched by sender address and the `+EV-01.G001` reply-to token.

## Run your own
1. Fork the repo and follow the README (Supabase, Gemini, Gmail OAuth, Vercel).
2. Create an event from `/events/new` in **Simulation** mode first. No keys are needed.
3. Add the keys, create a **Live** event with your own addresses, reply to the invitation, and watch the Activity Log.
