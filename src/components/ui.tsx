"use client";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Loader2, X } from "lucide-react";
import { motion } from "framer-motion";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";

export const cn = (...i: ClassValue[]) => twMerge(clsx(i));

// ───────── Button ─────────
const buttonStyles = cva(
  "focus-ring inline-flex items-center justify-center gap-2 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap",
  {
    variants: {
      variant: {
        primary: "bg-accent text-[#08101f] hover:bg-accent-2 shadow-[0_0_0_1px_rgba(255,255,255,0.1)_inset]",
        secondary: "bg-elevated text-fg border border-line hover:bg-[#262626]",
        ghost: "text-muted hover:text-fg hover:bg-white/5",
        danger: "bg-danger/15 text-danger border border-danger/30 hover:bg-danger/25",
      },
      size: { sm: "h-8 px-3", md: "h-10 px-4", lg: "h-11 px-5" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles> & { loading?: boolean };
export function Button({ className, variant, size, loading, children, disabled, ...p }: BtnProps) {
  return (
    <button className={cn(buttonStyles({ variant, size }), className)} disabled={disabled || loading} {...p}>
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
export function LinkButton({ href, className, variant, size, children }: { href: string; className?: string; children: ReactNode } & VariantProps<typeof buttonStyles>) {
  return <Link href={href} className={cn(buttonStyles({ variant, size }), "focus-ring", className)}>{children}</Link>;
}

// ───────── Card ─────────
export function Card({ className, children, glass }: { className?: string; children: ReactNode; glass?: boolean }) {
  return <section className={cn("rounded-[16px] border border-line bg-surface", glass && "glass", className)}>{children}</section>;
}
export function CardHeader({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-5 pt-5", className)}>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        {subtitle && <p className="mt-0.5 text-[13px] leading-snug text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

// ───────── Badge ─────────
const badgeTone = {
  neutral: "bg-white/5 text-muted border-line",
  accent: "bg-accent/12 text-accent-2 border-accent/25",
  success: "bg-success/12 text-success border-success/25",
  warning: "bg-warning/12 text-warning border-warning/25",
  danger: "bg-danger/12 text-danger border-danger/25",
  vip: "bg-[#c9a24b]/12 text-[#e4c16f] border-[#c9a24b]/30",
} as const;
export type Tone = keyof typeof badgeTone;
export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5", badgeTone[tone], className)}>{children}</span>;
}

// ───────── Tooltip (CSS only, accessible via title fallback) ─────────
export function Tip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex" tabIndex={0} aria-label={text}>
      {children}
      <span role="tooltip" className="pointer-events-none absolute bottom-full right-0 z-30 mb-2 hidden w-56 max-w-[70vw] rounded-lg border border-line bg-elevated px-3 py-2 text-left text-xs font-normal normal-case leading-snug tracking-normal text-fg shadow-xl group-hover:block group-focus:block sm:left-1/2 sm:right-auto sm:-translate-x-1/2">{text}</span>
    </span>
  );
}

// ───────── Progress ─────────
export function Segments({ parts, height = 8 }: { parts: { value: number; color: string; label: string }[]; height?: number }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div className="flex w-full overflow-hidden rounded-full bg-white/5" style={{ height }} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
      {parts.map((p) => p.value > 0 && <div key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} className="transition-all duration-500" />)}
    </div>
  );
}
export function Bar({ value, color = "#648CFF", height = 8 }: { value: number; color?: string; height?: number }) {
  return (
    <div className="w-full overflow-hidden rounded-full bg-white/5" style={{ height }} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, Math.max(0, value * 100))}%`, background: color }} />
    </div>
  );
}

// ───────── Skeleton / empty / error ─────────
export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton h-4", className)} aria-hidden />;
export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-12 text-center">
      {icon && <div className="mb-3 grid size-11 place-items-center rounded-xl bg-white/5 text-accent-2">{icon}</div>}
      <h4 className="text-[15px] font-semibold">{title}</h4>
      <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
      <span>{message}</span>
      {onRetry && <Button size="sm" variant="ghost" onClick={onRetry}>Retry</Button>}
    </div>
  );
}

// ───────── Tabs ─────────
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; count?: number }[] }) {
  return (
    <div role="tablist" className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1">
      {items.map((i) => (
        <button key={i.id} role="tab" aria-selected={value === i.id} onClick={() => onChange(i.id)}
          className={cn("focus-ring whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors", value === i.id ? "bg-elevated text-fg shadow-sm" : "text-muted hover:text-fg")}>
          {i.label}{typeof i.count === "number" && <span className="ml-1.5 text-xs text-muted tabular">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ───────── Side sheet ─────────
export function Sheet({ open, onClose, title, subtitle, children }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <motion.aside initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.2 }} className="relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0"><h2 className="truncate text-base font-semibold">{title}</h2>{subtitle && <div className="mt-0.5 text-sm text-muted">{subtitle}</div>}</div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close panel"><X className="size-4" /></Button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </motion.aside>
    </div>
  );
}

// ───────── Toasts ─────────
interface Toast { id: number; tone: "success" | "error" | "info"; text: string }
const ToastCtx = createContext<(tone: Toast["tone"], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-3), { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <motion.div key={t.id} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            className={cn("pointer-events-auto rounded-xl border px-4 py-3 text-sm shadow-xl", t.tone === "success" && "border-success/30 bg-[#0f2418] text-success", t.tone === "error" && "border-danger/30 bg-[#2a1214] text-danger", t.tone === "info" && "border-line bg-elevated text-fg")}>
            {t.text}
          </motion.div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function Stat({ label, value, hint, tip, tone }: { label: string; value: ReactNode; hint?: ReactNode; tip?: string; tone?: "danger" | "warning" | "success" | "accent" }) {
  const c = tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : tone === "accent" ? "text-accent-2" : "text-fg";
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-wider text-muted">{label}{tip && <Tip text={tip}><span className="grid size-4 place-items-center rounded-full border border-line text-[10px] normal-case">?</span></Tip>}</div>
      <div className={cn("mt-1 text-[28px] font-semibold leading-none tracking-tight tabular", c)}>{value}</div>
      {hint && <div className="mt-1.5 text-[12.5px] text-muted">{hint}</div>}
    </div>
  );
}
