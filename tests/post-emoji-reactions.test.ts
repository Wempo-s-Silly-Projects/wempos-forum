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

// Emoji reactions (Discourse-parity C5, module discourse-reactions): server
// gates, the admin's set, one pick per member, visibility and bans, and the
// post-page bar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { MAX_POSTS_PER_READ, postIds } from "../api/post-emoji-reactions.ts";
import { cleanEmojiList, isSingleEmoji, mainReaction, reactionSet, DEFAULT_REACTION_SET } from "#client/reaction-set.js";
import { attachEmojiReactions, mergeCounts, pick } from "#client/emoji-reactions.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "er" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
interface CountRow { emoji: string; count: number; mine: boolean }
type AttachRequest = NonNullable<NonNullable<Parameters<typeof attachEmojiReactions>[3]>["request"]>;
const ROUTE = "/api/post-reactions";
const react = (env: TestEnv, who: Person, post: number, emoji: string) => call(env, `${ROUTE}?post=${post}`, { method: "PUT", session: who.session, body: { emoji } });
const unreact = (env: TestEnv, who: Person, post: number) => call(env, `${ROUTE}?post=${post}`, { method: "DELETE", session: who.session });
const counts = async (env: TestEnv, who: Person | null, ids: number[]) => {
  const res = await call(env, `${ROUTE}?posts=${ids.join(",")}`, who ? { session: who.session } : {});
  assert.equal(res.status, 200);
  return ((await res.json()) as { reactions: Record<number, CountRow[]> }).reactions;
};
const setting = (env: TestEnv, admin: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const post = seedPost(env.__sqlite, { authorId: ann.id, body: "hello reactions" });
  if (on) assert.equal((await setting(env, admin, "discourse-reactions", true)).status, 200);
  return { env, admin, ann, bob, post };
}

test("off by default: every reaction route 404s", async () => {
  const { env, ann, post } = await setup({ on: false });
  assert.equal((await react(env, ann, post, "❤️")).status, 404);
  assert.equal((await unreact(env, ann, post)).status, 404);
  assert.equal((await call(env, `${ROUTE}?posts=${post}`, { session: ann.session })).status, 404);
});

test("one pick per member: react, switch, remove; counts mark your own", async () => {
  const { env, ann, bob, post } = await setup();
  assert.equal((await react(env, ann, post, "❤️")).status, 200);
  assert.equal((await react(env, bob, post, "❤️")).status, 200);
  assert.deepEqual((await counts(env, ann, [post]))[post], [{ emoji: "❤️", count: 2, mine: true }]);
  assert.deepEqual((await counts(env, bob, [post]))[post], [{ emoji: "❤️", count: 2, mine: true }]);
  assert.equal((await react(env, ann, post, "👍")).status, 200);
  const switched = (await counts(env, ann, [post]))[post] ?? assert.fail("no counts for the post");
  assert.equal(switched.length, 2);
  assert.ok(switched.some((r) => r.emoji === "👍" && r.count === 1 && r.mine === true));
  assert.ok(switched.some((r) => r.emoji === "❤️" && r.count === 1 && r.mine === false));
  assert.equal((await unreact(env, ann, post)).status, 200);
  const rows = env.__sqlite.prepare("SELECT user_id FROM post_emoji_reactions WHERE post_id = ?").all(post);
  assert.deepEqual(rows.map((row) => row.user_id), [bob.id]);
});

test("guests can read counts but not react", async () => {
  const { env, ann, post } = await setup();
  await react(env, ann, post, "😆");
  const guest = await counts(env, null, [post]);
  assert.equal(guest[post]?.[0]?.count, 1);
  assert.equal(guest[post]?.[0]?.mine, false);
  // Guest writes are refused (the CSRF gate answers before the session check).
  assert.ok([401, 403].includes((await call(env, `${ROUTE}?post=${post}`, { method: "PUT", body: { emoji: "😆" } })).status));
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM post_emoji_reactions").get()?.n, 1);
});

test("only emoji in the admin's set; settings refuse bad lists", async () => {
  const { env, admin, ann, post } = await setup();
  assert.equal((await react(env, ann, post, "🦄")).status, 400);
  assert.equal((await react(env, ann, post, "<b>")).status, 400);
  assert.equal((await setting(env, admin, "discourse_reactions_enabled_reactions", "🦄 ❤️")).status, 200);
  assert.equal((await react(env, ann, post, "🦄")).status, 200);
  assert.equal((await setting(env, admin, "discourse_reactions_enabled_reactions", "nope ❤️")).status, 400);
  assert.equal((await setting(env, admin, "discourse_reactions_enabled_reactions", "😀 😁 😂 🤣 😃 😄 😅 😆 😉 😊 😋")).status, 400);
  assert.equal((await setting(env, admin, "discourse_reactions_reaction_for_like", "❤️👍")).status, 400);
  assert.equal((await setting(env, admin, "discourse_reactions_reaction_for_like", "🔥")).status, 200);
});

test("an emoji dropped from the set stays counted (frozen) but can't be picked", async () => {
  const { env, admin, ann, bob, post } = await setup();
  await react(env, ann, post, "🤗");
  assert.equal((await setting(env, admin, "discourse_reactions_enabled_reactions", "❤️ 👍")).status, 200);
  assert.equal((await counts(env, bob, [post]))[post]?.[0]?.emoji, "🤗");
  assert.equal((await react(env, bob, post, "🤗")).status, 400);
});

