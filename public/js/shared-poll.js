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

// Shared poller (request budget, docs/request-budget.md): one timer that
// asks the Worker for something every intervalMs, with two rules on top.
//
// 1. A hidden tab makes no requests at all. Its timer is dropped on
//    visibilitychange; when the tab shows again it catches up at once if the
//    last answer is older than the interval, else when it comes due.
// 2. Several tabs of this browser share one request per interval. Each
//    visible tab schedules its tick for "last answer + interval"; the tick
//    runs inside a Web Lock, re-checks the time of the last answer (a number
//    in localStorage, never the answer itself), and only fetches when no
//    other tab already did. The answer reaches the other tabs over a
//    BroadcastChannel (local only: it never leaves the device), and a newly
//    opened tab asks its peers for the last answer before it fetches.
//
// Without Web Locks, BroadcastChannel or localStorage every tab polls on its
// own, as before (still asleep while hidden). Freshness does not change: no
// visible tab shows an answer older than the interval.

                                                                   

                              
                                      
                
                                                          
 

                               
                           
                                                                         
                                                                             
 

                          
                         
                
                                                       
                                  
                                                                                            
                                                       
                                                                                                      
 

                                       
                                                                       
              
                     
                                                              
                     
                                                                
                                     
                                                                                                         
                               
                                                                               
                     
                
 

// How long a new tab waits for a peer's last answer before it fetches.
export const PEER_ANSWER_WAIT_MS = 400;
const PREFIX = "wf-poll:";

                                                                                           

function browserEnv()          {
  let storage                     = null;
  try {
    storage = globalThis.localStorage ?? null;
  } catch {
    // Storage refused (privacy mode): per-tab polling.
  }
  const Channel = typeof globalThis.BroadcastChannel === "function"
    ? globalThis.BroadcastChannel                                              
    : null;
  return {
    document: globalThis.document,
    now: () => Date.now(),
    setTimeout: (handler, ms) => {
      const id = globalThis.setTimeout(handler, ms);
      // Never keeps a Node test process alive (the browser has no unref).
      (id                                     ).unref?.();
      return id;
    },
    clearTimeout: (id) => globalThis.clearTimeout(id          ),
    locks: globalThis.navigator?.locks ?? null,
    Channel,
    storage,
  };
}

// Sign-out wipe: the per-member timestamps go (the keys carry the member id;
// the values are only times, never answers).
export function clearAllPollStamps(storage                                                        = null)       {
  try {
    const store = storage ?? globalThis.localStorage ?? null;
    if (!store) return;
    const keys           = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (typeof key === "string" && key.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((key) => store.removeItem(key));
  } catch {
    // Blocked storage: nothing was stored to wipe.
  }
}

function openChannel(env         , name        )                     {
  if (!env.locks || !env.Channel || !env.storage) return null;
  try {
    return new env.Channel(name);
  } catch {
    return null;
  }
}

export function startSharedPoll   ({ key, intervalMs, load, apply, primed = null, paused = () => false, env = browserEnv() }                      )                   {
  const name = PREFIX + key;
  const channel = openChannel(env, name);
  let lastAt = -Infinity;
  let last                       = null;
  let timer          = null;
  let waitTimer          = null;
  let running = false;
  let stopped = false;

  const readStamp = ()       => {
    try {
      const stamp = Number(env.storage?.getItem(name));
      if (Number.isFinite(stamp) && stamp > lastAt) lastAt = stamp;
    } catch {
      // Unreadable: keep what this tab knows.
    }
  };
  const writeStamp = ()       => {
    try {
      env.storage?.setItem(name, String(lastAt));
    } catch {
      // Unwritable: a peer may fetch once more.
    }
  };
  const post = (message            )       => {
    try {
      channel?.postMessage(message);
    } catch {
      // A closed channel: nothing to share.
    }
  };
  const clearTick = ()       => {
    if (timer !== null) env.clearTimeout(timer);
    timer = null;
  };
  const clearWait = ()       => {
    if (waitTimer !== null) env.clearTimeout(waitTimer);
    waitTimer = null;
  };
  const accept = (at        , result               )       => {
    lastAt = Math.max(lastAt, at);
    last = result;
    apply(result);
  };
  const share = (at        , result               )       => {
    accept(at, result);
    writeStamp();
    post({ kind: "result", at, result });
  };
  const fetchNow = async ()                => {
    const at = env.now();
    let result               ;
    try {
      result = { ok: true, value: await load() };
    } catch {
      result = { ok: false };
    }
    if (!stopped) share(at, result);
  };
  // Declared before use by schedule() through the timer callback.
  let tick                                    = async () => {};
  const schedule = (delayMs = lastAt + intervalMs - env.now())       => {
    clearTick();
    if (stopped || env.document.hidden) return;
    timer = env.setTimeout(() => {
      timer = null;
      void tick(false);
    }, Math.max(0, delayMs));
  };
  tick = async (force) => {
    if (running || stopped || env.document.hidden) return;
    if (paused()) {
      schedule(intervalMs);
      return;
    }
    running = true;
    try {
      if (!channel || !env.locks) {
        await fetchNow();
      } else {
        await env.locks.request(name, async () => {
          readStamp();
          if (!force && env.now() - lastAt < intervalMs) return;
          await fetchNow();
        });
      }
    } catch {
      // A refused lock: the next interval tries again.
    } finally {
      running = false;
      schedule();
    }
  };

  const onMessage = (data         )       => {
    if (!data || typeof data !== "object") return;
    const message = data              ;
    if (message.kind === "want") {
      if (last) post({ kind: "result", at: lastAt, result: last });
      return;
    }
    if (message.kind !== "result" || typeof message.at !== "number" || !message.result) return;
    if (message.at < lastAt) return;
    clearWait();
    accept(message.at, message.result);
    schedule();
  };
  const onVisibility = ()       => {
    schedule();
  };
  env.document.addEventListener("visibilitychange", onVisibility);
  if (channel) channel.onmessage = (event) => onMessage(event?.data);

  // Boot: a peer that answered within the interval shares its answer; with
  // none (or no sharing at all) this tab fetches, unless it is hidden.
  readStamp();
  if (primed) {
    share(env.now(), { ok: true, value: primed.value });
    schedule();
  } else if (channel && env.now() - lastAt < intervalMs) {
    post({ kind: "want" });
    waitTimer = env.setTimeout(() => {
      waitTimer = null;
      if (!last) void tick(true);
      else schedule();
    }, PEER_ANSWER_WAIT_MS);
  } else {
    void tick(true);
  }

  return {
    stop() {
      stopped = true;
      clearTick();
      clearWait();
      env.document.removeEventListener?.("visibilitychange", onVisibility);
      if (channel) {
        channel.onmessage = null;
        channel.close();
      }
    },
  };
}
