"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export interface ApiFailure { code: string; message: string; details?: any } // eslint-disable-line @typescript-eslint/no-explicit-any

export async function apiCall<T = any>(url: string, init?: RequestInit): Promise<{ ok: true; data: T; status: number } | { ok: false; error: ApiFailure; status: number; body: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    const res = await fetch(url, { cache: "no-store", ...init });
    const text = await res.text();
    let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    try { json = text ? JSON.parse(text) : null; } catch { /* non-json */ }
    if (res.ok) return { ok: true, data: json as T, status: res.status };
    return { ok: false, status: res.status, body: json, error: json?.error ?? { code: "HTTP_" + res.status, message: `Request failed (${res.status}).` } };
  } catch {
    return { ok: false, status: 0, body: null, error: { code: "NETWORK", message: "Could not reach the server. Check your connection and try again." } };
  }
}

export const post = <T = any>(url: string, body?: unknown) => // eslint-disable-line @typescript-eslint/no-explicit-any
  apiCall<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

/** Tiny SWR-style hook: fetch on mount, optional polling, manual reload. Server state is the source of truth. */
export function useApi<T = any>(url: string | null, opts: { refreshMs?: number } = {}) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiFailure | null>(null);
  const [loading, setLoading] = useState(!!url);
  const alive = useRef(true);
  const load = useCallback(async (silent = false) => {
    if (!url) return;
    if (!silent) setLoading(true);
    const r = await apiCall<T>(url);
    if (!alive.current) return;
    if (r.ok) { setData(r.data); setError(null); } else setError(r.error);
    setLoading(false);
  }, [url]);
  useEffect(() => {
    alive.current = true;
    setData(null);
    void load();
    return () => { alive.current = false; };
  }, [load]);
  useEffect(() => {
    if (!opts.refreshMs || !url) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(true); }, opts.refreshMs);
    return () => clearInterval(t);
  }, [opts.refreshMs, url, load]);
  return { data, error, loading, reload: () => load(true), setData };
}

export const fmtTime = (iso?: string | null, withDate = false) => {
  if (!iso) return "—";
  const d = new Date(iso);
  const t = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  return withDate ? `${d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" })} ${t}` : t;
};
export const fmtINR = (n: number) => "₹" + n.toLocaleString("en-IN");
export const pct = (n: number) => `${Math.round(n * 100)}%`;
export const minutesBetween = (a?: string | null, b?: string | null) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 60000) : 0);
