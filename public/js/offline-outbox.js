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

// Offline reply outbox (perf wave 2026-12). A reply written with no signal
// (or whose send dies on the network) waits in IndexedDB with the
// Idempotency-Key it was first given, shows in the thread as "waiting to
// send", and goes out on `online`, page load, the tab coming back into view
// and Background Sync (where the browser has it).
//
// Exactly once: the key is fixed when the reply is queued and every retry
// reuses it, so the server (posts.idempotency_key, unique per author) turns a
// repeat into a replay of the first reply. On top of that a Web Lock lets
// only one tab send at a time, and an item leaves the outbox only after the
// server said yes. A network error or 5xx keeps it for the next try; a clear
// refusal (4xx) marks it failed so the member can see why and drop it.
// Pictures need a connection: only text replies are queued.
import {
  currentNamespace, deleteOutboxItem, listOutbox, putOutboxItem,
} from "./offline-store.js";
                                                     

export const OUTBOX_LOCK = "wempos-forum-outbox";
export const OUTBOX_SYNC_TAG = "forum-outbox";
// How much of the server's refusal we keep to show on a failed reply.
const OUTBOX_ERROR_MAX = 300;

                                                   
                                                            

const fieldOf = (value         , key        )          =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** A failure that says nothing about the reply itself: no answer, or a 5xx / 429. */
export function isRetryableFailure(error         )          {
  const status = fieldOf(error, "status");
  if (typeof status !== "number") return true;
  return status >= 500 || status === 429 || status === 408;
}

// fetch()'s own wording when no answer came: Chromium, Firefox, WebKit.
const NETWORK_WORDING = /failed to fetch|networkerror|network error|load failed|network connection/i;

/**
 * api() threw without any HTTP answer (offline, DNS, dropped connection), as
 * opposed to a bug in our own code, which must still show as an error.
 */
export function isNetworkFailure(error         , offline          = globalThis.navigator?.onLine === false)          {
  if (typeof fieldOf(error, "status") === "number" || fieldOf(error, "name") === "AbortError") return false;
  if (!(error instanceof TypeError)) return false;
  return offline || NETWORK_WORDING.test(String(fieldOf(error, "message") ?? ""));
}

// Only one tab sends: Web Locks where the browser has them, else this tab's
// own queue (the server's idempotency key still stops doubles across tabs).
let localChain                   = Promise.resolve();
export const defaultLock       = (run) => {
  const locks = (globalThis.navigator                         )?.locks;
  if (locks && typeof locks.request === "function") {
    return locks.request(OUTBOX_LOCK, { mode: "exclusive" }, () => run());
  }
  const next = localChain.then(run, run);
  localChain = next.catch(() => {});
  return next;
};

                             
                            
                            
                        
                                  
 

export async function queueReply(input            , now         = Date.now())                      {
  const ns = currentNamespace();
  if (!ns) throw new Error("signed out"); // i18n-ignore -- caught by the composer, never painted
  const item             = {
    key: input.idempotencyKey, ns, threadId: Number(input.threadId), targetId: Number(input.targetId),
    body: input.body, createdAt: now, state: "waiting",
  };
  await putOutboxItem(item);
  requestBackgroundSync();
  return item;
}

export async function pendingReplies(threadId         )                        {
  const wanted = Number(threadId);
  try {
    return (await listOutbox()).filter((item) => item.threadId === wanted);
  } catch {
    return [];
  }
}

export async function discardReply(key        )                {
  await deleteOutboxItem(key).catch(() => {});
}

                                                                           

/**
 * Sends every waiting reply of the signed-in member, oldest first, under the
 * outbox lock. Stops at the first retryable failure (the signal is probably
 * gone again) and leaves the rest for the next try.
 */
export async function flushOutbox(send      , { lock = defaultLock }                  = {})                       {
  const ns = currentNamespace();
  const result              = { sent: 0, failed: 0, kept: 0 };
  if (!ns) return result;
  await lock(async () => {
    // Read inside the lock: another tab may have just sent some.
    const items = (await listOutbox(ns)).filter((item) => item.state === "waiting");
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]              ;
      if (currentNamespace() !== ns) return;
      try {
        await send(item);
        await deleteOutboxItem(item.key);
        result.sent += 1;
      } catch (error) {
        // 410: it went through earlier and has been deleted since: done.
        if (fieldOf(error, "status") === 410) {
          await deleteOutboxItem(item.key);
          result.sent += 1;
          continue;
        }
        if (isRetryableFailure(error)) {
          result.kept = items.length - index;
          return;
        }
        const message = fieldOf(error, "message");
        await putOutboxItem({ ...item, state: "failed", error: typeof message === "string" ? message.slice(0, OUTBOX_ERROR_MAX) : "" });
        result.failed += 1;
      }
    }
  });
  return result;
}

export function requestBackgroundSync()       {
  const container = (globalThis.navigator                         )?.serviceWorker;
  if (!container || typeof container.ready?.then !== "function") return;
  container.ready.then((registration) => {
    const sync = fieldOf(registration, "sync")                                                             ;
    return sync?.register?.(OUTBOX_SYNC_TAG);
  }).catch(() => {});
}
