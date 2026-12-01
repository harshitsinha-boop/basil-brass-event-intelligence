// Verifies live credentials from .env.local WITHOUT printing any secret. Usage: npm run check:live
try { process.loadEnvFile(".env.local"); } catch { console.log("✗ .env.local not found (copy .env.example to .env.local and fill it in)"); process.exit(1); }
const env = process.env;
const ok = (m) => console.log("✓", m);
const bad = (m) => { console.log("✗", m); failed = true; };
let failed = false;

// Gemini
if (!env.GEMINI_API_KEY) bad("GEMINI_API_KEY is not set");
else {
  const model = env.GEMINI_MODEL || "gemini-3.8-flash";
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with the single word: ready" }] }] }),
    });
    r.ok ? ok(`Gemini reachable with model "${model}"`) : bad(`Gemini returned HTTP ${r.status} (check the key and GEMINI_MODEL)`);
  } catch (e) { bad(`Gemini request failed: ${e.message}`); }
}

// Gmail (OAuth + Gmail API)
const need = ["GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"].filter((k) => !env[k]);
if (need.length) bad(`Missing: ${need.join(", ")} (run npm run gmail:auth to obtain GMAIL_REFRESH_TOKEN)`);
else {
  try {
    const t = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: "refresh_token" }) });
    const tj = await t.json();
    if (!t.ok) bad(`Google rejected the OAuth credentials (${tj.error ?? t.status}). Re-run npm run gmail:auth`);
    else {
      ok("Google OAuth token refresh works");
      const h = { Authorization: `Bearer ${tj.access_token}` };
      const p = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: h });
      const pj = await p.json();
      if (!p.ok) bad(`Gmail API refused access (${p.status}). Is the Gmail API enabled and the app allowed by the admin?`);
      else {
        ok(`Gmail API reachable as ${pj.emailAddress}`);
        if (pj.emailAddress.toLowerCase() !== env.GMAIL_USER.toLowerCase()) bad(`Signed-in account (${pj.emailAddress}) differs from GMAIL_USER (${env.GMAIL_USER})`);
        const l = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=1&q=in:inbox", { headers: h });
        l.ok ? ok("Inbox readable (replies can be received)") : bad(`Cannot read inbox (${l.status}) — the gmail.modify scope may be missing`);
        if (process.argv.includes("--send-test")) {
          const raw = Buffer.from(`From: ${env.GMAIL_USER}\r\nTo: ${env.GMAIL_USER}\r\nSubject: [CHECK] Basil & Brass test\r\nContent-Type: text/plain\r\n\r\nThis is a test message from check:live.`).toString("base64url");
          const s = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ raw }) });
          s.ok ? ok("Test email sent to yourself (check your inbox)") : bad(`Sending failed (${s.status})`);
        }
      }
    }
  } catch (e) { bad(`Gmail check failed: ${e.message}`); }
}

// Supabase (optional until deployment)
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) if (!env[k]) console.log(`… ${k} not set yet (needed for Live mode)`);
console.log(failed ? "\nSome checks failed." : "\nAll set checks passed.");
process.exit(failed ? 1 : 0);