test("hidden posts and banned reactors stay out", async () => {
  const { env, ann, bob, post } = await setup();
  const hidden = seedPost(env.__sqlite, { authorId: ann.id, body: "secret", visibility: "hidden" });
  assert.equal((await react(env, bob, hidden, "❤️")).status, 404);
  env.__sqlite.prepare("INSERT INTO post_emoji_reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, '❤️', 1)").run(hidden, ann.id);
  assert.equal((await counts(env, bob, [hidden]))[hidden], undefined);
  await react(env, ann, post, "❤️");
  await react(env, bob, post, "❤️");
  seedBan(env.__sqlite, bob.id);
  assert.equal((await counts(env, ann, [post]))[post]?.[0]?.count, 1);
  assert.equal((await react(env, bob, post, "👍")).status, 403);
  assert.equal((await react(env, ann, 999999, "❤️")).status, 404);
});

test("posts= takes 1 to 50 numeric ids", async () => {
  const { env, ann } = await setup();
  assert.deepEqual(postIds("3,1,3"), [3, 1]);
  assert.throws(() => postIds(""), /post ids/);
  assert.throws(() => postIds("1,x"), /post ids/);
  assert.throws(() => postIds(Array.from({ length: MAX_POSTS_PER_READ + 1 }, (_, i) => i + 1).join(",")), /post ids/);
  assert.equal((await call(env, `${ROUTE}?posts=0`, { session: ann.session })).status, 400);
});

test("reaction-set: emoji only, up to 10, deduped", () => {
  for (const ok of ["👍🏽", "👩‍💻", "🇰🇷", "1️⃣", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "❤️"]) assert.ok(isSingleEmoji(ok), ok);
  for (const bad of ["a", "<b>", "👍👍", "1", ""]) assert.ok(!isSingleEmoji(bad), bad);
  assert.equal(cleanEmojiList(" ❤️  👍 ❤️ "), "❤️ 👍");
  assert.throws(() => cleanEmojiList("❤️ hi"));
  assert.deepEqual(reactionSet("not emoji"), DEFAULT_REACTION_SET.split(" "));
  assert.equal(mainReaction("nope"), "❤️");
});

test("client: mergeCounts keeps set order and appends frozen; pick switches and toggles", () => {
  // The server sends `mine` as SQLite 0/1; mergeCounts must read those as booleans.
  const serverRows = [{ emoji: "👍", count: 2, mine: 1 }, { emoji: "🤗", count: 1, mine: 0 }] as unknown as Parameters<typeof mergeCounts>[1];
  const rows = mergeCounts(["❤️", "👍"], serverRows);
  assert.deepEqual(rows.map((r) => [r.emoji, r.count, r.mine, r.frozen]), [["❤️", 0, false, false], ["👍", 2, true, false], ["🤗", 1, false, true]]);
  const switched = pick(rows, "❤️");
  assert.deepEqual(switched.map((r) => [r.emoji, r.count, r.mine]), [["❤️", 1, true], ["👍", 1, false], ["🤗", 1, false]]);
  const removed = pick(switched, "❤️");
  assert.deepEqual(removed.map((r) => [r.emoji, r.count, r.mine]), [["❤️", 0, false], ["👍", 1, false], ["🤗", 1, false]]);
});

test("client: attach adds one bar per card, dresses the like button, sends one read, rolls back on error", async () => {
  const document = makeFakeDocument();
  const card = document.createElement("article");
  card.dataset.postId = "7";
  const actions = document.createElement("div");
  actions.className = "post-actions";
  const like = document.createElement("button");
  like.setAttribute("data-action", "reaction");
  like.setAttribute("data-value", "like");
  like.append(document.createElement("svg"));
  actions.append(like);
  card.append(actions);
  const calls: [string, string][] = [];
  let fail = false;
  const request = (async (path: string, options: { method?: string } = {}) => {
    calls.push([path, options.method ?? "GET"]);
    if (fail) throw new Error("nope");
    return { reactions: { 7: [{ emoji: "👍", count: 1, mine: 0 }] } };
  }) as unknown as AttachRequest;
  const off = await attachEmojiReactions([card], document, { id: 1 }, { request, enabled: false, setRaw: "❤️ 👍", mainRaw: "🔥" });
  assert.deepEqual(off, []);
  assert.equal(calls.length, 0);
  const bars = await attachEmojiReactions([card], document, { id: 1 }, { request, enabled: true, setRaw: "❤️ 👍", mainRaw: "🔥" });
  assert.equal(bars.length, 1);
  assert.deepEqual(calls, [["/api/post-reactions?posts=7", "GET"]]);
  assert.equal(like.querySelector(".main-reaction")?.textContent, "🔥");
  const buttons = asFake(bars[0]).querySelectorAll("button");
  assert.deepEqual(Array.from(buttons, (b) => b.textContent), ["❤️", "👍 1"]);
  fail = true;
  const click = buttons[0]?.listeners.click?.[0] ?? assert.fail("no click handler");
  click(undefined as unknown as Parameters<typeof click>[0]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls.at(-1), ["/api/post-reactions?post=7", "PUT"]);
  assert.deepEqual(Array.from(asFake(bars[0]).querySelectorAll("button"), (b) => b.getAttribute("aria-pressed")), ["false", "false"], "rolled back");
  assert.deepEqual(await attachEmojiReactions([card], document, { id: 1 }, { request, enabled: true, setRaw: "❤️", mainRaw: "❤️" }), [], "never twice");
});
