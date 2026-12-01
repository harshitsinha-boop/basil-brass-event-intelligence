# Basil & Brass — Event Intelligence

> *Every guest accounted for. Every seat understood.*

An autonomous RSVP and headcount platform for events agencies. A host uploads an Excel roster; the platform validates it, invites every guest, understands replies written in plain English, chases silence (twice, no more), asks for clarification (once), protects capacity (VIPs first, parties never split), flags silent VIPs to the host, and emails the host one reliable **Final headcount** with a dietary summary.

It talks to **guests and the host only — never the caterer.** That is enforced in code (a recipient allow-list in the single send path), not just by convention.

It runs fully **without any API keys** in **Simulation mode** (virtual inbox, artificial guest replies, accelerated clock) and switches to **Live mode** (Gmail + Gemini + Supabase) when keys are added.

---

## Contents
1. [Quick start](#quick-start) · 2. [What's inside](#whats-inside) · 3. [Architecture & decisions](#architecture--decisions) · 4. [Business rules](#business-rules-enforced-in-code) · 5. [Environment variables](#environment-variables) · 6. [Supabase](#supabase-setup) · 7. [Gemini](#gemini-setup) · 8. [Gmail setup](#gmail-setup-outbound-and-inbound) · 9. [Scheduler](#scheduler-reminders-and-window-closure) · 10. [Simulation mode](#simulation-mode) · 11. [Tests](#running-tests) · 12. [Vercel](#deploy-to-vercel) · 13. [Public GitHub](#preparing-the-public-repository) · 14. [API](docs/API.md) · 15. [Known limits](#known-limits--honest-notes)

## Quick start

Requires Node 20+ (developed on Node 24).

```bash
npm install
npm run dev          # http://localhost:3000
```

Open the **Command Centre** and press **Run Demo Scenario**. A sample 24-guest event is created and driven through invitations, reminders, clarifications, an opt-out, VIP prioritisation, waitlisting, VIP escalation and the final report. Everything is labelled *Sample*; **Reset demo** removes sample events only.

Upload the supplied workbook: **Events → New event → “Use the supplied sample roster”** (or drag `tests/fixtures/BasilBrass_Input_Template.xlsx`).

```bash
npm run build && npm start     # production build
npm test                       # 136 unit + integration tests
npm run test:e2e               # 11 Playwright browser tests (builds the app first)
```

## What's inside

| Screen | Purpose |
|---|---|
| **Landing page** (`/`) | Wedding-themed hero (brass and basil, animated RSVP card labelled as sample data) with working routes into the app. Optional background film: set `BACKGROUND_VIDEO_SRC` in `src/components/landing/Hero.tsx` |
| **Command Centre** | KPIs, active event cards, operational attention list, three charts, Run/Reset demo |
| **Events → New** | Upload → mode → validate & preview → explicit confirmation. Invalid workbooks never send anything |
| **Event operations** | Per-event dashboard, RSVP progress, filterable guest table, side panel with response history & timeline, simulated inbox, accelerated clock, communications, final report |
| **Guest Intelligence** | Every reply with detected intent, plus-ones, dietary needs, confidence, explanation and recommended action; dietary groups with allergy alerts; a “try a message” playground |
| **Capacity Planner** | Utilisation bar, VIP-first allocation order, reasons for waitlisting, what-if simulator that never touches the official report |
| **Insights** | RSVP intelligence, transparent 0–100 risk score, financial impact (historical vs calculated vs estimate), operational efficiency |
| **Activity Log** | Audit trail of every email, interpretation, suppression, escalation, failure |
| **Settings** | Integration status, feature availability, webhook URL, demo reset |

## Architecture & decisions

```
src/lib
├─ engine/        Pure, deterministic business rules — no I/O, no vendor imports
│   ├─ workflow.ts          start · receiveReply · reminders · clarification · opt-out · close · escalation
│   ├─ allocation-engine.ts VIP-first, whole-party, never-over-capacity allocator
│   ├─ report.ts            Final report as a pure function of persisted state
│   └─ dietary.ts           categorisation + people-not-mentions counting
├─ excel/         SheetJS parser + format-neutral RawRoster + WorkbookValidator (row-level errors)
├─ ai/            Gemini service (structured JSON + Zod) and the deterministic fallback interpreter
├─ email/         Gmail API (OAuth) mailer + inbox reader, simulated mailer, templates, inbound parsing, recipient allow-list
├─ database/      Store port + file-backed demo adapter + Supabase adapter (transactional RPC)
├─ services/      Orchestration: per-event lock + optimistic concurrency, ingest, demo, read models
├─ analytics/     Metrics, RiskEngine, FinancialImpactCalculator, dietary overview, attention items
├─ simulation/    20 realistic scenarios, seeded RNG, sample-event runner
└─ security/      cron-secret comparison, rate limiter
supabase/         migrations (schema, constraints, RLS, `bb_save_event` transaction) + seed
```

Key decisions

* **AI understands, rules decide.** Gemini only turns a message into a Zod-validated JSON object. Attendance state, reminders, allocation and the report are deterministic code. Guest/event IDs always come from email metadata, never from the model. Guest text is fenced as untrusted data; injection-looking messages get capped confidence (→ clarification).
* **Opt-out is not left to the model.** A deterministic guard runs before any AI call, and “opt-out beats everything” in the state machine.
* **One send path.** Every email goes through `sendOnce` (idempotency key → recipient allow-list → suppression check). That is why *no declined/opted-out guest is emailed* and *the caterer can never be emailed* are structural guarantees, and why duplicate ticks/webhooks cannot double-send.
* **Same engine in both modes.** Simulation swaps only the mailer (virtual outbox) and the clock (accelerated, controllable). It does not use a simplified copy of the logic.
* **No in-memory timers for scheduling.** Jobs (`REMINDER`×≤2, `CLOSE`) are persisted with idempotency keys and run by a tick (`/api/cron/tick`, plus lazy catch-up on reads/replies). The simulation clock just advances the same jobs in order.
* **Persistence port.** Supabase is canonical (relational schema, unique/idempotency constraints, RLS). Without Supabase a file-backed demo adapter is used (not browser localStorage). Saves use optimistic versioning (`bb_save_event` is a single transaction in Postgres).
* **Input adapter layer.** `readRosterRequest` (HTTP) and `rawRosterFromJson` / `parseWorkbookBuffer` produce a format-neutral `RawRoster`; the validator and engine never see the file format. Supporting a different evaluator format means adding one adapter.
* **UI:** Next.js App Router + Tailwind v4 + Recharts + Framer Motion + Lucide. shadcn/ui is a copy-in library; this project uses hand-written, shadcn-style primitives (`src/components/ui.tsx`, `cva` + `tailwind-merge`) to avoid CLI/generator coupling.
* **Model is configurable** in one place: `GEMINI_MODEL` (default `gemini-3.8-flash` in `src/lib/config/env.ts`).

## Business rules enforced in code

* Invalid workbook ⇒ **no emails** (validation precedes persistence; the host is notified in Live mode when a valid host email exists).
* Every guest gets exactly one invitation (idempotency key `EV:invite:GUEST`). Every subject starts with `[EVENT_ID]`.
* Reminders: at start+gap and start+2×gap; max 2; only to guests with no reply; never to declined/opted-out guests.
* Unclear reply ⇒ exactly one clarification. Still unclear ⇒ `NO_REPLY` with resolution `unclear_after_clarification`.
* Opt-out ⇒ `DO_NOT_CONTACT`; all future mail suppressed; history preserved.
* Allocation at closure: VIP parties by reply time, then others by reply time; party = guest + plus-ones; never split; a party that doesn't fit is waitlisted whole (a later smaller party may still fit); capacity is never exceeded.
* Silent (or still-unclear) VIP at closure ⇒ excluded from headcount, **one** escalation `[EV] ESCALATION [G004]` to the host.
* Closing twice is idempotent. Replies after closure are stored but not applied.
* Report: `[EV] Final headcount`, one `ID | STATUS | seats` line per guest, `TOTAL HEADCOUNT: n`, `DIETARY SUMMARY:` (admitted attendees only; allergies counted separately from preferences) followed by host notes. Regenerable from persisted state.

## Environment variables

Copy `.env.example` → `.env.local`. **Everything is optional**; missing keys disable only the affected live feature (see **Settings**).

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Reply interpretation (Live), clarification wording |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Persistence. The service-role key is server-only |
| `GMAIL_USER`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_FROM_NAME` | Gmail account (OAuth) that sends invitations/reports and receives replies. The refresh token is written by `npm run gmail:auth` |
| `NEXT_PUBLIC_APP_URL` | Public base URL |
| `CRON_SECRET` | Protects `/api/cron/tick` (required in production) |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `LANGFUSE_*`, `POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_*` | Optional monitoring — recognised and reported in Settings; not required |
| `BB_DATA_DIR`, `BB_STORE` | Demo store directory / force `memory` |

LIVE mode requires Gemini **and** Gmail **and** Supabase. Creating a LIVE event without them returns a clear `409 LIVE_NOT_CONFIGURED`.

## Supabase setup
1. Create a project at supabase.com.
2. Apply the schema: either `supabase link --project-ref <ref> && supabase db push`, or paste `supabase/migrations/20261128000000_init.sql` into the SQL editor. Optionally run `supabase/seed.sql`.
3. Copy **Project URL**, **anon key**, **service_role key** into the three Supabase variables.
4. Keep the service-role key server-side only (never prefix it `NEXT_PUBLIC_`). RLS is enabled on every table; the app reads/writes through the service role.

## Gemini setup
Create a key in Google AI Studio → set `GEMINI_API_KEY`. Optionally set `GEMINI_MODEL` (any current model that supports structured JSON output). The integration uses `generateContent` with `responseMimeType: application/json` and a `responseSchema`; all output is re-validated with Zod.

## Gmail setup (OAuth, Gmail API)
Mail is sent and read through the **Gmail API** using Google OAuth (no app password, no SMTP/IMAP). Use a **dedicated account**, e.g. a Workspace mailbox such as `harshit_sinha@pg27.mesaschool.co` if the school allows it.

1. **Google Cloud project** — https://console.cloud.google.com → create a project. If you are signed in with the school account, create it under the school organisation when offered.
2. **Enable the Gmail API** — APIs & Services → Library → *Gmail API* → Enable.
3. **OAuth consent screen** — APIs & Services → OAuth consent screen.
   * Workspace + project inside the organisation: choose **Internal** (no Google verification needed; only organisation accounts can sign in).
   * Otherwise: **External**, leave in *Testing*, and add the sending account under **Test users**.
   * Add scopes `…/auth/gmail.send` and `…/auth/gmail.modify`.
4. **Create credentials** — Credentials → *Create credentials* → *OAuth client ID* → application type **Desktop app**. Copy the client ID and secret.
5. **Admin approval (Workspace only)** — if the sign-in says the app is blocked, the domain admin must allow it: Admin console → Security → Access and data control → API controls → App access control → trust the OAuth client ID (or allow Gmail API for it).
6. Put these in `.env.local`: `GMAIL_USER`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`.
7. Run **`npm run gmail:auth`**. Your browser opens, you sign in as `GMAIL_USER` and approve; the refresh token is saved into `.env.local` automatically and never printed. It refuses to save if you sign in as a different account.
8. Run **`npm run check:live`** (add `-- --send-test` to email yourself). Expect ✓ for Gemini, token refresh, Gmail API and inbox read.

How it behaves
* Outbound: `users.messages.send` with a MIME message; sends are spaced ~1/s; transient errors retried, permanent ones (e.g. admin block) recorded as failed and surfaced in the UI.
* Inbound: the scheduler tick lists unread inbox mail from the last 14 days, reads headers first, and fetches/marks-read only mail that belongs to us (`[EV-xx]` subject tag, `you+EV-01.G001@…` plus-address reply-to, or a bounce notice). Unrelated mail is never opened.
* Attribution: guest from the **sender address** (must agree with the plus-address token if present, else rejected as spoofed); body text never decides identity. Duplicates are ignored by `Message-ID`. Bounce notices mark the original email as bounced.
* Limits: ~500 recipients/day on free Gmail, ~2,000 on Workspace.
* If the refresh token is revoked or the admin blocks the app, sends fail visibly with a pointer to `npm run gmail:auth`.

## Scheduler (reminders and window closure)
Reminder and closure jobs are persisted. In Live mode something must call the tick:

* `GET/POST /api/cron/tick` with `Authorization: Bearer $CRON_SECRET` — reads the Gmail inbox, then runs due jobs. Idempotent, safe to call every minute.
* `vercel.json` ships a **daily** cron (the maximum on Vercel Hobby). For minute-level accuracy use Vercel Pro (`* * * * *`), or point an external scheduler (GitHub Actions, cron-job.org, Supabase `pg_cron` + `pg_net`) at the endpoint every minute.
* Safety net: any read of a Live event, and any inbound reply, first runs due jobs (“lazy catch-up”, which also polls the inbox at most every 20 s), so a late tick delays but never loses a reminder or closure.

## Simulation mode
No keys needed. For a SIMULATION event, the **Simulated inbox** tab lets you: send any of 20 realistic scenarios or your own text as any guest; generate realistic replies in bulk (seeded, ~15% silence); stay silent; advance the clock +5/+15/+30 min or jump to the next reminder; close the window; read the final report. All interpretation uses Gemini when configured, otherwise the deterministic simulation interpreter (labelled in the UI).

## Running tests
```bash
npm test               # Vitest: validation, classifier, state machine, reminders, clarification, opt-out,
                       # allocation (incl. property test), report, idempotency, risk, webhook, API contract
npm run test:e2e       # Playwright (installs: npx playwright install chromium)
npm run typecheck
```
See [`docs/TEST_SUMMARY.md`](docs/TEST_SUMMARY.md).

## Deploy to Vercel
1. Push the repo to GitHub, then **Add New → Project** in Vercel and import it (framework: Next.js; defaults are fine).
2. Add the environment variables above (Production + Preview). Set `NEXT_PUBLIC_APP_URL` to the deployed URL.
3. Deploy. Without Supabase the demo store lives in the instance's temp directory — fine for demos, **not durable**; add Supabase for anything real.
4. Add a per-minute scheduler for Live events (it also reads the Gmail inbox).

CLI alternative: `npx vercel` then `npx vercel --prod`.

## Preparing the public repository
`.env*`, `.data*`, `node_modules`, `.next`, test output are git-ignored. No credentials are in the repo. Suggested:
```bash
git init && git add -A && git commit -m "Basil & Brass event intelligence"
gh repo create basil-brass --public --source=. --push     # or create on github.com and `git remote add origin … && git push -u origin main`
```
Before publishing: confirm `git status` shows no `.env*`, and rotate any key you ever pasted into a chat or file.

## Known limits & honest notes
* **Live integrations are implemented but have not been exercised against the real Gemini, Gmail or Supabase services** (no credentials were available while building). They are covered by mocked-HTTP tests only. Expect to do a first-run check: send one real invitation, reply once, watch the webhook and **Activity Log**.
* The Supabase adapter (`bb_save_event` RPC and row mapping) was written to the schema but not run against a real database.
* The deterministic interpreter handles the brief's phrasing and common variants; Gemini is the intended interpreter for free-form text. Group mentions without a number (“bringing the family”) deliberately trigger a clarification instead of a guess.
* Hosts cannot yet release a held VIP seat from the UI (the escalation asks them to decide; adding a decision endpoint is the natural next step).
* Single-tenant, unauthenticated public demo (per the brief). Add authentication and the provided RLS owner policies before multi-tenant use.
* The in-memory rate limiter is per-instance.
