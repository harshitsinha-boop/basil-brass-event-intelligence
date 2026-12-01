# Test summary

Last run (all green):

| Suite | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | pass |
| Unit + integration (Vitest, 6 files) | `npm test` | **136 / 136 pass** |
| End-to-end (Playwright, Chromium) | `npm run test:e2e` | **9 / 9 pass** |
| Production build | `npm run build` | compiles, all routes generated |

Coverage highlights: workbook validation (every case in the brief), interpretation fallback, reminders (≤2, clock-driven), one clarification, opt-out/decline suppression, VIP-first allocation (+ property test), final report format and reproducibility, idempotency (duplicate email re-read/tick/job/close), failure isolation (AI, email, database), caterer guard, webhook signatures, mocked Gemini HTTP, mocked Gmail API (OAuth token refresh, send, inbox read, 401/503/403 handling), inbound email processing, API contract, mobile overflow.

Not covered: real Gemini, Gmail and Supabase calls (no credentials were available).
