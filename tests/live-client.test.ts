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

// The page's side of the live connection (src/client/live.ts): when it
// connects, how it comes back, and when the pollers may rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLive, earliestTimer, HIDDEN_CLOSE_MS, SETTLE_MS, SILENCE_MS, missingReplies } from "#client/live.js";
import type { LiveSocket } from "#client/live.js";

class Socket implements LiveSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data?: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: string[] = [];
  closed = false;
  send(text: string): void { this.sent.push(text); }
  close(): void { this.closed = true; }
  hear(message: unknown): void { this.onmessage?.({ data: JSON.stringify(message) }); }
  greet(extra: object = {}): void { this.onopen?.(); this.hear({ t: "hello", gap: false, ...extra }); }
}

function tab({ enabled = true, random = 1 } = {}) {
  let clock = 1_000_000;
  let timers: { at: number; id: number; run: () => void }[] = [];
  let serial = 0;
  const page = { hidden: false };
  const sockets: Socket[] = [];
  const env: Parameters<typeof createLive>[0] = {
    enabled, open: () => { const socket = new Socket(); sockets.push(socket); return socket; },
    hidden: () => page.hidden, now: () => clock, random: () => random,
    setTimeout: (run, ms) => { serial += 1; timers.push({ at: clock + ms, id: serial, run }); return serial; },
    clearTimeout: (id) => { timers = timers.filter((timer) => timer.id !== id); },
  };
  const live = createLive(env);
  const advance = (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((timer) => timer !== next);
      clock = next.at;
      next.run();
    }
    clock = end;
  };
  const show = (visible: boolean) => { page.hidden = !visible; live.visibilityChanged(); };
  return { live, sockets, advance, show, env, last: () => sockets.at(-1) as Socket };
}

test("a reply that comes in while a spread-out catch-up waits is shown at its own, earlier time", () => {
  const { env, advance } = tab();
  let runs = 0;
  const within = earliestTimer(() => { runs += 1; }, env);
  within(5_000); // the hello said something may have been missed
  advance(1_000);
  within(20); // a reply
  within(3_000); // later news doesn't push it back
  advance(20);
  assert.equal(runs, 1);
  advance(10_000);
  assert.equal(runs, 1, "one read covers both");
  within(50);
  advance(50);
  assert.equal(runs, 2);
});

test("connected only once the hub has said hello, and what it brought is passed on", () => {
  const { live, last } = tab();
  const heard: unknown[] = [];
  live.on("hello", (m) => heard.push(["hello", m.gap]));
  live.on("roster", (m) => heard.push(["roster", m.online.length]));
  live.on("unread", (m) => heard.push(["unread", m.count]));
  live.on("build", (m) => heard.push(["build", m.build]));
  live.follow("member:1", false);
  last().onopen?.();
  assert.equal(live.connected(), false);
  last().hear({ t: "hello", gap: true, online: [{ id: 1 }], unread: 4, build: "6.0@abc" });
  assert.equal(live.connected(), true);
  assert.deepEqual(heard, [["hello", true], ["unread", 4], ["roster", 1], ["build", "6.0@abc"]]);
});

test("junk, half messages and a throwing listener don't break it", () => {
  const { live, last } = tab();
  const heard: number[] = [];
  live.on("reply", () => { throw new Error("bad listener"); });
  live.on("reply", (m) => heard.push(m.id));
  live.follow("guest", true);
  last().greet();
  last().onmessage?.({ data: "not json" });
  last().onmessage?.({ data: new ArrayBuffer(2) });
  last().hear(null);
  last().hear({ t: "reply", id: "7", parent: 1, root: 1 });
  last().hear({ t: "unread", count: -1 });
  last().hear({ t: "reply", id: 7, parent: 1, root: 1, n: 2 });
  assert.deepEqual(heard, [7]);
});

