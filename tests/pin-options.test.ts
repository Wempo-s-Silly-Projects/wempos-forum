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

// Pin options (Discourse-parity A4): pin until a date, board-only pins and
// "unpin after reading" (automatically_unpin_topics). Off by default; while
// off, pins behave exactly as before. Pins GHSA-9c7p-fqc5-c24f (pinning
// what you can't read: members never pin, and "unpin for me" 404s on posts
// they can't see) and GHSA-8v26-9f7h-jc8x (only the staff route takes pin
// options).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { POST_SELECT } from "../api/core/shapers.ts";
import { effectivePinnedSql, withEffectivePin } from "../api/core/pin-options.ts";
import { cleanPinUntil } from "../api/pin-options.ts";
import { pinUntilSeconds } from "#client/pin-options.js";

type Person = Awaited<ReturnType<typeof person>>;
let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "pn" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const setSetting = async (env: TestEnv, owner: Person, key: string, value: unknown) => {
  const saved = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
  assert.equal(saved.status, 200);
};
async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const member = await person(env);
  if (on) await setSetting(env, owner, "pin-options", true);
  const older = seedPost(env.__sqlite, { authorId: member.id, body: "older pinned candidate" });
  const newer = seedPost(env.__sqlite, { authorId: member.id, body: "newer plain post" });
  return { env, owner, staff, member, older, newer };
}
const pinOptions = (env: TestEnv, who: Person | null | undefined, id: number, body: unknown) =>
  call(env, "/api/admin/threads/" + id + "/pin-options", { method: "PUT", session: who?.session ?? null, body });
const pinClear = (env: TestEnv, who: Person | null | undefined, id: number) => call(env, "/api/threads/" + id + "/pin-clear", { method: "POST", session: who?.session ?? null });
const feed = async (env: TestEnv, who: Person | null | undefined, query = "") =>
  (((await (await call(env, "/api/posts" + query, { session: who?.session ?? null })).json()) as { posts?: { id: number; pinnedAt?: unknown }[] }).posts || []);
const firstPinned = async (env: TestEnv, who?: Person | null, query?: string) => {
  const posts = await feed(env, who, query);
  return { first: posts[0]?.id, pinnedAt: posts[0]?.pinnedAt ?? null };
};
const now = () => Math.floor(Date.now() / 1000);

test("withEffectivePin swaps exactly the one pinned_at column", () => {
  const swapped = withEffectivePin(POST_SELECT, effectivePinnedSql({ id: 7 }, true));
  assert.ok(swapped.includes(" AS pinned_at, "));
  assert.ok(!swapped.includes("p.pinned_at, p.") || swapped.indexOf("p.pinned_at, ") > swapped.indexOf("CASE"));
  assert.throws(() => withEffectivePin("SELECT p.id FROM posts p ", "x"));
  // the viewer id only ever goes in as a checked integer
  assert.ok(!effectivePinnedSql({ id: "1 OR 1=1" }, true).includes("1 OR 1=1"));
});

test("cleanPinUntil and pinUntilSeconds keep end dates sane", () => {
  const t0 = 1_800_000_000;
  assert.equal(cleanPinUntil(null, t0), null);
  assert.equal(cleanPinUntil("", t0), null);
  assert.equal(cleanPinUntil(t0 + 60, t0), t0 + 60);
  for (const bad of [t0, t0 - 1, "soon", 1.5, t0 + 6 * 365 * 86400]) {
    assert.throws(() => cleanPinUntil(bad, t0), (error: unknown) => (error as { status?: number }).status === 400);
  }
  assert.equal(pinUntilSeconds(""), null);
  assert.equal(pinUntilSeconds("2027-02-30"), undefined);
  assert.equal(pinUntilSeconds("31/01/2027"), undefined);
  assert.equal(pinUntilSeconds("2027-01-31"), Math.floor(new Date(2027, 1, 1).getTime() / 1000));
});

test("module off by default: routes 404 and pins work like before", async () => {
  const { env, staff, member, older } = await setup({ on: false });
  assert.equal((await pinOptions(env, staff, older, { global: false })).status, 404);
  assert.equal((await call(env, "/api/admin/threads/" + older + "/pin", { method: "POST", session: staff.session })).status, 200);
  assert.equal((await pinClear(env, member, older)).status, 404);
  assert.equal((await firstPinned(env, member)).first, older);
});

test("only staff set pin options (GHSA-9c7p, GHSA-8v26); replies can't be pinned", async () => {
  const { env, staff, member, older } = await setup();
  assert.equal((await pinOptions(env, member, older, {})).status, 403);
  assert.ok([401, 403].includes((await pinOptions(env, null, older, {})).status));
  const reply = seedPost(env.__sqlite, { authorId: member.id, body: "a reply", parentId: older });
  assert.equal((await pinOptions(env, staff, reply, {})).status, 400);
  assert.equal((await pinOptions(env, staff, older, { until: now() - 10 })).status, 400);
  assert.equal((await pinOptions(env, staff, 999999, {})).status, 404);
  const ok = await pinOptions(env, staff, older, {});
  assert.equal(ok.status, 200);
  assert.equal((await firstPinned(env, member)).first, older);
});

