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

// Fixes from the 12-17 second-opinion review of the Discourse-parity work:
// user-card post counts are cached and capped, watched-word swaps skip code
// and links, matching ignores zero-width tricks, the member-facing watched-
// word errors carry stable codes, and Solved won't mark a hidden post.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { POST_COUNT_CAP } from "../api/user-cards.ts";
import { WATCHED_WORDS_MODULE, findWatched, matchableText, splitProtected, swapWatched } from "../api/watched-words.ts";
import type { WatchedWord } from "../api/watched-words.ts";
import { ERROR_CODES } from "../api/core/error-codes.ts";

interface Person { id: number; username: string; session: ForgedSession }
let counter = 0;
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const username = "rf" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
const setting = (env: TestEnv, owner: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });

// --- user card count ---------------------------------------------------------

interface CardBody { postCount: number }
const cardCount = async (env: TestEnv, who: Person, name: string): Promise<number> => {
  const res = await call(env, "/api/user-card/" + name, { session: who.session });
  assert.equal(res.status, 200);
  return ((await res.json()) as CardBody).postCount;
};

test("user card: the public count is edge-cached per member; own and staff counts stay exact", async () => {
  const store = new Map<string, string>();
  const fakeCache = {
    match: async (key: Request) => (store.has(key.url) ? new Response(store.get(key.url)) : undefined),
    put: async (key: Request, value: Response) => { store.set(key.url, await value.text()); },
  };
  Reflect.set(globalThis, "caches", { default: fakeCache });
  try {
    const env = makeEnv({ CAPTCHA: "off" });
    const owner = await person(env, "admin");
    const ann = await person(env);
    const bob = await person(env);
    assert.equal((await setting(env, owner, "user-card", true)).status, 200);
    seedPost(env.__sqlite, { authorId: ann.id, body: "one" });
    assert.equal(await cardCount(env, bob, ann.username), 1);
    assert.ok([...store.keys()].some((key) => key.endsWith("/user-card-count/" + ann.id)), "the count went into the cache");
    seedPost(env.__sqlite, { authorId: ann.id, body: "two" });
    assert.equal(await cardCount(env, bob, ann.username), 1, "a cached count can lag a little");
    assert.equal(await cardCount(env, ann, ann.username), 2, "your own card is exact");
    assert.equal(await cardCount(env, owner, ann.username), 2, "staff see the exact count");
  } finally {
    Reflect.deleteProperty(globalThis, "caches");
  }
});

test("user card: the public count scan is capped", () => {
  assert.equal(POST_COUNT_CAP, 10000);
});

// --- watched words -----------------------------------------------------------

const entries: WatchedWord[] = [
  { action: "replace", word: "zap", replacement: "zip" },
  { action: "link", word: "docs", replacement: "https://example.com/docs" },
];

test("watched words: replace and link skip code, link targets and URLs", () => {
  assert.equal(swapWatched("zap here", entries), "zip here");
  assert.equal(swapWatched("see `zap` and zap", entries), "see `zap` and zip");
  assert.equal(swapWatched("```\nzap()\n```\nzap", entries), "```\nzap()\n```\nzip");
  assert.equal(swapWatched("[x](https://zap.example/zap) zap", entries), "[x](https://zap.example/zap) zip");
  assert.equal(swapWatched("https://example.com/zap/docs ok", entries), "https://example.com/zap/docs ok");
  assert.equal(swapWatched("<https://zap.example> docs", entries), "<https://zap.example> [docs](https://example.com/docs)");
  assert.equal(swapWatched("```\nunclosed zap", entries), "```\nunclosed zap", "an unclosed fence protects to the end");
  assert.deepEqual(splitProtected("a `b` c").map((part) => part.swap), [true, false, true]);
});

test("watched words: matching ignores zero-width characters and uses NFC", () => {
  assert.deepEqual(findWatched("z\u200Bap!", ["zap"]), ["zap"]);
  assert.deepEqual(findWatched("z\uFEFFa\u00ADp", ["zap"]), ["zap"]);
  assert.deepEqual(findWatched("cafe\u0301", ["café"]), ["café"]);
  assert.equal(matchableText("a\u2060b"), "ab");
});

test("watched words: a blocked post answers with a stable code and still names the word", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const member = await person(env);
  assert.equal((await setting(env, owner, WATCHED_WORDS_MODULE, true)).status, 200);
  assert.equal((await call(env, "/api/admin/watched-words", { method: "PUT", session: owner.session, body: { action: "block", word: "zap" } })).status, 200);
  const res = await call(env, "/api/posts", { method: "POST", session: member.session, body: { body: "hi z\u200Bap" } });
  assert.equal(res.status, 422);
  const body = (await res.json()) as { error: string; code: string };
  assert.equal(body.code, "watched_word_blocked");
  assert.match(body.error, /"zap"/);
  assert.equal(ERROR_CODES.watched_word_blocked, "that has a word this forum doesn't allow. take it out and try again.");
});

// --- solved ------------------------------------------------------------------

test("solved: a hidden post can't get an answer marked, but can be unmarked", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  assert.equal((await setting(env, owner, "discourse-solved", true)).status, 200);
  const root = seedPost(env.__sqlite, { authorId: ann.id, body: "how do i?", board: "help" });
  const reply = seedPost(env.__sqlite, { authorId: bob.id, body: "like this", parentId: root, board: "help" });
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(root);
  const marked = await call(env, "/api/solved?post=" + root, { method: "PUT", session: owner.session, body: { replyId: reply } });
  assert.equal(marked.status, 400);
  assert.equal(((await marked.json()) as { error: string }).error, "answers can't be marked while this post is hidden.");
  const unmarked = await call(env, "/api/solved?post=" + root, { method: "DELETE", session: owner.session });
  assert.equal(unmarked.status, 200);
});
