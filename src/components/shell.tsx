"use client";
import { Activity, BarChart3, Brain, Gauge, LayoutGrid, Menu, Settings, Sparkles, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useApi } from "@/lib/client/api";
import { Badge, Tip, ToastProvider, cn } from "./ui";

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link href="/command-centre" className="focus-ring flex items-center gap-3 rounded-lg" aria-label="Basil & Brass — home">
      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="9" fill="#1b1b1b" stroke="rgba(255,255,255,.1)" />
        <path d="M16 5c4.500 2.200 7 6 7 10.500S20.500 24 16 27c-4.500-3-7-7-7-11.500S11.500 7.200 16 5Z" fill="none" stroke="#648CFF" strokeWidth="1.5" />
        <path d="M16 9v15M16 14c-2-.6-3.600-1.800-4.400-3.600M16 18.500c2-.6 3.600-1.800 4.400-3.600" stroke="#8C9FFF" strokeWidth="1.3" strokeLinecap="round" fill="none" />
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className="text-[13px] font-semibold tracking-[0.22em]">BASIL &amp; BRASS</div>
          <div className="mt-1 text-[9.5px] font-medium tracking-[0.3em] text-muted">EVENT INTELLIGENCE</div>
        </div>
      )}
    </Link>
  );
}

const NAV = [
  { href: "/command-centre", label: "Command Centre", icon: Gauge },
  { href: "/events", label: "Events", icon: LayoutGrid },
  { href: "/guest-intelligence", label: "Guest Intelligence", icon: Brain },
  { href: "/capacity", label: "Capacity Planner", icon: Users },
  { href: "/insights", label: "Insights", icon: BarChart3 },
  { href: "/activity", label: "Activity Log", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
];

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Primary">
      {NAV.map((n) => {
        const active = path === n.href || path.startsWith(n.href + "/");
        return (
          <Link key={n.href} href={n.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
            className={cn("focus-ring flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors", active ? "bg-white/[0.06] text-fg" : "text-muted hover:bg-white/[0.03] hover:text-fg")}>
            <n.icon className={cn("size-[18px]", active && "text-accent")} aria-hidden />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function ModePill() {
  const { data } = useApi<{ liveReady: boolean; integrations?: { key: string; configured: boolean }[]; gmailHealth?: { ok: boolean; message: string } }>("/api/config");
  const live = !!data?.liveReady;
  const gmailBroken = !!data?.integrations?.find((i) => i.key === "gmail")?.configured && data?.gmailHealth?.ok === false;
  if (gmailBroken)
    return (
      <Tip text={data?.gmailHealth?.message ?? "Gmail authorization problem."}>
        <Badge tone="danger" className="px-2.5 py-1 text-[11px] tracking-wider"><span className="size-1.5 rounded-full bg-danger" />GMAIL RECONNECT NEEDED</Badge>
      </Tip>
    );
  return (
    <Tip text={live ? "All live integrations are configured. New events can use LIVE mode." : "LIVE mode needs Gemini, Gmail and Supabase keys. Until then everything runs in SIMULATION: no real emails are sent."}>
      <Badge tone={live ? "success" : "accent"} className="px-2.5 py-1 text-[11px] tracking-wider">
        <span className={cn("size-1.5 rounded-full", live ? "bg-success" : "bg-accent")} />
        {live ? "LIVE READY" : "SIMULATION MODE"}
      </Badge>
    </Tip>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <ToastProvider>
      <div className="relative min-h-screen lg:grid lg:grid-cols-[256px_1fr]">
        <aside className="sticky top-0 hidden h-screen flex-col justify-between border-r border-line bg-surface/60 px-4 py-6 lg:flex">
          <div className="space-y-8"><div className="px-2"><Logo /></div><Nav /></div>
          <div className="rounded-xl border border-line bg-surface-2 p-3 text-[12px] leading-relaxed text-muted">
            <div className="mb-1 flex items-center gap-1.5 font-medium text-fg"><Sparkles className="size-3.5 text-accent" /> Every guest accounted for.</div>
            Every seat understood.
          </div>
        </aside>
        <div className="min-w-0">
          <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/80 px-4 py-3 backdrop-blur lg:hidden">
            <Logo compact />
            <div className="flex items-center gap-2"><ModePill /><button aria-label="Open menu" className="focus-ring rounded-lg p-2 text-muted hover:bg-white/5" onClick={() => setOpen(true)}><Menu className="size-5" /></button></div>
          </header>
          {open && (
            <div className="fixed inset-0 z-50 lg:hidden">
              <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
              <div className="absolute left-0 top-0 h-full w-72 border-r border-line bg-surface p-5">
                <div className="mb-6 flex items-center justify-between"><Logo /><button aria-label="Close menu" onClick={() => setOpen(false)} className="focus-ring rounded-lg p-2 text-muted"><X className="size-5" /></button></div>
                <Nav onNavigate={() => setOpen(false)} />
              </div>
            </div>
          )}
          <main className="mx-auto w-full min-w-0 max-w-[1280px] px-4 pb-16 pt-6 sm:px-6 lg:px-10 lg:pt-10">{children}</main>
        </div>
      </div>
    </ToastProvider>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: string; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2">{eyebrow}</div>}
        <h1 className="text-[26px] font-semibold tracking-tight sm:text-[30px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[14.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
