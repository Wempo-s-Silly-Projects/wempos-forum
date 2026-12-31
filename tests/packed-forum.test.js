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

// An old forum kept in packs, end to end: a backup goes in the way the import
// page sends it, and then people read it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { UNLISTED_ADDONS } from "../public/js/import-readers/addons.js";
import { runPackedUpload } from "../public/js/import-readers/upload-run.js";
import { answer, call, count, fileOf, importWorld, row, seedPost, seedUser } from "./helpers/import.js";

const MYBB = readFileSync(new URL("./fixtures/import-mybb/mybb18-phpmyadmin.sql", import.meta.url));
const REQUEST = { source: "mybb", communityName: "old place", oldSiteUrl: "https://old.example.com", harmlessAddons: [UNLISTED_ADDONS], sampleMatches: true, consent: { ownerOfForum: true, membersTold: true } };

/** A forum with a packed MyBB forum in it. */
async function packedWorld() {
  const world = await importWorld();
  const live = seedUser(world.env, { username: "newcomer" });
  const result = await runPackedUpload(fileOf(MYBB), REQUEST, world.io);
  const get = async (path, as) => answer(await call(world.env, path, { as }));
  return { ...world, live, result, get, forum: row(world.env, "SELECT * FROM packed_forums") };
}

test("a backup becomes packs, and no post costs a row", async () => {
  const { env, result, forum } = await packedWorld();
  assert.equal(forum.status, "open");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts"), 0);
  assert.equal(count(env, "SELECT SUM(last_id - first_id + 1) AS n FROM packed_threads"), result.summary.posts);
  assert.deepEqual([result.summary.posts, result.summary.topics, result.summary.members], [5, 3, 4]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_threads"), 1);
});

test("a guest opens a packed thread like any other", async () => {
  const { forum, get } = await packedWorld();
  const post = await get(`/api/posts/${forum.first_post}`);
  assert.match(post.body, /Hello world/);
  assert.equal(post.author.username, "Admin");
  assert.equal(post.replies.length, 1);
  assert.equal(post.replies[0].author.username, "Bob");
});

test("the feed lists packed threads in with the new ones", async () => {
  const { env, live, get } = await packedWorld();
  seedPost(env, { authorId: live, body: "a brand new post" });
  const heads = async (path) => (await get(path)).posts.map(({ body, replyCount }) => [body.slice(0, 11).replaceAll("*", "").trim(), replyCount]);
  const everything = [["a brand ne", 0], ["Waiting r", 0], ["Big news", 0], ["Hello wor", 2]];
  const same = (found, wanted) => assert.deepEqual(found.map(([head, n]) => [head.slice(0, 7), n]), wanted.map(([head, n]) => [head.slice(0, 7), n]));
  same(await heads("/api/posts"), everything);
  same(await heads("/api/posts?sort=new"), everything);
  same(await heads("/api/posts?board=general"), everything.filter(([head]) => head !== "Big news"));
});
