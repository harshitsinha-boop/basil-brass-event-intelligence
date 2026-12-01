// Sends ONLY GMAIL_REFRESH_TOKEN from .env.local to Vercel production (sensitive). Never prints the value.
import { execFileSync } from "node:child_process";
try { process.loadEnvFile(".env.local"); } catch { console.log("✗ .env.local not found"); process.exit(1); }
const v = process.env.GMAIL_REFRESH_TOKEN;
if (!v) { console.log("✗ GMAIL_REFRESH_TOKEN is empty. Run npm run gmail:auth first."); process.exit(1); }
try {
  execFileSync("npx", ["vercel", "env", "add", "GMAIL_REFRESH_TOKEN", "production", "--force", "--yes", "--sensitive"], { input: v, stdio: ["pipe", "ignore", "pipe"] });
  console.log("✓ GMAIL_REFRESH_TOKEN set on Vercel (production)");
} catch (e) { console.log("✗ " + String(e.stderr || e.message).split("\n")[0].slice(0, 140)); process.exit(1); }
