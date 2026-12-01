// Pushes production environment variables from .env.local to Vercel WITHOUT printing any value.
// Also generates a production CRON_SECRET and stores it as a GitHub Actions secret for the scheduler workflow.
// Usage: node scripts/deploy-env.mjs https://your-app.vercel.app
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

try { process.loadEnvFile(".env.local"); } catch { console.log("✗ .env.local not found"); process.exit(1); }
const appUrl = process.argv[2];
if (!appUrl?.startsWith("https://")) { console.log("✗ Pass the production URL, e.g. https://basil-brass.vercel.app"); process.exit(1); }

const KEYS = ["GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN", "GMAIL_FROM_NAME", "GEMINI_API_KEY", "GEMINI_MODEL",
  "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
const cron = randomBytes(24).toString("hex");
const values = { ...Object.fromEntries(KEYS.map((k) => [k, process.env[k]])), CRON_SECRET: cron, NEXT_PUBLIC_APP_URL: appUrl.replace(/\/$/, "") };

let failed = false;
for (const [k, v] of Object.entries(values)) {
  if (!v) { console.log(`✗ ${k} is empty in .env.local`); failed = true; continue; }
  try {
    execFileSync("npx", ["vercel", "env", "add", k, "production", "--force", "--yes"], { input: v, stdio: ["pipe", "ignore", "pipe"] });
    console.log(`✓ ${k} set on Vercel (production)`);
  } catch (e) { console.log(`✗ ${k}: ${String(e.stderr || e.message).split("\n")[0].slice(0, 120)}`); failed = true; }
}
for (const [k, v] of [["CRON_SECRET", cron], ["APP_URL", values.NEXT_PUBLIC_APP_URL]]) {
  try { execFileSync("gh", ["secret", "set", k], { input: v, stdio: ["pipe", "ignore", "pipe"] }); console.log(`✓ ${k} set as GitHub Actions secret`); }
  catch (e) { console.log(`✗ GitHub secret ${k}: ${String(e.stderr || e.message).split("\n")[0].slice(0, 120)}`); failed = true; }
}
process.exit(failed ? 1 : 0);
