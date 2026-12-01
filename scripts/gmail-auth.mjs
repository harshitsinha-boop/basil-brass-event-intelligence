// One-time Gmail OAuth sign-in. Saves GMAIL_REFRESH_TOKEN into .env.local WITHOUT printing it.
// Usage: npm run gmail:auth   (needs GMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET already in .env.local)
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

try { process.loadEnvFile(".env.local"); } catch { console.log("✗ .env.local not found. Copy .env.example to .env.local first."); process.exit(1); }
const { GMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET } = process.env;
if (!GMAIL_USER || !GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET) { console.log("✗ Set GMAIL_USER, GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in .env.local first."); process.exit(1); }

const PORT = 53682;
const redirect = `http://127.0.0.1:${PORT}/oauth2callback`;
const scope = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.modify"].join(" ");
const state = Math.random().toString(36).slice(2);
const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
  client_id: GMAIL_CLIENT_ID, redirect_uri: redirect, response_type: "code", scope, access_type: "offline", prompt: "consent", login_hint: GMAIL_USER, state,
});

function save(key, value) {
  let text = ""; try { text = readFileSync(".env.local", "utf8"); } catch { /* new file */ }
  const line = `${key}=${value}`;
  text = new RegExp(`^${key}=.*$`, "m").test(text) ? text.replace(new RegExp(`^${key}=.*$`, "m"), line) : text.replace(/\n?$/, "\n") + line + "\n";
  writeFileSync(".env.local", text);
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url, redirect);
  if (u.pathname !== "/oauth2callback") { res.writeHead(404).end(); return; }
  const done = (msg, code = 0) => { res.writeHead(200, { "content-type": "text/html" }).end(`<body style="font-family:sans-serif;background:#0e0e0e;color:#eee;padding:40px"><h2>${msg}</h2><p>You can close this tab and return to the terminal.</p></body>`); console.log(code ? "✗ " + msg : "✓ " + msg); server.close(); setTimeout(() => process.exit(code), 200); };
  if (u.searchParams.get("state") !== state) return done("State mismatch — aborted.", 1);
  if (u.searchParams.get("error")) return done(`Google returned: ${u.searchParams.get("error")}. If it says access_denied or admin_policy_enforced, the Workspace admin has blocked the app.`, 1);
  try {
    const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: u.searchParams.get("code"), client_id: GMAIL_CLIENT_ID, client_secret: GMAIL_CLIENT_SECRET, redirect_uri: redirect, grant_type: "authorization_code" }) });
    const j = await r.json();
    if (!r.ok || !j.refresh_token) return done(`Token exchange failed (${j.error ?? r.status}${j.refresh_token ? "" : "; no refresh token returned — revoke the app at myaccount.google.com/permissions and retry"}).`, 1);
    const p = await (await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${j.access_token}` } })).json();
    if (p.emailAddress?.toLowerCase() !== GMAIL_USER.toLowerCase()) return done(`You signed in as ${p.emailAddress}, but GMAIL_USER is ${GMAIL_USER}. Nothing was saved.`, 1);
    save("GMAIL_REFRESH_TOKEN", j.refresh_token);
    done(`Connected as ${p.emailAddress}. Refresh token saved to .env.local.`);
  } catch (e) { done("Unexpected error: " + e.message, 1); }
});
server.listen(PORT, "127.0.0.1", () => {
  console.log("Opening Google sign-in in your browser. If it doesn't open, paste this URL into a browser signed in as " + GMAIL_USER + ":\n\n" + url + "\n");
  execFile(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", [url], () => {});
});
