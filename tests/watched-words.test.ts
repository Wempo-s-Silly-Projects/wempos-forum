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

// Watched words (Discourse-parity F6, module watched-words): off by default;
// staff-only list; block / hold / flag / replace / link on new posts, replies
// and edits; staff skip block, hold and flag; words are literals, never
// regexes (CVE-2024-38360); the list is capped inside the insert.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import {
  MAX_WATCHED_WORDS, WATCHED_WORDS_MODULE, WATCHED_WORD_PREFIX, findWatched, parseReplacement, parseWatchedWord, swapWatched, watchedPattern,
} from "../api/watched-words.ts";
import { POST_APPROVAL_MODULE } from "../api/post-approvals.ts";
import { groupWatchedWords, needsReplacement, readWatchedWords } from "#client/desk/watched-words.js";

interface Person { id: number; session: ForgedSession }
let counter = 0;
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "ww" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROUTE = "/api/admin/watched-words";
const put = (env: TestEnv, owner: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const save = (env: TestEnv, who: Person, action: string, word: string, replacement = "") => call(env, ROUTE, { method: "PUT", session: who.session, body: { action, word, replacement } });
const remove = (env: TestEnv, who: Person, action: string, word: string) => call(env, ROUTE + "?action=" + action + "&word=" + encodeURIComponent(word), { method: "DELETE", session: who.session });
const post = (env: TestEnv, who: Person, body: string) => call(env, "/api/posts", { method: "POST", session: who.session, body: { body } });
const reply = (env: TestEnv, who: Person, id: number, body: string) => call(env, `/api/posts/${id}/replies`, { method: "POST", session: who.session, body: { body } });
const edit = (env: TestEnv, who: Person, id: number, body: string) => call(env, `/api/posts/${id}`, { method: "PATCH", session: who.session, body: { body } });
const bodyOf = (env: TestEnv, id: number): string => String((env.__sqlite.prepare("SELECT body FROM posts WHERE id = ?").get(id) as { body: string }).body);
const visibilityOf = (env: TestEnv, id: number): string => String((env.__sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(id) as { visibility: string }).visibility);
const flags = (env: TestEnv): { target_id: number; reason: string }[] => env.__sqlite
  .prepare("SELECT target_id, reason FROM automod_actions WHERE actor = 'AutoMod' AND action = 'report' AND target_type = 'post' ORDER BY id")
  .all().map((row) => ({ ...(row as { target_id: number; reason: string }) }));
const idOf = async (res: Response): Promise<number> => Number((await res.json<{ id: unknown }>()).id);

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const admin = await person(env, "moderator");
  const member = await person(env);
  if (on) assert.equal((await put(env, owner, WATCHED_WORDS_MODULE, true)).status, 200);
  return { env, owner, admin, member };
}

test("parsers keep words literal and links https-only", () => {
  assert.equal(parseWatchedWord("  Spam Word "), "spam word");
  assert.equal(parseWatchedWord("a".repeat(51)), null);
  assert.equal(parseWatchedWord(""), null);
  assert.equal(parseReplacement("link", "https://example.com/x"), "https://example.com/x");
  assert.equal(parseReplacement("link", "javascript:alert(1)"), null);
  assert.equal(parseReplacement("link", "http://example.com"), null);
  assert.equal(parseReplacement("block", "anything"), "");
});

test("the pattern is literal: regex-looking input never runs as a regex", () => {
  const evil = parseWatchedWord("(a+)+$") ?? "(a+)+$";
  const pattern = watchedPattern([evil]);
  assert.ok(!pattern || !pattern.test("a".repeat(40) + "!"));
  assert.deepEqual(findWatched("i like cats and Cat.", ["cat"]), ["cat"]);
  assert.deepEqual(findWatched("concatenate", ["cat"]), []);
  assert.equal(swapWatched("see heck there", [{ action: "replace", word: "heck", replacement: "h*ck" }]), "see h*ck there");
  const linked = swapWatched("read the faq or https://x.example/faq", [{ action: "link", word: "faq", replacement: "https://forum.example/faq" }]);
  assert.equal(linked, "read the [faq](https://forum.example/faq) or https://x.example/faq");
});

test("every printable symbol a watched word can hold still makes a working pattern", () => {
  const symbols = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i)).filter((c) => !/[a-z0-9]/i.test(c));
  for (const symbol of symbols) {
    const word = parseWatchedWord(`za${symbol}p`);
    if (word) assert.deepEqual(findWatched(`a ${word} here`, [word]), [word], `watched word ${word}`);
  }
});

test("a watched word with a hyphen is caught, and other posts, replies and edits still go up", async () => {
  const { env, admin, member } = await setup();
  assert.equal((await save(env, admin, "block", "zip-zap")).status, 200);
  const clean = await post(env, member, "a clean post");
  assert.equal(clean.status, 201);
  const id = await idOf(clean);
  assert.equal((await reply(env, member, id, "a clean reply")).status, 201);
  assert.equal((await edit(env, member, id, "a clean edit")).status, 200);
  assert.equal((await post(env, member, "this has Zip-Zap in it")).status, 422);
  assert.equal((await reply(env, member, id, "zip-zap back")).status, 422);
  assert.equal((await edit(env, member, id, "now with zip-zap")).status, 422);
});

