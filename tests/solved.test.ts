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

// Solved (Discourse-parity C1, module discourse-solved): who may mark, where,
// one answer per post, hidden answers clearing and staying cleared, the
// public list read, the notification, and the client badges and buttons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument, toDom, type FakeDocument, type FakeNode } from "./helpers/fake-dom.ts";
import { clearSolvedForReply, decodeAnswer, MAX_SOLVED_LIST, SOLVED_NOTIFICATION_LABEL } from "../api/solved.ts";
import { attachSolvedBadges, attachSolvedControls } from "#client/solved.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "sv" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROUTE = "/api/solved";
type Person = Awaited<ReturnType<typeof person>>;
interface SolvedState { eligible: boolean; canMark: boolean; solved: boolean; answerId: number | null }
const need = <T>(value: T | null | undefined, what: string): T => value ?? assert.fail(what);
const press = (node: FakeNode) => { node.listeners["click"]?.[0]?.({ preventDefault: () => undefined }); };
const mark = (env: TestEnv, who: Person, post: number, replyId: unknown) => call(env, `${ROUTE}?post=${post}`, { method: "PUT", session: who.session, body: { replyId } });
const unmark = (env: TestEnv, who: Person, post: number) => call(env, `${ROUTE}?post=${post}`, { method: "DELETE", session: who.session });
const state = async (env: TestEnv, who: Person | null, post: number) => (await (await call(env, `${ROUTE}?post=${post}`, who ? { session: who.session } : {})).json()) as SolvedState;
const list = async (env: TestEnv, ids: number[]) => (await (await call(env, `${ROUTE}?posts=${ids.join(",")}`)).json()) as { solved: number[] };
const setting = (env: TestEnv, admin: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });
const notes = (env: TestEnv, userId: number) => (env.__sqlite.prepare("SELECT label, reply_id FROM notifications WHERE user_id = ?").all(userId) as { label: string; reply_id: number }[]).map((row) => ({ ...row }));

async function setup({ on = true, board = "help" } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const cat = await person(env);
  const post = seedPost(env.__sqlite, { authorId: ann.id, body: "how do i do the thing?", board });
  const reply = seedPost(env.__sqlite, { authorId: bob.id, body: "like this", parentId: post, board });
  const other = seedPost(env.__sqlite, { authorId: cat.id, body: "or this", parentId: post, board });
  if (on) assert.equal((await setting(env, admin, "discourse-solved", true)).status, 200);
  return { env, admin, ann, bob, cat, post, reply, other };
}

test("off by default: every solved route 404s", async () => {
  const { env, ann, post, reply } = await setup({ on: false });
  assert.equal((await mark(env, ann, post, reply)).status, 404);
  assert.equal((await unmark(env, ann, post)).status, 404);
  assert.equal((await call(env, `${ROUTE}?post=${post}`)).status, 404);
});

