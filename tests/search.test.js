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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { searchExcerpt, searchWords } from "../api/full-search.js";
import { updateSearchIndex } from "../api/search-index.js";
import { TestD1 } from "./helpers/d1.js";
import { ANN, BANNED, BLOCKED, BOB, NOW, forum } from "./helpers/forum.js";

const DAY = 86400;
const ids = (list) => list.map(({ id }) => id);
const find = async (ask, query) => (await ask(`search?${query}`)).body;

test("search finds posts by text, and never one this viewer couldn't open", async () => {
  const { post, guest, ann, admin, run, switchOn } = await forum();
  post(1, BOB, { body: "a CAT video" });
  post(2, BOB, { body: "cat", visibility: "hidden" });
  post(3, BANNED, { body: "cat" });
  post(4, BLOCKED, { body: "cat" });
  post(5, BOB, { body: "cat, unlisted" });
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('unlisted.5', '1', 1)");
  switchOn("unlist");
  assert.deepEqual(ids((await find(guest, "q=cat")).posts), [4, 1]);
  assert.deepEqual(ids((await find(ann, "q=Cat")).posts), [1]);
  assert.deepEqual(ids((await find(admin, "q=cat")).posts), [5, 4, 1]);
  // % and _ are letters here, not wildcards.
  assert.deepEqual((await find(guest, "q=%25")).posts, []);
  assert.deepEqual(await find(guest, "q=+"), { users: [], posts: [] });
});

test("search in replies checks the whole chain and links to the post", async () => {
  const { post, guest, ann } = await forum();
  post(1, BOB);
  post(2, ANN, { parent: 1, body: "fox" });
  post(3, BOB, { parent: 2, body: "fox" });
  post(4, BOB, { visibility: "hidden" });
  post(5, BOB, { parent: 4, body: "fox" });
  post(6, BLOCKED, { parent: 1 });
  post(7, BOB, { parent: 6, body: "fox" });
  const found = async (ask) => (await find(ask, "q=fox&in=replies")).replies.map(({ id, threadId }) => [id, threadId]);
  assert.deepEqual(await found(guest), [[7, 1], [3, 1], [2, 1]]);
  assert.deepEqual(await found(ann), [[3, 1], [2, 1]]);
  assert.equal((await find(guest, "q=fox")).replies, undefined);
});

test("search filters: whose, since when, and the order", async () => {
  const { post, guest } = await forum();
  post(1, BOB, { body: "owl", at: NOW - 5 });
  post(2, BOB, { body: "owl", at: NOW - 10 * DAY });
  post(3, ANN, { body: "owl", at: NOW - 400 * DAY });
  const found = async (query) => ids((await find(guest, `q=owl&${query}`)).posts);
  assert.deepEqual(await found(""), [3, 2, 1]);
  assert.deepEqual(await found("sort=new"), [1, 2, 3]);
  assert.deepEqual(await found("since=week"), [1]);
  assert.deepEqual(await found("since=year&sort=new"), [1, 2]);
  assert.deepEqual(await found("by=BOB"), [2, 1]);
  assert.deepEqual(await found("by=nobody"), []);
  for (const query of ["since=day", "sort=old", "in=posts", "since=toString"]) {
    assert.equal((await guest(`search?q=owl&${query}`)).status, 400, query);
  }
  assert.equal((await guest(`search?q=${"x".repeat(101)}`)).status, 400);
});

test("a hidden profile is found by name only, with its bio blank and its posts not listed by name", async () => {
  const { run, post, setting, guest, bob, admin } = await forum();
  run("UPDATE users SET bio = 'plays chess' WHERE id = ?", BOB);
  post(1, BOB, { body: "chess club" });
  setting("setting.allow_users_to_hide_profile", "true");
  run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 1)", `hide_profile.${BOB}`);
  assert.deepEqual((await find(guest, "q=chess")).users, []);
  const bioSeenBy = async (ask) => (await find(ask, "q=bob")).users[0].bio;
  assert.deepEqual([await bioSeenBy(guest), await bioSeenBy(bob), await bioSeenBy(admin)], ["", "plays chess", "plays chess"]);
  assert.deepEqual((await find(guest, "q=chess&by=bob")).posts, []);
});

test("members in a block pair don't find each other", async () => {
  const { ann, bob } = await forum();
  assert.deepEqual((await find(ann, "q=blo")).users, []);
  assert.equal((await find(bob, "q=blo")).users.length, 1);
});

// ---- the "search" module ------------------------------------------------------

async function wordSearch() {
  const site = await forum();
  const searchDb = new TestD1();
  await searchDb.exec(readFileSync(new URL("../migrations-search/0001_search_index.sql", import.meta.url), "utf8"));
  site.env.SEARCH_DB = searchDb;
  site.switchOn("search");
  const indexed = () => searchDb.prepare("SELECT rowid AS id FROM post_search ORDER BY rowid").bind().runSync().results.map(({ id }) => id);
  return { ...site, indexed };
}

