import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { EventState } from "../types";
import { getConfig } from "../config/env";

export class DuplicateEventError extends Error {}
export class VersionConflictError extends Error {}

/** Persistence port. Two adapters: file-backed demo store and Supabase. The engine never sees either. */
export interface Store {
  readonly kind: "memory" | "supabase";
  list(): Promise<EventState[]>;
  /** Only LIVE events that are RUNNING — what the scheduler needs each minute (cheap even with thousands of past events). */
  listActive(): Promise<EventState[]>;
  get(eventId: string): Promise<EventState | null>;
  create(state: EventState): Promise<void>;
  /** Optimistic concurrency: succeeds only if the persisted version equals state.version, then increments it. */
  save(state: EventState): Promise<void>;
  remove(eventId: string): Promise<void>;
  /** Re-keys an event's public ID (used to archive a CLOSED event so its ID can be reused by a new run). */
  rename(eventId: string, newEventId: string): Promise<void>;
}

const clone = <T>(v: T): T => structuredClone(v);

class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private events = new Map<string, EventState>();
  private loaded = false;
  private file: string | null;

  constructor() {
    const dir = process.env.BB_DATA_DIR || (process.env.VERCEL ? path.join(os.tmpdir(), "basil-brass") : ".data");
    this.file = path.resolve(dir, "store.json");
  }
  private load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (this.file && fs.existsSync(this.file)) {
        const j = JSON.parse(fs.readFileSync(this.file, "utf8")) as { events: EventState[] };
        for (const e of j.events) this.events.set(e.config.eventId.toLowerCase(), e);
      }
    } catch {
      /* corrupt demo file: start clean */
    }
  }
  private flush() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ events: [...this.events.values()] }));
      fs.renameSync(tmp, this.file);
    } catch {
      /* read-only filesystem: stay in-memory */
    }
  }
  async list() {
    this.load();
    return [...this.events.values()].map(clone).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async listActive() {
    return (await this.list()).filter((e) => e.mode === "LIVE" && e.status === "RUNNING");
  }
  async get(eventId: string) {
    this.load();
    const e = this.events.get(eventId.toLowerCase());
    return e ? clone(e) : null;
  }
  async create(state: EventState) {
    this.load();
    const k = state.config.eventId.toLowerCase();
    if (this.events.has(k)) throw new DuplicateEventError(`Event ${state.config.eventId} already exists.`);
    this.events.set(k, clone(state));
    this.flush();
  }
  async save(state: EventState) {
    this.load();
    const k = state.config.eventId.toLowerCase();
    const cur = this.events.get(k);
    if (!cur) throw new Error(`Event ${state.config.eventId} not found.`);
    if (cur.version !== state.version) throw new VersionConflictError("Event was modified concurrently.");
    const next = clone(state);
    next.version += 1;
    this.events.set(k, next);
    state.version = next.version;
    this.flush();
  }
  async rename(eventId: string, newEventId: string) {
    this.load();
    const cur = this.events.get(eventId.toLowerCase());
    if (!cur) return;
    this.events.delete(eventId.toLowerCase());
    cur.config.eventId = newEventId;
    this.events.set(newEventId.toLowerCase(), cur);
    this.flush();
  }
  async remove(eventId: string) {
    this.load();
    this.events.delete(eventId.toLowerCase());
    this.flush();
  }
}

const g = globalThis as unknown as { __bbStore?: Store };

export async function getStore(): Promise<Store> {
  if (g.__bbStore) return g.__bbStore;
  if (getConfig().supabase.configured) {
    const { SupabaseStore } = await import("./supabase-store");
    g.__bbStore = new SupabaseStore();
  } else g.__bbStore = new MemoryStore();
  return g.__bbStore;
}

/** Test hook: swap in a fresh store. */
export function __setStoreForTests(s: Store | null) {
  if (s) g.__bbStore = s;
  else delete g.__bbStore;
}
export function createMemoryStoreForTests(): Store {
  const old = process.env.BB_DATA_DIR;
  process.env.BB_DATA_DIR = path.join(os.tmpdir(), `bb-test-${process.pid}-${Math.random().toString(36).slice(2)}`);
  const s = new MemoryStore();
  process.env.BB_DATA_DIR = old;
  return s;
}
