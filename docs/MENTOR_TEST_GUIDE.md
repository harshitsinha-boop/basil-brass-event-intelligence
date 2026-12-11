# How to test Basil & Brass with your own email address

You do **not** need anyone's credentials. The app sends and reads mail from its own Gmail account; your address only has to appear in the roster you upload.

**App:** https://basil-brass-nine.vercel.app · **Code:** https://github.com/harshitsinha-boop/basil-brass-event-intelligence

## 1. Live test with real email (about 15 minutes)
1. Open **Events → New event** (or `POST /api/events`).
2. Upload a workbook using the supplied template format:
   * **Guests** sheet: `guest_id, name, email, vip`. Put **your own mailbox addresses** in `email` (one or many; a `+tag` alias such as `you+g01@gmail.com` works too).
   * **Event** sheet (one row): `event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes`. Put **your address as `host_email`**: the final headcount and any VIP escalation are emailed there.
   * Choose a window that is **longer than you need to reply**, for example `reminder_gap_minutes = 3`, `rsvp_window_minutes = 15`.
3. Select **Live**, tick the confirmation, and start. Every guest address receives one invitation from the app's sender. Subjects look like `[EV-01] You're Invited — Annual Client Dinner`.
4. **Reply to the invitation** from the address listed in the roster, in your own words, for example:
   * `Absolutely! My wife will join me. I'm vegetarian, but she has a nut allergy.`
   * `maybe, let me check my calendar` (you get exactly one clarification email)
   * `Please stop emailing me.` (no further email, ever)
   * `Sorry, I can't make it.` (declined, no reminders)
   Stay silent with one guest to see two reminders (and, if that guest is a VIP, an escalation `[EV-01] ESCALATION [G004]` to the host).
5. When the window ends (checked every minute), the host receives **one** email `[EV-01] Final headcount` with a line per guest (`G001 | ATTENDING | 2`), `TOTAL HEADCOUNT`, and the dietary summary.

## Things that matter
* **Reply from the same address that is in the roster.** The guest is identified by the sender address, never by the message text. Replies sent from a different or forwarded address are rejected as unknown senders.
* **Reply inside the window.** Replies after the window closes are recorded but ignored (the VIP rule depends on it).
* **Reply to the app's email** (keep the `[EV-xx]` subject). Keeping the subject tag is how the reply is matched to the event.
* If an email does not arrive, check **Spam / Promotions** once and mark it "Not spam".
* Re-using an event ID is fine once the earlier run with that ID has closed.

## 2. No-email test (30 seconds)
Select **Simulation** (the default) or press **Run Demo Scenario** on the Command Centre. A virtual inbox and an accelerated clock exercise the same engine; nothing is sent.

## 3. API test
`docs/API.md` documents every endpoint: upload → start → replies → advance-time → close → report, all with JSON responses.

## 4. Run your own copy
Follow the README (Supabase, Gemini, Gmail OAuth, Vercel). An evaluator-style end-to-end run over real Gmail is `npm run e2e:live`.
