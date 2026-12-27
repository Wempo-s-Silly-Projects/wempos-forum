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

// The page's end of the live connection: when it has to ask what it missed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createLive } from "../public/js/core/live.js";

function page(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  t.after(() => { delete globalThis.document; });
  globalThis.document = { hidden: false };
  const sockets = [];
  const live = createLive({
    enabled: () => true,
    open: () => {
      const socket = { readyState: 1, send() {}, close() {} };
      sockets.push(socket);
      return socket;
    },
  });
  const gaps = [];
  live.on("hello", ({ gap }) => gaps.push(gap));
  live.follow("member:1");
  const say = (message) => sockets.at(-1).onmessage({ data: JSON.stringify(message) });
  return { gaps, say, sockets, pass: (ms) => t.mock.timers.tick(ms) };
}

test("a first connection right away missed nothing", (t) => {
  const { gaps, say, pass } = page(t);
  pass(200);
  say({ t: "hello" });
  assert.deepEqual(gaps, [false]);
});

test("a first connection that took long may have missed something", (t) => {
  const { gaps, say, pass } = page(t);
  pass(20_000);
  say({ t: "hello" });
  assert.deepEqual(gaps, [true]);
});

test("a first try that failed counts from when the page wanted it", (t) => {
  const { gaps, say, sockets, pass } = page(t);
  sockets[0].onclose();
  pass(5_000);
  assert.equal(sockets.length, 2);
  say({ t: "hello" });
  assert.deepEqual(gaps, [true]);
});
