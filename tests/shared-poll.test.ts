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

// The shared poller behind who's online, the chat badge and the stale-build
// check (docs/request-budget.md): hidden tabs make no requests, several tabs
// of one browser make one request per interval between them, and every
// visible tab still gets an answer no older than the interval.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clearAllPollStamps, startSharedPoll, PEER_ANSWER_WAIT_MS, type PollChannel, type PollEnv, type PollResult } from "#client/shared-poll.js";

const MINUTE = 60_000;

// One browser: a fake clock with timers, one Web Locks queue, one
// BroadcastChannel hub and one localStorage, shared by every tab.
class Browser {
  now = 1_000_000;
  private timers: { at: number; seq: number; fn: () => void }[] = [];
  private seq = 0;
  private lockTail = new Map<string, Promise<unknown>>();
  private channels = new Set<FakeChannel>();
  readonly store = new Map<string, string>();
  requests = 0;

  addTimer(fn: () => void, ms: number): number {
    const seq = ++this.seq;
    this.timers.push({ at: this.now + ms, seq, fn });
    return seq;
  }
  dropTimer(id: unknown): void {
    this.timers = this.timers.filter((t) => t.seq !== id);
  }
  async flush(): Promise<void> {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  }
  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    await this.flush();
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
      const next = this.timers[0];
      if (!next || next.at > end) break;
      this.timers.shift();
      this.now = Math.max(this.now, next.at);
      next.fn();
      await this.flush();
    }
    this.now = end;
  }
  lock(name: string, callback: () => Promise<void>): Promise<unknown> {
    const run = (this.lockTail.get(name) ?? Promise.resolve()).then(callback, callback);
    this.lockTail.set(name, run.catch(() => undefined));
    return run;
  }
  broadcast(from: FakeChannel, data: unknown): void {
    for (const channel of this.channels) {
      if (channel !== from && channel.name === from.name) setImmediate(() => channel.onmessage?.({ data: structuredClone(data) }));
    }
  }
  channelClass(): new (name: string) => PollChannel {
    const join = (name: string): FakeChannel => new FakeChannel(name, this);
    return function Channel(name: string) { return join(name); } as unknown as new (name: string) => PollChannel;
  }
  join(channel: FakeChannel): void { this.channels.add(channel); }
  leave(channel: FakeChannel): void { this.channels.delete(channel); }
}

class FakeChannel implements PollChannel {
  onmessage: ((event: { data?: unknown }) => void) | null = null;
  readonly name: string;
  private browser: Browser;
  constructor(name: string, browser: Browser) {
    this.name = name;
    this.browser = browser;
    browser.join(this);
  }
  postMessage(message: unknown): void { this.browser.broadcast(this, message); }
  close(): void { this.browser.leave(this); }
}

interface Tab {
  hidden: boolean;
  seen: PollResult<number>[];
  loads: number;
  show(visible: boolean): void;
  stop(): void;
}

function openTab(browser: Browser, { sharing = true, primed = null as { value: number } | null, paused = (): boolean => false, hidden = false } = {}): Tab {
  const listeners = new Set<() => void>();
  const tab = {
    hidden,
    seen: [] as PollResult<number>[],
    loads: 0,
    show(visible: boolean) {
      tab.hidden = !visible;
      for (const listener of listeners) listener();
    },
    stop() {},
  };
  const env: PollEnv = {
    document: {
      get hidden() { return tab.hidden; },
      addEventListener: (_type, listener) => { listeners.add(listener); },
      removeEventListener: (_type, listener) => { listeners.delete(listener); },
    },
    now: () => browser.now,
    setTimeout: (fn, ms) => browser.addTimer(fn, ms),
    clearTimeout: (id) => browser.dropTimer(id),
    locks: sharing ? { request: (name, callback) => browser.lock(name, callback) } : null,
    Channel: sharing ? browser.channelClass() : null,
    storage: sharing ? { getItem: (k) => browser.store.get(k) ?? null, setItem: (k, v) => { browser.store.set(k, v); } } : null,
  };
  const handle = startSharedPoll<number>({
    key: "presence:guest",
    intervalMs: MINUTE,
    load: async () => {
      tab.loads += 1;
      browser.requests += 1;
      return browser.requests;
    },
    apply: (result) => { tab.seen.push(result); },
    primed,
    paused,
    env,
  });
  tab.stop = handle.stop;
  return tab;
}

test("one visible tab: one request at boot and one a minute (same freshness as before)", async () => {
  const browser = new Browser();
  const tab = openTab(browser);
  await browser.advance(60 * MINUTE - 1);
  assert.equal(browser.requests, 60);
  assert.equal(tab.seen.length, 60);
});

test("a hidden tab makes zero requests, then catches up at once when shown", async () => {
  const browser = new Browser();
  const tab = openTab(browser, { hidden: true });
  await browser.advance(60 * MINUTE);
  assert.equal(browser.requests, 0, "hidden at boot: nothing");
  tab.show(true);
  await browser.advance(0);
  assert.equal(browser.requests, 1, "caught up immediately on show");
  await browser.advance(10 * MINUTE - 1);
  assert.equal(browser.requests, 10);
  tab.show(false);
  await browser.advance(60 * MINUTE);
  assert.equal(browser.requests, 10, "hidden again: nothing for an hour");
  tab.show(true);
  await browser.advance(0);
  assert.equal(browser.requests, 11);
});

