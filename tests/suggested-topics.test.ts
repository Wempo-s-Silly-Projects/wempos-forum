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

// Suggested posts (Discourse-parity A14, module "suggested-topics"). Off by
// default. Pins GHSA-824f-66wh-xx3g / GHSA-32v2-x274-vfhr (lists and ids
// that leaked restricted titles): the list only holds what the feed would
// show this viewer, and asking from a post you can't read is a 404.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { createSuggestedList } from "#client/suggested-topics.js";

let counter = 0;
type Who = { session: ForgedSession } | null | undefined;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "sg" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const setSetting = async (env: TestEnv, owner: { session: ForgedSession }, key: string, value: unknown) => {
  const saved = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
  assert.equal(saved.status, 200, key);
};
async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const reader = await person(env);
  const writer = await person(env);
  if (on) await setSetting(env, owner, "suggested-topics", true);
  const source = seedPost(env.__sqlite, { authorId: writer.id, body: "the post being read", board: "general" });
  return { env, owner, reader, writer, source };
}
const suggested = (env: TestEnv, who: Who, id: number) => call(env, "/api/posts/" + id + "/suggested", { session: who?.session ?? null });
const ids = async (env: TestEnv, who: Who, id: number) => {
  const response = await suggested(env, who, id);
  assert.equal(response.status, 200);
  return ((await response.json()) as { posts: { id: number }[] }).posts.map((post) => post.id);
};
const touch = (env: TestEnv, id: number, secondsAgo: number) =>
  env.__sqlite.prepare("UPDATE posts SET last_activity_at = ? WHERE id = ?").run(Math.floor(Date.now() / 1000) - secondsAgo, id);

test("404 while the module is off", async () => {
  const { env, reader, source } = await setup({ on: false });
  assert.equal((await suggested(env, reader, source)).status, 404);
});

test("same board first, then newest activity; never the post itself or replies", async () => {
  const { env, reader, writer, source } = await setup();
  const otherBoard = seedPost(env.__sqlite, { authorId: writer.id, body: "fresh, other board", board: "off-topic" });
  const sameBoardOld = seedPost(env.__sqlite, { authorId: writer.id, body: "older, same board", board: "general" });
  const sameBoardNew = seedPost(env.__sqlite, { authorId: writer.id, body: "newer, same board", board: "general" });
  seedPost(env.__sqlite, { authorId: writer.id, body: "a reply", parentId: sameBoardNew });
  touch(env, sameBoardOld, 3000);
  touch(env, sameBoardNew, 2000);
  touch(env, otherBoard, 10);
  assert.deepEqual(await ids(env, reader, source), [sameBoardNew, sameBoardOld, otherBoard]);
  // guests see the same list while login_required is off
  assert.deepEqual(await ids(env, null, source), [sameBoardNew, sameBoardOld, otherBoard]);
});

test("the payload is slim: excerpt with spoilers masked, no body", async () => {
  const { env, reader, writer, source } = await setup();
  seedPost(env.__sqlite, { authorId: writer.id, body: "the ending is ||a secret|| ok" });
  const [entry] = ((await (await suggested(env, reader, source)).json()) as { posts: { excerpt: string }[] }).posts;
  assert.deepEqual(Object.keys(entry ?? {}).sort(), ["author", "board", "excerpt", "id", "lastActivityAt"]);
  assert.ok(entry);
  assert.ok(!entry.excerpt.includes("a secret"), entry.excerpt);
});

test("hidden posts, banned authors, unlisted posts and blocks stay out", async () => {
  const { env, owner, reader, writer, source } = await setup();
  await setSetting(env, owner, "unlist", true);
  const visible = seedPost(env.__sqlite, { authorId: writer.id, body: "fine" });
  seedPost(env.__sqlite, { authorId: writer.id, body: "hidden", visibility: "hidden" });
  const banned = await person(env);
  seedPost(env.__sqlite, { authorId: banned.id, body: "by a banned member" });
  seedBan(env.__sqlite, banned.id);
  const unlisted = seedPost(env.__sqlite, { authorId: writer.id, body: "unlisted" });
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 0)").run("unlisted." + unlisted);
  const blocked = await person(env);
  seedPost(env.__sqlite, { authorId: blocked.id, body: "by someone the reader blocked" });
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)").run(reader.id, blocked.id);
  assert.deepEqual(await ids(env, reader, source), [visible]);
});

test("asking from a post you can't read is a 404, not a list", async () => {
  const { env, reader, writer } = await setup();
  seedPost(env.__sqlite, { authorId: writer.id, body: "a readable one" });
  const hidden = seedPost(env.__sqlite, { authorId: writer.id, body: "hidden source", visibility: "hidden" });
  assert.equal((await suggested(env, reader, hidden)).status, 404);
  assert.equal((await suggested(env, reader, 999999)).status, 404);
});

test("suggested_topics and suggested_topics_max_days_old shape the list", async () => {
  const { env, owner, reader, writer, source } = await setup();
  const fresh = [1, 2, 3].map((n) => seedPost(env.__sqlite, { authorId: writer.id, body: "fresh " + n }));
  const stale = seedPost(env.__sqlite, { authorId: writer.id, body: "stale" });
  touch(env, stale, 200 * 86400);
  assert.ok(!(await ids(env, reader, source)).includes(stale));
  await setSetting(env, owner, "suggested_topics_max_days_old", 0);
  assert.ok((await ids(env, reader, source)).includes(stale));
  await setSetting(env, owner, "suggested_topics", 2);
  assert.equal((await ids(env, reader, source)).length, 2);
  await setSetting(env, owner, "suggested_topics", 0);
  assert.deepEqual(await ids(env, reader, source), []);
  assert.equal(fresh.length, 3);
});

test("the client list is text links only and empty lists draw nothing", () => {
  const doc = makeFakeDocument();
  assert.equal(createSuggestedList(doc, []), null);
  assert.equal(createSuggestedList(doc, undefined), null);
  const section = createSuggestedList(doc, [
    { id: 4, excerpt: "<img src=x onerror=alert(1)>", author: "sam" },
    { id: "nope", excerpt: "dropped" },
    { id: 6, excerpt: "   ", author: null },
  ]);
  const list = section.children[1];
  assert.equal(list.children.length, 2);
  const first = list.children[0].children[0];
  assert.equal(first.tagName, "A");
  assert.equal(first.href, "/posts/4");
  assert.equal(first.textContent, "<img src=x onerror=alert(1)>");
  assert.equal(list.children[1].children.length, 1);
});
