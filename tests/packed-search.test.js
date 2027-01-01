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

// Old threads in packs get ready-made pages like any other, and through those
// they can be found in search. What goes away goes from both at once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { listedRootIds } from "../api/public-posts.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { sendForum } from "../public/js/import-readers/upload-run.js";
import { openSearch } from "../public/js/read/static-search.js";
import { OWNER } from "./helpers/forum.js";
import { answer, call, row, seedUser, session, switchImport } from "./helpers/import.js";
import { readyForum } from "./helpers/ready.js";

const WORDS = ["baxbax", "cowcow", "dirdir", "fupfup"];

// ann opens a topic, ben answers it, ann answers ben. Then a topic by ben.
async function* oldForum() {
  const post = (id, author, topicId, body) => ({
    sourceId: String(id), placeId: "1", authorId: author, createdAt: 1_200_000_000 + id, editedAt: null, images: [], reactions: [], topicId, replyToId: topicId,
    sourceTopicId: topicId ?? String(id), sourceTopicAliases: [], body: `${body} says something`, title: null,
  });
  yield {
    missing: [], places: [{ sourceId: "1", name: "Chatter", kind: "forum" }],
    members: ["ann", "ben"].map((name) => ({ sourceId: name, displayName: name, sourceUsername: name, joinedAt: 1_200_000_000, isBot: false, anonymise: false })),
    posts: [post(1, "ann", null, WORDS[0]), post(2, "ben", "1", WORDS[1]), post(3, "ann", "1", WORDS[2]), post(4, "ben", null, WORDS[3])],
  };
}

async function oldForumWithPages() {
  const f = await readyForum();
  const { env } = f;
  switchImport(env, true);
  row(env, "INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('bulk-actions', 1, 1)");
  row(env, "UPDATE users SET totp_enabled = 1 WHERE id = ?", OWNER);
  const owner = await session(env, OWNER);
  const ask = async (path, body, method = "POST") => answer(await call(env, path, { method, as: owner, body }));
  // A new post of the forum's own, so there is always something to search.
  row(env, "INSERT INTO posts (id, author_id, body, visibility, created_at, last_activity_at, board) VALUES (900, ?, 'ours', 'public', 1, 1, 'general')", OWNER);
  await f.settle();
  await sendForum(await readForum(oldForum()), { source: "mybb", communityName: "old place", fileBytes: 1, consent: { ownerOfForum: true, membersTold: true } }, {
    json: ask, put: (path, bytes) => ask(path, Uint8Array.from(bytes), "PUT"), sleep: async () => {},
  });
  await f.settle();
  const { first_post: first, first_member: firstMember } = row(env, "SELECT first_post, first_member FROM packed_forums");
  return { ...f, ask, first, ben: firstMember + 1 };
}

async function found(f) {
  const search = await openSearch({ base: "/", fetch: async (address) => new Response(f.place.up.get(address)?.body ?? null, { status: f.place.up.has(address) ? 200 : 404 }) });
  const hits = await Promise.all(WORDS.map((word) => search(word)));
  return hits.flatMap((some, index) => (some.some(({ post }) => post === f.first + index) ? [index] : []));
}

test("old threads can be found as soon as their forum opens, with their thread and author", async () => {
  const f = await oldForumWithPages();
  assert.deepEqual(f.problems, []);
  assert.ok(f.place.up.has(`/posts/${f.first}`) || [...f.place.up.keys()].some((path) => path.includes(`/posts/${f.first}`)), [...f.place.up.keys()].join(" "));
  assert.deepEqual(await found(f), [0, 1, 2, 3]);
});

const REMOVALS = {
  "a hidden reply": [(f) => f.ask("/api/admin/bulk-hide", { ids: [f.first + 1], reason: "not nice" }), [0, 2, 3]],
  "a banned old member": [(f) => f.ask(`/api/admin/users/${f.ben}/bans`, { reason: "spam from 2009" }), [0, 2]],
  "a forum taken out": [async (f) => { while ((await f.ask("/api/admin/import/packed/remove", { id: 1 })).left); }, []],
};
for (const [what, [change, stay]] of Object.entries(REMOVALS)) {
  test(`${what} leaves search too`, async () => {
    const f = await oldForumWithPages();
    await change(f);
    await f.settle();
    assert.deepEqual(await found(f), stay);
  });
}

test("the list of pages mixes old and new threads by their last activity", async () => {
  const f = await oldForumWithPages();
  const id = seedUser(f.env, { username: "newcomer" });
  row(f.env, "INSERT INTO posts (id, author_id, body, visibility, created_at, last_activity_at, board) VALUES (900000, ?, 'new', 'public', 1200000003, 1200000003, 'general')", id);
  assert.deepEqual(await listedRootIds(f.env, 10), [f.first + 3, 900000, f.first, 900]);
  assert.deepEqual(await listedRootIds(f.env, 2), [f.first + 3, 900000]);
});
