import { integrationStatus, getConfig } from "@/lib/config/env";
import { getStore } from "@/lib/database/store";
import { ok, route } from "@/lib/api";
import { checkGmailHealth } from "@/lib/email/gmail-api";

export const dynamic = "force-dynamic";
/** Reports which integrations are configured — never returns any secret value. */
export const GET = route(async () => {
  const cfg = getConfig();
  const store = await getStore();
  const gmailHealth = await checkGmailHealth();
  return ok({
    integrations: integrationStatus(),
    liveReady: cfg.liveReady && gmailHealth.ok,
    gmailHealth,
    defaultMode: "SIMULATION",
    store: store.kind,
    geminiModel: cfg.gemini.model,
    features: {
      simulation: true,
      liveEmail: cfg.gmail.configured,
      liveInbound: cfg.gmail.configured,
      aiInterpretation: cfg.gemini.configured,
      durableStorage: cfg.supabase.configured,
    },
    sender: cfg.gmail.configured ? cfg.gmail.user : null,
    tickUrl: `${cfg.appUrl.replace(/\/$/, "")}/api/cron/tick`,
  });
});