test("the post's author marks, switches and unmarks; the answer's author is told once", async () => {
  const { env, ann, bob, cat, post, reply, other } = await setup();
  assert.deepEqual(await state(env, ann, post), { eligible: true, canMark: true, solved: false, answerId: null });
  assert.equal((await mark(env, ann, post, reply)).status, 200);
  assert.deepEqual(await state(env, null, post), { eligible: true, canMark: false, solved: true, answerId: reply });
  assert.deepEqual(notes(env, bob.id), [{ label: SOLVED_NOTIFICATION_LABEL, reply_id: reply }]);
  assert.equal((await mark(env, ann, post, other)).status, 200);
  assert.equal((await state(env, ann, post)).answerId, other, "picking another replaces it");
  assert.equal(notes(env, cat.id).length, 1);
  assert.equal((await unmark(env, ann, post)).status, 200);
  assert.equal((await state(env, ann, post)).solved, false);
  const stored = (env.__sqlite.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'solved.%'").get() as { n: number }).n;
  assert.equal(stored, 0);
});

test("only the author or an admin may mark; banned and guests can't", async () => {
  const { env, admin, ann, bob, cat, post, reply } = await setup();
  assert.equal((await mark(env, bob, post, reply)).status, 403);
  assert.equal((await mark(env, cat, post, reply)).status, 403);
  assert.ok([401, 403].includes((await call(env, `${ROUTE}?post=${post}`, { method: "PUT", body: { replyId: reply } })).status));
  assert.equal((await mark(env, admin, post, reply)).status, 200);
  assert.equal((await state(env, admin, post)).canMark, true);
  seedBan(env.__sqlite, ann.id);
  assert.equal((await unmark(env, ann, post)).status, 403);
});

test("a self-mark (own reply) works but sends no notification", async () => {
  const { env, ann, post } = await setup();
  const own = seedPost(env.__sqlite, { authorId: ann.id, body: "found it myself", parentId: post, board: "help" });
  assert.equal((await mark(env, ann, post, own)).status, 200);
  assert.equal(notes(env, ann.id).length, 0);
});

test("help board only, unless allow_solved_on_all_topics is on", async () => {
  const { env, admin, ann, post, reply } = await setup({ board: "general" });
  assert.equal((await state(env, ann, post)).eligible, false);
  assert.equal((await mark(env, ann, post, reply)).status, 400);
  assert.equal((await setting(env, admin, "allow_solved_on_all_topics", true)).status, 200);
  assert.equal((await state(env, ann, post)).eligible, true);
  assert.equal((await mark(env, ann, post, reply)).status, 200);
});

test("only a visible, direct reply to this post can be the answer", async () => {
  const { env, ann, bob, post, reply } = await setup();
  const nested = seedPost(env.__sqlite, { authorId: bob.id, body: "deeper", parentId: reply, board: "help" });
  const elsewhere = seedPost(env.__sqlite, { authorId: bob.id, body: "other post", board: "help" });
  const hidden = seedPost(env.__sqlite, { authorId: bob.id, body: "hidden", parentId: post, visibility: "hidden", board: "help" });
  for (const bad of [nested, elsewhere, hidden, post, 999999]) assert.equal((await mark(env, ann, post, bad)).status, 400, String(bad));
  assert.equal((await mark(env, ann, post, "x")).status, 400);
  assert.equal((await mark(env, ann, reply, nested)).status, 400, "replies can't be solved");
});

test("a hidden answer clears on read, and restoring it doesn't bring the mark back", async () => {
  const { env, ann, post, reply } = await setup();
  await mark(env, ann, post, reply);
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(reply);
  assert.deepEqual(await list(env, [post]), { solved: [] });
  // The restore path batches this before making the reply public again.
  await clearSolvedForReply(env.FORUM_DB, reply).run();
  env.__sqlite.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(reply);
  assert.equal((await state(env, ann, post)).solved, false);
  // Releasing a hold on a still-public answer keeps the mark.
  await mark(env, ann, post, reply);
  await clearSolvedForReply(env.FORUM_DB, reply).run();
  assert.equal((await state(env, ann, post)).answerId, reply);
  // The lazy clear on read removes the row itself.
  env.__sqlite.prepare("DELETE FROM posts WHERE id = ?").run(reply);
  assert.equal((await state(env, ann, post)).solved, false);
  assert.equal((env.__sqlite.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key = ?").get("solved." + post) as { n: number }).n, 0);
});

test("the list read is public posts only, and takes up to 50 ids", async () => {
  const { env, ann, bob, post, reply } = await setup();
  const secret = seedPost(env.__sqlite, { authorId: ann.id, body: "secret", visibility: "hidden", board: "help" });
  const secretReply = seedPost(env.__sqlite, { authorId: bob.id, body: "answer", parentId: secret, board: "help" });
  await mark(env, ann, post, reply);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1)")
    .run("solved." + secret, JSON.stringify({ answer: secretReply, author: bob.id, by: ann.id, at: 1 }));
  assert.deepEqual(await list(env, [secret, post, post]), { solved: [post] });
  assert.equal((await call(env, `${ROUTE}?posts=0`)).status, 400);
  const many = Array.from({ length: MAX_SOLVED_LIST + 1 }, (_, i) => i + 1).join(",");
  assert.equal((await call(env, `${ROUTE}?posts=${many}`)).status, 400);
  assert.equal(decodeAnswer("nope"), null);
  assert.equal(decodeAnswer(JSON.stringify({ answer: 1, author: 2, by: 3 })), null);
});

const docWith = (on: boolean) => makeFakeDocument({
  querySelector: (selector: string) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "other, discourse-solved" } : null),
});
function card(doc: FakeDocument, id: number): FakeNode {
  const node = doc.createElement("article");
  node.dataset.postId = String(id);
  const header = doc.createElement("div");
  header.className = "post-header";
  const actions = doc.createElement("div");
  actions.className = "post-actions";
  node.append(header, actions);
  return node;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("client: list badges go on solved cards only, one read per 50, never twice", async () => {
  const doc = docWith(true);
  const cards = Array.from({ length: 51 }, (_, i) => card(doc, i + 1));
  const calls: string[] = [];
  const request = async (path: string) => { calls.push(path); return { solved: [2, 51] }; };
  await attachSolvedBadges(toDom(cards), toDom(docWith(false)), { request: request as never });
  assert.equal(calls.length, 0, "off: no read");
  await attachSolvedBadges(toDom(cards), toDom(doc), { request: request as never });
  assert.equal(calls.length, 2);
  assert.deepEqual(cards.filter((c) => c.querySelector(".solved-badge")).map((c) => c.dataset.postId), ["2", "51"]);
  await attachSolvedBadges(toDom(cards), toDom(doc), { request: request as never });
  assert.equal(cards[1]?.querySelectorAll(".solved-badge").length, 1);
});

test("client: post page paints the answer, marks, and rolls back on failure", async () => {
  const doc = docWith(true);
  const root = card(doc, 10);
  const a = card(doc, 11);
  const b = card(doc, 12);
  const calls: [string, string, unknown][] = [];
  let fail = false;
  const request = async (path: string, options: { method?: string; body?: { replyId: number } } = {}) => {
    calls.push([path, options.method ?? "GET", options.body]);
    if (fail) throw new Error("nope");
    if (!options.method) return { eligible: true, canMark: true, solved: true, answerId: 11 };
    return { ok: true, answerId: options.method === "PUT" ? options.body?.replyId : null };
  };
  await attachSolvedControls(toDom(root), toDom([a, b]), toDom(doc), { request: request as never });
  assert.ok(root.querySelector(".solved-badge"));
  assert.ok(a.classList.contains("solved-answer"));
  assert.equal((need(a.querySelector(".solved-answer-label"), "label").textContent ?? "").length > 0, true);
  const unmarkButton = need(Array.from(a.querySelectorAll(".solved-button"))[0], "unmark button");
  const markButton = need(Array.from(b.querySelectorAll(".solved-button"))[0], "mark button");
  assert.notEqual(unmarkButton.textContent, markButton.textContent);
  press(markButton);
  await tick();
  assert.deepEqual(calls.at(-1), ["/api/solved?post=10", "PUT", { replyId: 12 }]);
  assert.ok(b.classList.contains("solved-answer"));
  assert.ok(!a.classList.contains("solved-answer"));
  assert.equal(root.querySelectorAll(".solved-badge").length, 1);
  fail = true;
  press(need(Array.from(b.querySelectorAll(".solved-button"))[0], "button"));
  await tick();
  assert.equal(calls.at(-1)?.[1], "DELETE");
  assert.ok(b.classList.contains("solved-answer"), "rolled back");
  assert.ok((root as unknown as { solvedStatus: { textContent: string } }).solvedStatus.textContent.length > 0);
  assert.equal(await attachSolvedControls(toDom(root), toDom([a, b]), toDom(docWith(false)), { request: request as never }), null);
});

test("client: no buttons for readers who can't mark, nothing for ineligible posts", async () => {
  const doc = docWith(true);
  const root = card(doc, 20);
  const a = card(doc, 21);
  await attachSolvedControls(toDom(root), toDom([a]), toDom(doc), { request: (async () => ({ eligible: true, canMark: false, solved: false, answerId: null })) as never });
  assert.equal(a.querySelectorAll(".solved-button").length, 0);
  assert.equal(await attachSolvedControls(toDom(root), toDom([a]), toDom(doc), { request: (async () => ({ eligible: false })) as never }), null);
});

test("a hidden post can't be solved by anyone but admins (GHSA-vm2x-9h8x-7jxm lesson)", async () => {
  const { env, admin, ann, cat, post, reply } = await setup();
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  assert.equal((await mark(env, ann, post, reply)).status, 404);
  assert.equal((await mark(env, cat, post, reply)).status, 404);
  assert.equal((await unmark(env, cat, post)).status, 404);
  assert.equal((await state(env, cat, post)).eligible, false);
  assert.equal((await mark(env, admin, post, reply)).status, 400, "not even admins mark a hidden post (12-17 review)");
  assert.deepEqual(await list(env, [post]), { solved: [] }, "never listed while hidden");
});