test("board-only pins sit on top of their board but not the home feed", async () => {
  const { env, staff, member, older } = await setup();
  assert.equal((await pinOptions(env, staff, older, { global: false })).status, 200);
  const home = await firstPinned(env, member);
  assert.notEqual(home.first, older);
  const posts = await feed(env, member);
  assert.equal(posts.find((p) => p.id === older)?.pinnedAt, null, "no pin chip on home");
  const board = await firstPinned(env, member, "?board=general");
  assert.equal(board.first, older);
  assert.ok(board.pinnedAt);
});

test("a lapsed end date unpins for everyone, and staff can pin it again", async () => {
  const { env, staff, member, older } = await setup();
  assert.equal((await pinOptions(env, staff, older, { until: now() + 3600 })).status, 200);
  assert.equal((await firstPinned(env, member)).first, older);
  env.__sqlite.prepare("UPDATE site_settings SET value = ? WHERE key = ?").run(String(now() - 1), "pin_until." + older);
  assert.notEqual((await firstPinned(env, member)).first, older);
  assert.equal((await pinOptions(env, staff, older, {})).status, 200, "re-pin of a lapsed pin works");
  assert.equal((await firstPinned(env, member)).first, older);
  assert.equal(env.__sqlite.prepare("SELECT 1 FROM site_settings WHERE key = ?").get("pin_until." + older), undefined);
});

test("unpin for me hides the pin only for that member; a re-pin brings it back", async () => {
  const { env, staff, member, older } = await setup();
  const other = await person(env);
  await pinOptions(env, staff, older, {});
  assert.equal((await pinClear(env, member, older)).status, 200);
  assert.notEqual((await firstPinned(env, member)).first, older);
  assert.equal((await firstPinned(env, other)).first, older);
  assert.equal((await firstPinned(env, null)).first, older, "guests still see it");
  env.__sqlite.prepare("UPDATE posts SET pinned_at = pinned_at - 100 WHERE id = ?").run(older);
  await pinOptions(env, staff, older, {});
  assert.equal((await firstPinned(env, member)).first, older);
  assert.ok([401, 403].includes((await pinClear(env, null, older)).status));
});

test("unpin for me refuses posts you can't see (GHSA-9c7p) and unpinned posts", async () => {
  const { env, staff, member, owner, newer } = await setup();
  const secret = seedPost(env.__sqlite, { authorId: owner.id, body: "staff only", visibility: "hidden" });
  env.__sqlite.prepare("UPDATE posts SET pinned_at = ? WHERE id = ?").run(now(), secret);
  assert.equal((await pinClear(env, member, secret)).status, 404);
  assert.equal((await pinClear(env, member, newer)).status, 409);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'pin\\_cleared.%' ESCAPE '\\'").get()?.n, 0);
  void staff;
});

test("automatically_unpin_topics: opening a pinned post unpins it for that reader", async () => {
  const { env, owner, staff, member, older } = await setup();
  await pinOptions(env, staff, older, {});
  assert.equal((await call(env, "/api/posts/" + older, { session: member.session })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.notEqual((await firstPinned(env, member)).first, older);
  const other = await person(env);
  await setSetting(env, owner, "automatically_unpin_topics", false);
  await call(env, "/api/posts/" + older, { session: other.session });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal((await firstPinned(env, other)).first, older, "setting off keeps it pinned");
});

test("pagination stays whole with a board-only pin on the home feed", async () => {
  const { env, staff, member } = await setup();
  const ids: number[] = [];
  for (let i = 0; i < 30; i += 1) ids.push(seedPost(env.__sqlite, { authorId: member.id, body: "bulk " + i }));
  await pinOptions(env, staff, ids[3] ?? 0, { global: false });
  await pinOptions(env, staff, ids[5] ?? 0, {});
  const seen: number[] = [];
  let query = "";
  for (let page = 0; page < 10; page += 1) {
    const body = (await (await call(env, "/api/posts" + query, { session: member.session })).json()) as { posts: { id: number }[]; nextBefore?: string };
    seen.push(...body.posts.map((p) => p.id));
    if (!body.nextBefore) break;
    query = "?before=" + encodeURIComponent(body.nextBefore);
  }
  assert.equal(seen[0], ids[5]);
  assert.equal(new Set(seen).size, seen.length, "no repeats");
  for (const id of ids) assert.ok(seen.includes(id), "no skips: " + id);
});

test("staff unpin drops every pin row", async () => {
  const { env, staff, member, older } = await setup();
  await pinOptions(env, staff, older, { until: now() + 3600, global: false });
  await pinClear(env, member, older);
  const unpinned = await call(env, "/api/admin/threads/" + older + "/unpin", { method: "POST", session: staff.session });
  assert.equal(unpinned.status, 200);
  const left = env.__sqlite.prepare("SELECT key FROM site_settings WHERE key LIKE 'pin%'").all();
  assert.deepEqual(left, []);
});
