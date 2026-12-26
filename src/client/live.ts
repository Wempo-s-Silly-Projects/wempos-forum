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

// The page's side of the live connection (api/live/): one WebSocket per
// visible tab that says "something changed", so the pollers can rest. While
// it's down, or on a copy of the forum without it, everything polls like
// before (docs/request-budget.md). Messages carry ids and counts, never text;
// whoever listens asks the normal routes for the rest.

export interface LiveReply { readonly id: number; readonly parent: number; readonly root: number; readonly n: number }
export interface LiveEvents {
  // gap: something may have been missed, so read what's on screen again.
  hello: { readonly gap: boolean };
  reply: LiveReply;
  unread: { readonly count: number };
  roster: { readonly online: unknown[] };
  // The build the forum runs now, to compare with this page's own.
  build: { readonly build: string };
  dm: object;
  lobby: object;
}
type Handler<T> = (message: T) => void;

export interface LiveSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data?: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(text: string): void;
  close(code?: number): void;
}
export interface LiveEnv {
  readonly enabled: boolean;
  open(): LiveSocket;
  hidden(): boolean;
  now(): number;
  random(): number;
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

// The hub's heartbeat is every 50 s (api/live/hub.ts HEARTBEAT_MS).
export const SILENCE_MS = 130_000;
export const HIDDEN_CLOSE_MS = 5 * 60_000;
export const SETTLE_MS = 3_000;
const FIRST_RETRY_MS = 5_000;
const LAST_RETRY_MS = 15 * 60_000;
// A connection that lived this long was a good one: the next retry is quick.
const STEADY_MS = 60_000;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parse(data: unknown): Record<string, unknown> | null {
  if (typeof data !== "string") return null;
  try {
    const message: unknown = JSON.parse(data);
    return message && typeof message === "object" ? message as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

// One timer for "do this within so long": asked again while it waits, it keeps
// the earlier moment. A catch-up spread over seconds never holds back a reply
// that comes in meanwhile.
export function earliestTimer(run: () => void, env: Pick<LiveEnv, "now" | "setTimeout" | "clearTimeout">): (delayMs: number) => void {
  let waiting: { readonly id: unknown; readonly due: number } | null = null;
  return (delayMs) => {
    const due = env.now() + delayMs;
    if (waiting && waiting.due <= due) return;
    if (waiting) env.clearTimeout(waiting.id);
    waiting = { due, id: env.setTimeout(() => {
      waiting = null;
      run();
    }, delayMs) };
  };
}

export interface Live {
  on<K extends keyof LiveEvents>(type: K, handler: Handler<LiveEvents[K]>): void;
  connected(): boolean;
  settled(): Promise<void>;
  follow(visitor: string, onPost: boolean): void;
  watch(postId: number): void;
  visibilityChanged(): void;
  leaving(): void;
  back(): void;
}

export function createLive(env: LiveEnv): Live {
  const handlers = new Map<string, Handler<never>[]>();
  let visitor: string | null = null;
  let socket: LiveSocket | null = null;
  let opened = false;
  let greeted = false;
  let greetedBefore = false;
  let openedAt = 0;
  let failures = 0;
  let watching = 0;
  let retryTimer: unknown = null;
  let silenceTimer: unknown = null;
  let hiddenTimer: unknown = null;
  let waiters: (() => void)[] = [];
  let tried = false;

  const emit = <K extends keyof LiveEvents>(type: K, message: LiveEvents[K]): void => {
    for (const handler of handlers.get(type) ?? []) {
      try {
        (handler as Handler<LiveEvents[K]>)(message);
      } catch {
        // One listener's trouble is not the others'.
      }
    }
  };
  const settle = (): void => {
    tried = true;
    waiters.forEach((done) => done());
    waiters = [];
  };
  const stopTimer = (id: unknown): null => {
    if (id !== null) env.clearTimeout(id);
    return null;
  };
  const sendWatch = (): void => {
    try {
      if (socket && opened) socket.send(JSON.stringify({ watch: watching }));
    } catch {
      // Closed under us; it's sent again on the next open.
    }
  };

  // Lets go of the socket without hearing its close event.
  const drop = (): void => {
    const old = socket;
    socket = null;
    opened = false;
    greeted = false;
    silenceTimer = stopTimer(silenceTimer);
    if (!old) return;
    old.onopen = old.onmessage = old.onclose = null;
    try {
      old.close(1000);
    } catch {
      // Already closed.
    }
  };
  const retryLater = (): void => {
    retryTimer = stopTimer(retryTimer);
    const ceiling = Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures);
    failures += 1;
    // Spread out, so a deploy doesn't bring every tab back in the same second.
    retryTimer = env.setTimeout(() => {
      retryTimer = null;
      connect();
    }, ceiling * (0.1 + 0.9 * env.random()));
  };
  const lost = (): void => {
    if (greeted && env.now() - openedAt >= STEADY_MS) failures = 0;
    drop();
    settle();
    retryLater();
  };
  const listenForSilence = (): void => {
    silenceTimer = stopTimer(silenceTimer);
    silenceTimer = env.setTimeout(lost, SILENCE_MS);
  };

  const greet = (gap: boolean): void => {
    greeted = true;
    emit("hello", { gap: gap || greetedBefore });
    greetedBefore = true;
    settle();
  };
  const hear = (data: unknown): void => {
    listenForSilence();
    const message = parse(data);
    if (!message) return;
    if (message.t === "hello") greet(message.gap === true);
    // A hub that couldn't greet us properly at first still beats.
    else if (message.t === "hb" && !greeted) greet(true);
    if ((message.t === "hello" || message.t === "unread")) {
      const count = message.t === "hello" ? message.unread : message.count;
      if (isCount(count)) emit("unread", { count });
    }
    if ((message.t === "hello" || message.t === "roster") && Array.isArray(message.online)) emit("roster", { online: message.online });
    if (typeof message.build === "string" && message.build) emit("build", { build: message.build });
    if (message.t === "dm" || message.t === "lobby") emit(message.t, {});
    if (message.t === "reply") {
      const { id, parent, root, n } = message;
      if (isCount(id) && isCount(parent) && isCount(root)) emit("reply", { id, parent, root, n: isCount(n) ? n : 1 });
    }
  };

  // Hidden tabs don't start one: connect() runs again when the tab shows.
  function connect(): void {
    if (!env.enabled || visitor === null || socket || env.hidden()) return;
    retryTimer = stopTimer(retryTimer);
    let next: LiveSocket;
    try {
      next = env.open();
    } catch {
      settle();
      retryLater();
      return;
    }
    socket = next;
    openedAt = env.now();
    next.onopen = () => {
      opened = true;
      if (watching > 0) sendWatch();
    };
    next.onmessage = (event) => hear(event.data);
    next.onclose = lost;
    listenForSilence();
  }

  return {
    on(type, handler) {
      handlers.set(type, [...(handlers.get(type) ?? []), handler]);
    },
    connected: () => greeted,
    // Whether to poll is known: connected, or the first try didn't work out
    // (or takes too long to wait for).
    settled() {
      if (!env.enabled || greeted || tried) return Promise.resolve();
      return new Promise((resolve) => {
        waiters.push(resolve);
        env.setTimeout(resolve, SETTLE_MS);
      });
    },
    // Every page render says who is looking. Signing in or out starts over:
    // a connection belongs to the person who opened it.
    follow(who, onPost) {
      if (!onPost) this.watch(0);
      if (who === visitor) return;
      visitor = who;
      greetedBefore = false;
      drop();
      connect();
    },
    watch(postId) {
      if (postId === watching) return;
      watching = postId;
      sendWatch();
    },
    visibilityChanged() {
      hiddenTimer = stopTimer(hiddenTimer);
      if (env.hidden()) hiddenTimer = env.setTimeout(drop, HIDDEN_CLOSE_MS);
      else if (retryTimer === null) connect();
    },
    // A page in the back/forward cache can't hold a socket.
    leaving: drop,
    back: connect,
  };
}

function browserEnv(): LiveEnv {
  const doc = globalThis.document as Document | undefined;
  return {
    enabled: typeof globalThis.WebSocket === "function"
      && doc?.querySelector?.<HTMLMetaElement>('meta[name="live-connection"]')?.content === "1",
    open() {
      const url = new URL("/api/live", globalThis.location.href);
      url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
      return new WebSocket(url) as unknown as LiveSocket;
    },
    hidden: () => Boolean(doc?.hidden),
    now: () => Date.now(),
    random: () => Math.random(),
    setTimeout: (handler, ms) => {
      const id = globalThis.setTimeout(handler, ms);
      // Never keeps a Node test process alive (the browser has no unref).
      (id as unknown as { unref?: () => void }).unref?.();
      return id;
    },
    clearTimeout: (id) => globalThis.clearTimeout(id as number),
  };
}

const live = createLive(browserEnv());
if (typeof document !== "undefined" && typeof window !== "undefined") {
  document.addEventListener?.("visibilitychange", () => live.visibilityChanged());
  window.addEventListener?.("pagehide", () => live.leaving());
  window.addEventListener?.("pageshow", (event) => { if (event.persisted) live.back(); });
}

export const onLive: Live["on"] = (type, handler) => live.on(type, handler);
export const liveConnected = (): boolean => live.connected();
export const liveSettled = (): Promise<void> => live.settled();
export const watchPost = (postId: number): void => live.watch(postId);
export const followLive = (user: { readonly id?: unknown } | null | undefined, routeName: string): void =>
  live.follow(user ? "member:" + String(user.id) : "guest", routeName === "post");

// The ids to add from a fresh page of replies: not on screen yet, and newer
// than the oldest one shown while "load older replies" still covers the rest.
export function missingReplies<T extends { readonly id: unknown }>(fresh: readonly T[], shown: readonly number[], hasOlder: boolean): T[] {
  const oldest = shown.length > 0 && hasOlder ? Math.min(...shown) : 0;
  return fresh.filter((reply) => Number(reply.id) > oldest && !shown.includes(Number(reply.id)));
}
