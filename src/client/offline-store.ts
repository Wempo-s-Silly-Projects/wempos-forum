// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// Offline threads + reply outbox storage (perf wave 2026-12). Threads a
// member opened are kept in IndexedDB so they still read with no signal, and
// replies written offline wait here until they can be sent.
//
// Privacy rules, all enforced in this file:
// - Members only. Guests save nothing (a guest's copy could only ever be
//   public data, and a shared browser shouldn't keep it).
// - Every record carries the account namespace (a SHA-256 of the member id,
//   never the id itself). The store remembers its owner: a different account,
//   a sign-out or an expired session wipes BOTH stores before anything else.
// - Never a hidden post: copies keep only rows marked public, the server is
//   asked whenever we're online which saved posts this member may still see
//   (POST /api/posts/still-visible) and the rest is dropped, and blocking a
//   member drops their posts on the spot.
// - At most OFFLINE_MAX_THREADS threads, none older than OFFLINE_MAX_AGE_MS.
// Without IndexedDB (private window, old browser, node tests) it all turns
// into quiet no-ops; tests plug in memory stores with setOfflineBackends().
import { clear, createStore, del, entries, set } from "./vendor/idb-keyval.js";

export const OFFLINE_MAX_THREADS = 50;
export const OFFLINE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
// Mirrors STILL_VISIBLE_MAX_REPLIES in api/offline-visibility.ts.
export const OFFLINE_MAX_REPLIES = 200;
export const STILL_VISIBLE_PATH = "/api/posts/still-visible";
const OWNER_KEY = "meta:owner";
const THREAD_PREFIX = "t:";

/** The slice of idb-keyval each store uses. */
export interface KeyValueStore {
  entries(): Promise<[IDBValidKey, unknown][]>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  clear(): Promise<void>;
}

/** One post or reply as the thread page draws it (the API's own shape). */
export interface SavedPost {
  readonly id: number | string;
  readonly visibility?: unknown;
  readonly author?: { readonly id?: unknown } | null;
  readonly [field: string]: unknown;
}

export interface SavedPostDetail extends SavedPost {
  readonly replies: readonly SavedPost[];
}

export interface SavedThread {
  readonly ns: string;
  readonly id: number;
  readonly savedAt: number;
  readonly post: SavedPostDetail;
}

export interface OutboxItem {
  readonly key: string;
  readonly ns: string;
  readonly threadId: number;
  readonly targetId: number;
  readonly body: string;
  readonly createdAt: number;
  readonly state: "waiting" | "failed";
  readonly error?: string;
}

export interface Verdict {
  readonly id: number;
  readonly visible: boolean;
  readonly replies: readonly number[];
}

const fieldOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

function idbStore(dbName: string, storeName: string): KeyValueStore | null {
  try {
    if (typeof indexedDB === "undefined") return null;
    const store = createStore(dbName, storeName);
    return {
      entries: () => entries(store),
      set: (key, value) => set(key, value, store),
      del: (key) => del(key, store),
      clear: () => clear(store),
    };
  } catch {
    return null;
  }
}

let backends: { threads: KeyValueStore | null; outbox: KeyValueStore | null } | null = null;
let currentNs: string | null = null;

function stores(): { threads: KeyValueStore | null; outbox: KeyValueStore | null } {
  backends ??= {
    threads: idbStore("wempos-forum-offline-threads", "threads"),
    outbox: idbStore("wempos-forum-offline-outbox", "outbox"),
  };
  return backends;
}

/** Tests: swap in memory stores (null = IndexedDB again on next use). */
export function setOfflineBackends(next: { threads: KeyValueStore | null; outbox: KeyValueStore | null } | null): void {
  backends = next;
  currentNs = null;
}

/** A Map-backed KeyValueStore (tests, and a fallback shape reference). */
export function memoryStore(): KeyValueStore & { readonly map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    entries: async () => [...map.entries()],
    set: async (key, value) => { map.set(key, structuredClone(value)); },
    del: async (key) => { map.delete(key); },
    clear: async () => { map.clear(); },
  };
}

