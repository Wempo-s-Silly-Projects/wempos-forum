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

// The live connection: the forum says "something changed", and whoever cares
// asks the normal way for the rest. While it's up the polls rest; while it's
// down, or on a forum without it, they carry on (docs/request-budget.md).
//   hello { gap }          connected; with a gap, something may have been missed
//   reply { id, parent, root, n }, unread { count }, roster { online }
//   build { build }
import { isQuiet } from "./ready.js";
import { liveConnectionOn } from "./site.js";

// The hub says something at least every 50 seconds.
const SILENCE_MS = 130_000;
const HIDDEN_MS = 5 * 60_000;
const SETTLE_MS = 3_000;
const FIRST_RETRY_MS = 5_000;
const LAST_RETRY_MS = 15 * 60_000;
// A connection that held this long was fine: the next try is a quick one.
const STEADY_MS = 60_000;

const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

function read(data) {
  try {
    const message = JSON.parse(data);
    return message && typeof message === "object" ? message : {};
  } catch {
    return {};
  }
}

/** Named timers: starting one again replaces it. */
function createTimers() {
  const running = new Map();
  const stop = (name) => {
    clearTimeout(running.get(name));
    running.delete(name);
  };
  return {
    stop,
    has: (name) => running.has(name),
    start(name, ms, run) {
      stop(name);
      running.set(name, setTimeout(() => {
        running.delete(name);
        run();
      }, ms));
    },
  };
}

function createListeners() {
  const all = new Map();
  return {
    on: (type, listener) => { all.set(type, [...(all.get(type) ?? []), listener]); },
    tell(type, message) {
      for (const listener of all.get(type) ?? []) {
        // One listener's trouble isn't the others'.
        try {
          listener(message);
        } catch (error) {
          console.error(`Live connection, ${type}:`, error);
        }
      }
    },
  };
}

export function createLive({ enabled, open }) {
  const timers = createTimers();
  const { on, tell } = createListeners();
  let viewer = null;
  let socket = null;
  let openedAt = 0;
  let wantedAt = 0;
  let greeted = false;
  let greetedBefore = false;
  let failures = 0;
  let watching = 0;
  let tried = false;
  let waiters = [];

  const settle = () => {
    tried = true;
    for (const done of waiters) done();
    waiters = [];
  };
  const sendWatch = () => {
    if (socket?.readyState === 1) socket.send(JSON.stringify({ watch: watching }));
  };

  // Lets go without hearing about it.
  function drop() {
    const old = socket;
    socket = null;
    greeted = false;
    timers.stop("silence");
    if (!old) return;
    old.onopen = old.onmessage = old.onclose = null;
    old.close(1000);
  }
  function retry() {
    const longest = Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures);
    failures += 1;
    // Spread out, so a release doesn't bring every tab back in one second.
    timers.start("retry", longest * (0.1 + 0.9 * Math.random()), connect);
  }
  function lost() {
    if (greeted && Date.now() - openedAt >= STEADY_MS) failures = 0;
    drop();
    settle();
    retry();
  }

  function greet(gap) {
    greeted = true;
    // A first hello that took long is a gap too: the page was read well before it.
    tell("hello", { gap: gap || greetedBefore || Date.now() - wantedAt > SETTLE_MS });
    greetedBefore = true;
    settle();
  }
  const heard = {
    hello: ({ gap }) => greet(gap === true),
    // A hub that couldn't say hello properly still has a heartbeat.
    hb: () => { if (!greeted) greet(true); },
    reply: ({ id, parent, root, n }) => {
      if ([id, parent, root].every(isCount)) tell("reply", { id, parent, root, n: isCount(n) ? n : 1 });
    },
  };
  function hear({ data }) {
    timers.start("silence", SILENCE_MS, lost);
    const message = read(data);
    if (Object.hasOwn(heard, message.t)) heard[message.t](message);
    // Hello brings the unread count and who's online along.
    const count = message.t === "hello" ? message.unread : message.count;
    if (["hello", "unread"].includes(message.t) && isCount(count)) tell("unread", { count });
    if (["hello", "roster"].includes(message.t) && Array.isArray(message.online)) tell("roster", { online: message.online });
    if (typeof message.build === "string" && message.build) tell("build", { build: message.build });
  }

  // A tab in the background doesn't start one; it does when it's back.
  function connect() {
    if (!enabled() || viewer === null || socket || document.hidden) return;
    timers.stop("retry");
    try {
      socket = open();
    } catch {
      settle();
      retry();
      return;
    }
    openedAt = Date.now();
    socket.onopen = () => { if (watching) sendWatch(); };
    socket.onmessage = hear;
    socket.onclose = lost;
    timers.start("silence", SILENCE_MS, lost);
  }

  return {
    on,
    connected: () => greeted,
    /** Settles once it's clear whether to poll. */
    settled: () => (!enabled() || greeted || tried ? Promise.resolve() : new Promise((done) => {
      waiters.push(done);
      setTimeout(done, SETTLE_MS);
    })),
    /** Whose connection it is. Signing in or out starts a new one. */
    follow(who) {
      if (who === viewer) return;
      viewer = who;
      greetedBefore = false;
      wantedAt = Date.now();
      drop();
      connect();
    },
    watch(postId) {
      if (postId === watching) return;
      watching = postId;
      sendWatch();
    },
    visibility() {
      timers.stop("hidden");
      if (document.hidden) timers.start("hidden", HIDDEN_MS, drop);
      else if (!timers.has("retry")) connect();
    },
    // A page kept for the back button can't hold a connection.
    leave: drop,
    back: connect,
  };
}

const live = createLive({
  enabled: () => liveConnectionOn() && typeof WebSocket === "function",
  open: () => new WebSocket(new URL("/api/live", location.href.replace(/^http/, "ws"))),
});

export const onLive = live.on;
export const liveConnected = live.connected;
export const liveSettled = live.settled;
/** Hear about replies to this post; 0 for none. */
export const watchPost = live.watch;

/** Every page says who's looking and what at. */
export function followLive(user, pageName) {
  if (pageName !== "post") live.watch(0);
  const viewer = user ? `member:${user.id}` : "guest";
  live.follow(isQuiet() ? null : viewer);
}

export function startLive() {
  document.addEventListener("visibilitychange", live.visibility);
  addEventListener("pagehide", live.leave);
  addEventListener("pageshow", ({ persisted }) => { if (persisted) live.back(); });
}