test("off by default: the watched-words route is a 404 and posts are untouched", async () => {
  const { env, owner, member } = await setup({ on: false });
  assert.equal((await call(env, ROUTE, { session: owner.session })).status, 404);
  assert.equal((await save(env, owner, "block", "zap")).status, 404);
  assert.equal((await post(env, member, "zap zap")).status, 201);
});

test("only staff can list or change watched words", async () => {
  const { env, member } = await setup();
  assert.equal((await call(env, ROUTE, { session: member.session })).status, 403);
  assert.equal((await save(env, member, "block", "zap")).status, 403);
  assert.equal((await remove(env, member, "block", "zap")).status, 403);
});

test("admins add, list and remove words; bad input is a 400", async () => {
  const { env, admin } = await setup();
  assert.equal((await save(env, admin, "block", "Zap")).status, 200);
  assert.equal((await save(env, admin, "replace", "heck", "h*ck")).status, 200);
  assert.equal((await save(env, admin, "link", "faq", "javascript:alert(1)")).status, 400);
  assert.equal((await save(env, admin, "explode", "x")).status, 400);
  const list = await call(env, ROUTE, { session: admin.session });
  const words = readWatchedWords(await list.json());
  assert.deepEqual(words, [{ action: "block", word: "zap", replacement: "" }, { action: "replace", word: "heck", replacement: "h*ck" }]);
  assert.equal((await remove(env, admin, "block", "zap")).status, 200);
  assert.equal((await remove(env, admin, "block", "zap")).status, 404);
});

test("block stops a member's post, reply and edit; staff skip it", async () => {
  const { env, admin, member } = await setup();
  assert.equal((await save(env, admin, "block", "zap")).status, 200);
  const blocked = await post(env, member, "this has ZAP in it");
  assert.equal(blocked.status, 422);
  assert.match(String((await blocked.json<{ error?: unknown }>()).error), /zap/);
  const staffPost = await post(env, admin, "staff can say zap");
  assert.equal(staffPost.status, 201);
  const id = await idOf(staffPost);
  assert.equal((await reply(env, member, id, "zap back")).status, 422);
  const ok = await post(env, member, "a clean post");
  assert.equal(ok.status, 201);
  assert.equal((await edit(env, member, await idOf(ok), "now with zap")).status, 422);
});

test("replace and link rewrite the stored body, also on edits", async () => {
  const { env, admin, member } = await setup();
  assert.equal((await save(env, admin, "replace", "heck", "h*ck")).status, 200);
  assert.equal((await save(env, admin, "link", "faq", "https://forum.example/faq")).status, 200);
  const res = await post(env, member, "what the heck, read the faq");
  assert.equal(res.status, 201);
  const id = await idOf(res);
  assert.equal(bodyOf(env, id), "what the h*ck, read the [faq](https://forum.example/faq)");
  assert.equal((await edit(env, member, id, "heck again")).status, 200);
  assert.equal(bodyOf(env, id), "h*ck again");
});

test("flag writes one AutoMod report and keeps the post up", async () => {
  const { env, admin, member } = await setup();
  assert.equal((await save(env, admin, "flag", "sus")).status, 200);
  const res = await post(env, member, "kinda sus ngl");
  assert.equal(res.status, 201);
  const id = await idOf(res);
  assert.equal(visibilityOf(env, id), "public");
  assert.deepEqual(flags(env), [{ target_id: id, reason: "Watched words: sus" }]);
  assert.equal((await post(env, admin, "staff sus")).status, 201);
  assert.equal(flags(env).length, 1);
});

test("require_approval holds the post when approve-post-count is on, else flags it", async () => {
  const { env, owner, admin, member } = await setup();
  assert.equal((await save(env, admin, "require_approval", "giveaway")).status, 200);
  const flagged = await post(env, member, "free giveaway here");
  assert.equal(flagged.status, 201);
  const flaggedId = await idOf(flagged);
  assert.equal(visibilityOf(env, flaggedId), "public");
  assert.equal(flags(env)[0]?.target_id, flaggedId);
  assert.equal((await put(env, owner, POST_APPROVAL_MODULE, true)).status, 200);
  const held = await post(env, member, "another giveaway");
  assert.equal(held.status, 202);
  assert.equal(visibilityOf(env, await idOf(held)), "hidden");
});

test("the list is capped at MAX_WATCHED_WORDS inside the insert", async () => {
  const { env, admin } = await setup();
  const insert = env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 0)");
  for (let i = 0; i < MAX_WATCHED_WORDS; i += 1) insert.run(WATCHED_WORD_PREFIX + "flag." + "w" + i, "");
  assert.equal((await save(env, admin, "flag", "onemore")).status, 409);
  assert.equal((await save(env, admin, "flag", "w1")).status, 200);
});

test("desk helpers group by action and read only known rows", () => {
  const rows = readWatchedWords({ words: [
    { action: "flag", word: "b", replacement: "" }, { action: "nope", word: "x" }, { action: "block", word: "a" }, { action: "link", word: "" },
  ] });
  assert.deepEqual(groupWatchedWords(rows).map(([action, list]) => [action, list.map((row) => row.word)]), [["block", ["a"]], ["flag", ["b"]]]);
  assert.equal(needsReplacement("link"), true);
  assert.equal(needsReplacement("block"), false);
  assert.deepEqual(readWatchedWords(null), []);
});