/** The account namespace: SHA-256 of a fixed label and the member id, hex. */
export async function accountNamespace(userId: unknown): Promise<string> {
  const bytes = new TextEncoder().encode("wempos-forum-offline:" + String(userId));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// ---- pure helpers (tested directly) ----------------------------------------

const isPublic = (post: unknown): boolean => {
  const visibility = fieldOf(post, "visibility");
  return visibility === undefined || visibility === "public";
};
const authorId = (post: unknown): number => Number(fieldOf(fieldOf(post, "author"), "id"));

/** The copy we keep: the root and its public replies, or null if the root isn't public. */
export function sanitizeThread(post: unknown): SavedPostDetail | null {
  const id = Number(fieldOf(post, "id"));
  if (!Number.isSafeInteger(id) || id < 1 || !isPublic(post)) return null;
  const replies = fieldOf(post, "replies");
  const kept = (Array.isArray(replies) ? replies : []).filter(isPublic).slice(0, OFFLINE_MAX_REPLIES);
  return { ...(post as SavedPost), replies: kept as SavedPost[] };
}

/** Which records stay: too old ones go, then only the newest OFFLINE_MAX_THREADS. */
export function planPrune(
  threads: readonly SavedThread[], now: number,
  { max = OFFLINE_MAX_THREADS, maxAgeMs = OFFLINE_MAX_AGE_MS }: { max?: number; maxAgeMs?: number } = {},
): { keep: SavedThread[]; drop: SavedThread[] } {
  const fresh = threads.filter((thread) => now - thread.savedAt <= maxAgeMs && thread.savedAt <= now + 60_000);
  const keep = [...fresh].sort((a, b) => b.savedAt - a.savedAt).slice(0, max);
  const kept = new Set(keep);
  return { keep, drop: threads.filter((thread) => !kept.has(thread)) };
}

/** A thread after the server's answer: null when the root went, else only visible replies. */
export function applyVerdict(thread: SavedThread, verdict: Verdict | undefined): SavedThread | null {
  if (!verdict || !verdict.visible) return null;
  const allowed = new Set(verdict.replies.map(Number));
  const replies = thread.post.replies.filter((reply) => allowed.has(Number(reply.id)));
  return { ...thread, post: { ...thread.post, replies } };
}

/** A thread without one member's posts: null when they started it. */
export function withoutAuthor(thread: SavedThread, blockedId: unknown): SavedThread | null {
  const blocked = Number(blockedId);
  if (authorId(thread.post) === blocked) return null;
  return { ...thread, post: { ...thread.post, replies: thread.post.replies.filter((reply) => authorId(reply) !== blocked) } };
}

export const threadKey = (ns: string, id: number): string => `${THREAD_PREFIX}${ns}:${id}`;

// ---- owner + wipe ------------------------------------------------------------

/** Sign-out / account switch: both stores go (wave27 storage-wipe sweep). */
export async function clearAllOffline(): Promise<void> {
  currentNs = null;
  const { threads, outbox } = stores();
  await Promise.all([threads?.clear(), outbox?.clear()].map((done) => Promise.resolve(done).catch(() => {})));
}

async function readOwner(): Promise<string | null> {
  const threads = stores().threads;
  if (!threads) return null;
  const all = await threads.entries();
  const owner = all.find(([key]) => key === OWNER_KEY)?.[1];
  return typeof owner === "string" ? owner : null;
}

/**
 * Call with the session's user (null = signed out or session expired). A
 * different account than the one the stores belong to wipes them first.
 * Returns the namespace now in use, or null for guests.
 */
export async function syncOfflineOwner(userId: unknown): Promise<string | null> {
  const threads = stores().threads;
  if (userId === null || userId === undefined || userId === "") {
    if ((await readOwner().catch(() => null)) !== null) await clearAllOffline();
    currentNs = null;
    return null;
  }
  const ns = await accountNamespace(userId);
  try {
    const owner = await readOwner();
    if (owner !== ns) {
      await clearAllOffline();
      await threads?.set(OWNER_KEY, ns);
    }
  } catch {
    return null;
  }
  currentNs = ns;
  return ns;
}

/** The namespace in use: this tab's member, else (offline reader) the stored owner. */
export async function activeNamespace(): Promise<string | null> {
  return currentNs ?? await readOwner().catch(() => null);
}

// ---- threads -----------------------------------------------------------------

async function allThreads(ns: string): Promise<SavedThread[]> {
  const threads = stores().threads;
  if (!threads) return [];
  const prefix = THREAD_PREFIX + ns + ":";
  return (await threads.entries())
    .filter(([key]) => typeof key === "string" && key.startsWith(prefix))
    .map(([, value]) => value as SavedThread);
}

async function writeThreads(updates: readonly SavedThread[], drops: readonly SavedThread[]): Promise<void> {
  const threads = stores().threads;
  if (!threads) return;
  await Promise.all([
    ...drops.map((thread) => threads.del(threadKey(thread.ns, thread.id))),
    ...updates.map((thread) => threads.set(threadKey(thread.ns, thread.id), thread)),
  ]);
}

/** Keep (or refresh) the thread this member just opened. Guests: nothing. */
export async function saveThread(post: unknown, now: number = Date.now()): Promise<void> {
  const ns = currentNs;
  if (!ns) return;
  const id = Number(fieldOf(post, "id"));
  const clean = sanitizeThread(post);
  try {
    if (!clean) {
      if (Number.isSafeInteger(id)) await stores().threads?.del(threadKey(ns, id));
      return;
    }
    const record: SavedThread = { ns, id, savedAt: now, post: clean };
    await stores().threads?.set(threadKey(ns, id), record);
    const { drop } = planPrune(await allThreads(ns), now);
    await writeThreads([], drop);
  } catch { /* storage full or blocked: offline copies are a bonus */ }
}

/** Saved threads of the active member, newest first, expired ones left out. */
export async function listSavedThreads(now: number = Date.now()): Promise<SavedThread[]> {
  const ns = await activeNamespace();
  if (!ns) return [];
  try {
    return planPrune(await allThreads(ns), now).keep;
  } catch {
    return [];
  }
}

export async function readSavedThread(id: unknown, now: number = Date.now()): Promise<SavedThread | null> {
  const wanted = Number(id);
  return (await listSavedThreads(now)).find((thread) => thread.id === wanted) ?? null;
}

export async function dropSavedThread(id: unknown): Promise<void> {
  const ns = await activeNamespace();
  if (!ns) return;
  await stores().threads?.del(threadKey(ns, Number(id))).catch(() => {});
}

/** Blocking someone drops their posts from every saved copy right away. */
export async function purgeAuthor(blockedId: unknown): Promise<void> {
  const ns = await activeNamespace();
  if (!ns) return;
  try {
    const updates: SavedThread[] = [];
    const drops: SavedThread[] = [];
    for (const thread of await allThreads(ns)) {
      const next = withoutAuthor(thread, blockedId);
      if (next === null) drops.push(thread);
      else if (next.post.replies.length !== thread.post.replies.length) updates.push(next);
    }
    await writeThreads(updates, drops);
  } catch { /* nothing saved to purge */ }
}

type PostJson = (path: string, options: { method: string; body: unknown }) => Promise<unknown>;

/**
 * Online check-up: ask the server which saved posts this member may still
 * see and drop the rest. A failed ask changes nothing (it runs again on the
 * next page load or reconnect); a malformed answer drops everything, since
 * keeping a copy we couldn't verify is the unsafe side.
 */
export async function revalidateSaved(post: PostJson, now: number = Date.now()): Promise<void> {
  const ns = currentNs;
  if (!ns) return;
  const { keep, drop } = planPrune(await allThreads(ns).catch(() => []), now);
  await writeThreads([], drop).catch(() => {});
  if (keep.length === 0) return;
  const reply = await post(STILL_VISIBLE_PATH, {
    method: "POST",
    body: { threads: keep.map((thread) => ({ id: thread.id, replies: thread.post.replies.map((r) => Number(r.id)) })) },
  });
  if (currentNs !== ns) return;
  const list = fieldOf(reply, "threads");
  const verdicts = new Map<number, Verdict>();
  for (const row of Array.isArray(list) ? list : []) {
    const replies = fieldOf(row, "replies");
    verdicts.set(Number(fieldOf(row, "id")), {
      id: Number(fieldOf(row, "id")),
      visible: fieldOf(row, "visible") === true,
      replies: Array.isArray(replies) ? replies.map(Number) : [],
    });
  }
  const updates: SavedThread[] = [];
  const drops: SavedThread[] = [];
  for (const thread of keep) {
    const next = applyVerdict(thread, verdicts.get(thread.id));
    if (next === null) drops.push(thread);
    else if (next.post.replies.length !== thread.post.replies.length) updates.push(next);
  }
  await writeThreads(updates, drops).catch(() => {});
}

// ---- outbox records ------------------------------------------------------------

export async function putOutboxItem(item: OutboxItem): Promise<void> {
  const outbox = stores().outbox;
  if (!outbox) throw new Error("no offline storage"); // i18n-ignore -- caught by the composer, never painted
  await outbox.set(item.key, item);
}

export async function deleteOutboxItem(key: string): Promise<void> {
  await stores().outbox?.del(key);
}

/** The active member's queued replies, oldest first. */
export async function listOutbox(ns?: string | null): Promise<OutboxItem[]> {
  const owner = ns ?? await activeNamespace();
  const outbox = stores().outbox;
  if (!owner || !outbox) return [];
  return (await outbox.entries())
    .map(([, value]) => value as OutboxItem)
    .filter((item) => item && item.ns === owner)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export const currentNamespace = (): string | null => currentNs;
export const offlineStorageAvailable = (): boolean => stores().threads !== null && stores().outbox !== null;