test("word search is a 404 until its module is on", async () => {
  const { guest, owner } = await forum();
  assert.equal((await guest("search/full?q=cat")).status, 404);
  assert.equal((await owner("search/backfill", "POST", {})).status, 404);
});

test("only the owner rebuilds the index, and it holds only what everyone may read", async () => {
  const { post, owner, admin, indexed } = await wordSearch();
  post(1, BOB, { body: "cat" });
  post(2, BOB, { body: "cat", visibility: "hidden" });
  post(3, BANNED, { body: "cat" });
  post(4, BOB, { parent: 2, body: "cat" });
  assert.equal((await admin("search/backfill", "POST", {})).status, 403);
  assert.deepEqual((await owner("search/backfill", "POST", {})).body, { indexed: 1, after: 4, done: true });
  assert.deepEqual(indexed(), [1]);
  assert.equal((await owner("search/backfill", "POST", { after: -1 })).status, 400);
});

test("moving a post to another board refreshes it in the word search", async () => {
  const { post, owner, indexed, switchOn, run, env } = await wordSearch();
  switchOn("move-board");
  post(1, BOB, { body: "cat" });
  post(2, BOB, { body: "cat" });
  await owner("search/backfill", "POST", {});
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  await env.SEARCH_DB.exec("DELETE FROM post_search WHERE rowid = 2");
  for (const postId of [1, 2]) assert.equal((await owner("admin/move-board", "POST", { postId, board: "help" })).status, 200);
  assert.deepEqual(indexed(), [2]);
});

test("a search asks no rate limiter, so a shared network can keep searching", async () => {
  const { guest, env } = await forum();
  env.READ_RATE_LIMITER = { limit: async () => ({ success: false }) };
  assert.equal((await find(guest, "q=cat")).users.length, 0);
});

test("word search checks every hit again, so a stale index gives nothing away", async () => {
  const { run, post, owner, guest, ann } = await wordSearch();
  post(1, BOB, { body: "cat one" });
  post(2, BLOCKED, { body: "cat two" });
  post(3, BOB, { parent: 1, body: "cat ||treasure||" });
  await owner("search/backfill", "POST", {});
  const found = async (ask, query) => ids((await ask(`search/full?sort=new&q=${encodeURIComponent(query)}`)).body.posts);
  assert.deepEqual(await found(guest, "cat"), [3, 2, 1]);
  assert.deepEqual(await found(ann, "cat"), [3, 1]);
  assert.deepEqual(await found(guest, "treasure"), []);
  assert.deepEqual(await found(guest, 'cat" OR "one'), []);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  assert.deepEqual(await found(guest, "cat"), [2]);
});

test("word search pages in order without skipping or repeating", async () => {
  const { post, owner, guest } = await wordSearch();
  for (let id = 1; id <= 45; id += 1) post(id, BOB, { body: `cat ${"dog ".repeat(id % 4)}`, visibility: id % 5 ? "public" : "hidden" });
  await owner("search/backfill", "POST", {});
  for (const sort of ["new", "relevant"]) {
    const pages = [];
    let cursor = "";
    while (cursor !== null) {
      const { body } = await guest(`search/full?q=cat&sort=${sort}&cursor=${encodeURIComponent(cursor)}`);
      pages.push(...ids(body.posts));
      cursor = body.nextCursor;
    }
    assert.equal(pages.length, 36, sort);
    assert.equal(new Set(pages).size, 36, sort);
  }
  assert.equal((await guest("search/full?q=cat&cursor=x")).status, 400);
  assert.equal((await guest("search/full?q=a+b+c+d+e+f+g+h+i")).status, 400);
});

test("a changed post is indexed again, and a failing index never fails the write", async () => {
  const { env, run, post, indexed } = await wordSearch();
  post(1, BOB);
  post(2, BOB);
  await updateSearchIndex(env, null, null, [1, 2, "x", 99]);
  assert.deepEqual(indexed(), [1, 2]);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  await updateSearchIndex(env, null, null, [1]);
  assert.deepEqual(indexed(), [2]);
  await env.SEARCH_DB.exec("DROP TABLE post_search");
  const tasks = [];
  assert.equal(await updateSearchIndex(env, null, { waitUntil: (task) => tasks.push(task) }, [2]), null);
  assert.equal(tasks.length, 1);
});

test("search words are plain words, and an excerpt starts near the first one", () => {
  assert.deepEqual(searchWords('Cat "NEAR" cat* (x:y)'), ["cat", "near", "x", "y"]);
  assert.equal(searchExcerpt("short cat", ["cat"]), "short cat");
  const excerpt = searchExcerpt(`${"word ".repeat(50)}cat`, ["cat"]);
  assert.match(excerpt, /^….*cat$/);
  assert.doesNotMatch(searchExcerpt("||cat||", ["cat"]), /cat/);
});
