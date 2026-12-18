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

// Wave 24 F1a (privacy): sign-out wipes every account-scoped local key family
// even when the logout POST fails (network error or 5xx), and the member
// still sees the error. Drives the real ACTIONS.logout through a fake DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { setGlobal } from "./helpers/globals.ts";

const fakeStorage = (entries: [string, string][]) => {
  const map = new Map<string, string>(entries);
  return {
    get length() { return map.size; },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    getItem: (key: string) => (map.has(key) ? map.get(key) : null),
    setItem: (key: string, value: unknown) => { map.set(key, String(value)); },
    removeItem: (key: string) => { map.delete(key); },
    keys: () => Array.from(map.keys()).sort(),
  };
};

// One key per account-scoped family (scoped + legacy unscoped), plus device
// preferences that must survive sign-out.
const ACCOUNT_KEYS = [
  "forum-draft:u7:reply:12",
  "forum-draft:post:new",
  "forum-seen-replies",
  "forum-seen-replies:u7",
  "forum-chat-pins",
  "forum-chat-pins:u7",
  "forum-gallery-recents:u7",
  "forum-newcomer-dismissed:u7",
];
const DEVICE_KEYS = ["forum-theme", "forum-text-size", "wempo-locale", "wempo-dm-effects", "forum-tab-unread"];

const assigned: string[] = [];
setGlobal("document", { ...makeFakeDocument(), querySelector: () => new FakeNode("div") });
setGlobal("window", {
  location: { assign: (url: string) => assigned.push(url), origin: "https://wempos-forum.com", hostname: "wempos-forum.com" },
});
const { ACTIONS } = await import("#client/routes/account-nav.js");

const arrange = (fetchImpl: () => Promise<Response>) => {
  const storage = fakeStorage([...ACCOUNT_KEYS, ...DEVICE_KEYS].map((key): [string, string] => [key, "x"]));
  setGlobal("localStorage", storage);
  setGlobal("fetch", fetchImpl);
  assigned.length = 0;
  return storage;
};

test("logout network error still wipes every account-scoped local key and surfaces the error", async () => {
  const storage = arrange(async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(ACTIONS.logout(), /Failed to fetch/);
  assert.deepEqual(storage.keys(), [...DEVICE_KEYS].sort());
  assert.equal(assigned.length, 0, "a failed sign-out must not pretend success");
});

test("logout 5xx still wipes every account-scoped local key and surfaces the error", async () => {
  const storage = arrange(async () => new Response(JSON.stringify({ error: "Server exploded" }), {
    status: 503, headers: { "Content-Type": "application/json" },
  }));
  await assert.rejects(ACTIONS.logout(), (error: unknown) => (error as { status?: number }).status === 503 && /Server exploded/.test(String((error as { message?: string }).message)));
  assert.deepEqual(storage.keys(), [...DEVICE_KEYS].sort());
  assert.equal(assigned.length, 0);
});

test("successful logout wipes the same families and lands back on the forum (Accounts v2)", async () => {
  const storage = arrange(async () => new Response(null, { status: 204 }));
  await ACTIONS.logout();
  assert.deepEqual(storage.keys(), [...DEVICE_KEYS].sort());
  assert.equal(assigned.length, 1);
  assert.equal(assigned[0], "/");
});
