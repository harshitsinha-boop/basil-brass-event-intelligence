// Calls the scheduler endpoint with CRON_SECRET from .env.local (never printed). Usage: npm run tick [-- http://localhost:3300]
try { process.loadEnvFile(".env.local"); } catch { /* env may come from the shell */ }
const base = process.argv[2] ?? "http://localhost:3000";
const r = await fetch(`${base}/api/cron/tick`, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ""}` } });
console.log(r.status, JSON.stringify(await r.json()));