test("what it watches is sent on open, on change, and again after a reconnect", () => {
  const { live, sockets, last, advance } = tab();
  live.follow("guest", true);
  live.watch(5);
  last().greet();
  live.watch(5);
  live.follow("guest", false);
  assert.deepEqual(last().sent, ['{"watch":5}', '{"watch":0}']);
  live.watch(9);
  last().onclose?.();
  advance(5_000);
  assert.equal(sockets.length, 2);
  last().greet();
  assert.deepEqual(last().sent, ['{"watch":9}']);
});

test("a dropped connection lets the pollers run, comes back, and says something may be missed", () => {
  const { live, last, advance } = tab();
  const gaps: boolean[] = [];
  live.on("hello", (m) => gaps.push(m.gap));
  live.follow("guest", false);
  last().greet();
  last().onclose?.();
  assert.equal(live.connected(), false);
  advance(5_000);
  last().greet();
  assert.deepEqual(gaps, [false, true]);
});

test("refusals back off to one try per 15 minutes", () => {
  const { live, sockets, last, advance } = tab();
  live.follow("guest", false);
  for (let i = 0; i < 20; i += 1) { last().onclose?.(); advance(15 * 60_000); }
  const before = sockets.length;
  last().onclose?.();
  advance(15 * 60_000 - 1);
  assert.equal(sockets.length, before);
  advance(1);
  assert.equal(sockets.length, before + 1);
});

test("a silent connection counts as dead; heartbeats keep it", () => {
  const { live, last, advance } = tab();
  live.follow("guest", false);
  last().greet();
  for (let i = 0; i < 5; i += 1) { advance(50_000); last().hear({ t: "hb" }); }
  assert.equal(live.connected(), true);
  advance(SILENCE_MS);
  assert.equal(live.connected(), false);
});

test("a tab that opens hidden waits; one hidden for 5 minutes lets go and returns when shown", () => {
  const { live, sockets, show, last, advance } = tab();
  show(false);
  live.follow("guest", false);
  assert.equal(sockets.length, 0);
  show(true);
  last().greet();
  show(false);
  for (let passed = 0; passed < HIDDEN_CLOSE_MS - 60_000; passed += 60_000) {
    advance(60_000);
    last().hear({ t: "hb" });
  }
  advance(59_999);
  assert.equal(live.connected(), true);
  advance(1);
  assert.equal(last().closed, true);
  advance(60 * 60_000);
  assert.equal(sockets.length, 1);
  show(true);
  assert.equal(sockets.length, 2);
});

test("signing in or out starts a new connection; the same person keeps theirs", () => {
  const { live, sockets } = tab();
  live.follow("guest", false);
  live.follow("guest", false);
  assert.equal(sockets.length, 1);
  live.follow("member:1", false);
  assert.equal(sockets.length, 2);
  assert.equal(sockets[0]?.closed, true);
});

test("the pollers wait for hello, a refusal or 3 seconds, and not at all without a hub", async () => {
  await tab({ enabled: false }).live.settled();
  for (const finish of ["hello", "refusal", "time"]) {
    const { live, last, advance } = tab();
    live.follow("guest", false);
    let done = false;
    const wait = live.settled().then(() => { done = true; });
    await Promise.resolve();
    assert.equal(done, false);
    if (finish === "hello") last().greet();
    else if (finish === "refusal") last().onclose?.();
    else advance(SETTLE_MS);
    await wait;
    assert.equal(done, true);
  }
});

test("only replies that aren't on screen are added, and older ones stay behind their button", () => {
  const fresh = [{ id: 3 }, { id: 5 }, { id: 8 }, { id: 9 }];
  assert.deepEqual(missingReplies(fresh, [5, 8], true).map((r) => r.id), [9]);
  assert.deepEqual(missingReplies(fresh, [5, 8], false).map((r) => r.id), [3, 9]);
  assert.deepEqual(missingReplies(fresh, [], true).map((r) => r.id), [3, 5, 8, 9]);
});