test("showing a tab before its answer is due waits for it (no extra request)", async () => {
  const browser = new Browser();
  const tab = openTab(browser);
  await browser.advance(20_000);
  tab.show(false);
  await browser.advance(10_000);
  tab.show(true);
  await browser.advance(0);
  assert.equal(browser.requests, 1);
  await browser.advance(30_000);
  assert.equal(browser.requests, 2, "due at boot + 60s");
});

test("three visible tabs share one request a minute and all see every answer", async () => {
  const browser = new Browser();
  const tabs = [openTab(browser)];
  await browser.advance(5_000);
  tabs.push(openTab(browser));
  await browser.advance(PEER_ANSWER_WAIT_MS);
  assert.equal(browser.requests, 1, "a tab opened next to a fresh answer borrows it");
  assert.deepEqual(tabs[1]?.seen, [{ ok: true, value: 1 }]);
  await browser.advance(7_000 - PEER_ANSWER_WAIT_MS);
  tabs.push(openTab(browser));
  await browser.advance(60 * MINUTE - 12_000 - 1);
  assert.equal(browser.requests, 60, "60 requests an hour for three tabs, not 180");
  for (const tab of tabs) {
    assert.ok(tab.seen.length >= 59, "every tab painted (nearly) every answer");
    assert.deepEqual(tab.seen.at(-1), { ok: true, value: 60 }, "same latest answer everywhere");
  }
});

test("only hidden tabs stay silent while a visible one polls for all", async () => {
  const browser = new Browser();
  const visible = openTab(browser);
  const hidden = openTab(browser, { hidden: true });
  await browser.advance(30 * MINUTE - 1);
  assert.equal(browser.requests, 30);
  assert.equal(hidden.loads, 0);
  assert.ok(hidden.seen.length >= 29, "the hidden tab still paints what its peer fetched");
  assert.equal(visible.loads, 30);
});

test("when the polling tab closes, another visible tab takes over within the interval", async () => {
  const browser = new Browser();
  const first = openTab(browser);
  await browser.advance(1_000);
  const second = openTab(browser);
  await browser.advance(5 * MINUTE);
  const before = browser.requests;
  first.stop();
  await browser.advance(MINUTE);
  assert.equal(browser.requests, before + 1);
  assert.ok(second.loads >= 1);
});

test("a new tab whose peers are gone fetches after a short wait", async () => {
  const browser = new Browser();
  const first = openTab(browser);
  await browser.advance(1_000);
  first.stop();
  const second = openTab(browser);
  await browser.advance(PEER_ANSWER_WAIT_MS);
  assert.equal(second.loads, 1);
  assert.equal(second.seen.length, 1);
});

test("without Web Locks / BroadcastChannel every tab polls on its own, still asleep while hidden", async () => {
  const browser = new Browser();
  const a = openTab(browser, { sharing: false });
  const b = openTab(browser, { sharing: false });
  const c = openTab(browser, { sharing: false, hidden: true });
  await browser.advance(10 * MINUTE - 1);
  assert.equal(a.loads, 10);
  assert.equal(b.loads, 10);
  assert.equal(c.loads, 0);
});

test("primed: the caller's own boot answer is shared and the first poll waits a full interval", async () => {
  const browser = new Browser();
  const tab = openTab(browser, { primed: { value: 99 } });
  assert.deepEqual(tab.seen, [{ ok: true, value: 99 }]);
  await browser.advance(MINUTE - 1);
  assert.equal(browser.requests, 0);
  await browser.advance(1);
  assert.equal(browser.requests, 1);
});

test("paused: no requests while paused, polling resumes after", async () => {
  const browser = new Browser();
  let paused = false;
  openTab(browser, { primed: { value: 1 }, paused: () => paused });
  paused = true;
  await browser.advance(10 * MINUTE);
  assert.equal(browser.requests, 0);
  paused = false;
  await browser.advance(MINUTE);
  assert.equal(browser.requests, 1);
});

test("a failed request is shared as a failure and retried next interval, not sooner", async () => {
  const browser = new Browser();
  const seen: PollResult<number>[] = [];
  let calls = 0;
  const env: PollEnv = {
    document: { hidden: false, addEventListener() {} },
    now: () => browser.now,
    setTimeout: (fn, ms) => browser.addTimer(fn, ms),
    clearTimeout: (id) => browser.dropTimer(id),
  };
  startSharedPoll<number>({ key: "x", intervalMs: MINUTE, load: async () => { calls += 1; throw new Error("503"); }, apply: (r) => { seen.push(r); }, env });
  await browser.advance(MINUTE - 1);
  assert.equal(calls, 1);
  assert.deepEqual(seen, [{ ok: false }]);
});

test("sign-out wipe: clearAllPollStamps removes only the poller's timestamps", () => {
  const store = new Map([["wf-poll:presence:member:7", "1"], ["wf-poll:version", "2"], ["theme", "dark"]]);
  const storage = {
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => { store.delete(key); },
  };
  clearAllPollStamps(storage);
  assert.deepEqual([...store.keys()], ["theme"]);
});
