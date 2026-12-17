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

// Site health 2026-12-17: app.js, who-online and the chat widget each ask for
// /api/session at boot. api() now shares one in-flight read of the boot paths
// between callers (each gets its own copy), never across a write, and keeps
// nothing once the read settles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, setRetrySleep } from "#client/api.js";
import { setGlobal } from "./helpers/globals.ts";

setRetrySleep(async () => {});

type Gate = { release: () => void; calls: { path: unknown; method: string | undefined }[] };
// A fetch whose answers wait until release(), so callers overlap for real.
function gatedFetch(answer: (path: string, n: number) => Response): Gate {
  const calls: Gate["calls"] = [];
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  setGlobal("fetch", async (path: unknown, init?: RequestInit) => {
    calls.push({ path, method: init?.method });
    const n = calls.length;
    await opened;
    return answer(String(path), n);
  });
  return { release: () => open(), calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("overlapping session reads share one request, and each caller gets its own copy", async () => {
  const gate = gatedFetch(() => json({ user: null, csrfToken: "t1" }));
  const first = api("/api/session");
  const second = api("/api/session");
  gate.release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(gate.calls.length, 1);
  assert.deepEqual(a, { user: null, csrfToken: "t1" });
  assert.deepEqual(b, a);
  assert.notEqual(a, b, "separate objects, so one caller's edits never reach the other");
});

test("a read that started before a write is never handed to a caller after it", async () => {
  // The first session read answers signed out, the second signed in.
  let sessionReads = 0;
  const gate = gatedFetch((path) => {
    if (path !== "/api/session") return json({ ok: true });
    sessionReads += 1;
    return json({ user: sessionReads === 1 ? null : { id: 1 } });
  });
  const before = api("/api/session");
  const write = api("/api/login", { method: "POST", body: { username: "u" } });
  const after = api("/api/session");
  gate.release();
  const [old, , fresh] = await Promise.all([before, write, after]);
  assert.deepEqual(gate.calls.map((call) => String(call.path)).sort(), ["/api/login", "/api/session", "/api/session"]);
  assert.deepEqual(old, { user: null });
  assert.deepEqual(fresh, { user: { id: 1 } });
});

test("a failed shared read is not kept: the next caller asks again", async () => {
  let failing = true;
  setGlobal("fetch", async () => {
    if (failing) throw new TypeError("offline");
    return json({ version: "6.0.0" });
  });
  await assert.rejects(api("/api/version", { retry: false }));
  failing = false;
  assert.deepEqual(await api("/api/version"), { version: "6.0.0" });
});

test("only the boot paths are shared: other reads still go out one each", async () => {
  const gate = gatedFetch(() => json({ posts: [] }));
  const first = api("/api/posts");
  const second = api("/api/posts");
  gate.release();
  await Promise.all([first, second]);
  assert.equal(gate.calls.length, 2);
});
