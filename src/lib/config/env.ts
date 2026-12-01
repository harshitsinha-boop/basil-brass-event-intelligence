/** Central configuration + validation. Nothing here throws when keys are missing: features simply report as unavailable. */

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
/** Used automatically if the configured model has been retired (HTTP 404). */
export const FALLBACK_GEMINI_MODEL = "gemini-flash-latest";

export interface IntegrationStatus {
  key: string;
  label: string;
  required: "essential" | "optional";
  configured: boolean;
  missing: string[];
  affects: string;
  note?: string;
}

const has = (k: string) => !!process.env[k] && process.env[k]!.trim() !== "";

export function getConfig() {
  const geminiConfigured = has("GEMINI_API_KEY");
  const supabaseConfigured = has("NEXT_PUBLIC_SUPABASE_URL") && has("SUPABASE_SERVICE_ROLE_KEY") && process.env.BB_STORE !== "memory";
  const gmailConfigured = has("GMAIL_USER") && has("GMAIL_CLIENT_ID") && has("GMAIL_CLIENT_SECRET") && has("GMAIL_REFRESH_TOKEN");
  return {
    gemini: { configured: geminiConfigured, model: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL },
    supabase: { configured: supabaseConfigured },
    gmail: { configured: gmailConfigured, user: (process.env.GMAIL_USER ?? "").trim(), fromName: process.env.GMAIL_FROM_NAME?.trim() || "Basil & Brass" },
    appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
    cronSecret: process.env.CRON_SECRET ?? "",
    /** LIVE mode needs Gmail (send + receive) + persistent store + an interpreter. */
    liveReady: gmailConfigured && supabaseConfigured && geminiConfigured,
  };
}

export function integrationStatus(): IntegrationStatus[] {
  const miss = (keys: string[]) => keys.filter((k) => !has(k));
  const mk = (
    key: string, label: string, required: "essential" | "optional", keys: string[], affects: string, note?: string,
  ): IntegrationStatus => ({ key, label, required, configured: miss(keys).length === 0, missing: miss(keys), affects, note });
  return [
    mk("gemini", "Gemini (AI interpretation)", "essential", ["GEMINI_API_KEY"], "Natural-language understanding in LIVE mode. Simulation uses a deterministic heuristic instead.", `Model: ${getConfig().gemini.model}`),
    mk("supabase", "Supabase (persistence)", "essential", ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"], "Durable storage. Without it a local demo store is used (not suitable for production)."),
    mk("gmail", "Gmail (send & receive guest emails)", "essential", ["GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"], "Real invitations, reminders and host reports sent through the Gmail API, and guest replies read from the inbox. Simulation uses a virtual outbox instead.", "Google OAuth (Gmail API); the inbox is polled by the scheduler."),
    mk("app_url", "Public app URL", "essential", ["NEXT_PUBLIC_APP_URL"], "Links inside emails and webhook documentation."),
    mk("cron", "Cron secret", "optional", ["CRON_SECRET"], "Secures the scheduler endpoint /api/cron/tick."),
    mk("sentry", "Sentry", "optional", ["SENTRY_DSN"], "Error monitoring. Disabled when unset."),
    mk("langfuse", "Langfuse", "optional", ["LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY"], "LLM tracing. Disabled when unset."),
    mk("posthog", "PostHog", "optional", ["NEXT_PUBLIC_POSTHOG_KEY"], "Product analytics. Disabled when unset."),
  ];
}
