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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Post voting (Discourse-parity C3, module discourse-post-voting):
// api/post-votes.ts and the help-board vote bar in public/js/post-votes.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { MAX_VOTE_LIST, parseDirection, withinUndoWindow } from "../api/post-votes.ts";

let counter = 0;
async function person(env, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "pv" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROUTE = "/api/post-votes";
const vote = (env, who, post, direction) =>
  call(env, `${ROUTE}?post=${post}`, { method: "PUT", session: who?.session, body: { direction } });
const undo = (env, who, post) => call(env, `${ROUTE}?post=${post}`, { method: "DELETE", session: who.session });
const read = async (env, who, ids) => (await call(env, `${ROUTE}?posts=${ids.join(",")}`, { session: who?.session })).json();
const setting = (env, admin, key, value) =>
  call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const cat = await person(env);
  const question = seedPost(env.__sqlite, { authorId: bob.id, body: "how do i bake bread?", board: "help" });
  const answer = seedPost(env.__sqlite, { authorId: cat.id, body: "flour, water, time", parentId: question, board: "help" });
  const nested = seedPost(env.__sqlite, { authorId: ann.id, body: "thanks!", parentId: answer, board: "help" });
  const general = seedPost(env.__sqlite, { authorId: bob.id, body: "just chatting" });
  if (on) assert.equal((await setting(env, admin, "discourse-post-voting", true)).status, 200);
  return { env, admin, ann, bob, cat, question, answer, nested, general };
}

test("off by default: every route 404s", async () => {
  const { env, ann, question } = await setup({ on: false });
  assert.equal((await vote(env, ann, question, "up")).status, 404);
  assert.equal((await call(env, `${ROUTE}?posts=${question}`, { session: ann.session })).status, 404);
});

test("vote up, flip down, undo: the score and my vote follow", async () => {
  const { env, ann, cat, question } = await setup();
  let response = await vote(env, ann, question, "up");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, score: 1, mine: 1 });
  assert.deepEqual(await (await vote(env, cat, question, "up")).json(), { ok: true, score: 2, mine: 1 });
  assert.deepEqual(await (await vote(env, ann, question, "up")).json(), { ok: true, score: 2, mine: 1 }, "same vote twice is a no-op");
  assert.deepEqual(await (await vote(env, ann, question, "down")).json(), { ok: true, score: 0, mine: -1 });
  const listed = await read(env, ann, [question]);
  assert.deepEqual(listed, { scores: { [question]: 0 }, mine: { [question]: -1 }, votable: [question], own: [], canVote: true });
  response = await undo(env, ann, question);
  assert.deepEqual(await response.json(), { ok: true, score: 1, mine: 0 });
  assert.deepEqual((await read(env, ann, [question])).mine, {});
});

test("only help-board questions and their direct replies are votable", async () => {
  const { env, ann, bob, answer, nested, general, question } = await setup();
  assert.equal((await vote(env, bob, answer, "up")).status, 200, "a direct reply counts");
  assert.equal((await vote(env, bob, nested, "up")).status, 404, "a reply to a reply doesn't");
  assert.equal((await vote(env, ann, general, "up")).status, 404, "other boards don't");
  const listed = await read(env, ann, [question, answer, nested, general]);
  assert.deepEqual(listed.votable.sort((a, b) => a - b), [question, answer].sort((a, b) => a - b));
  assert.deepEqual(listed.scores, { [question]: 0, [answer]: 1 });
});

test("you can't vote on your own post", async () => {
  const { env, bob, question } = await setup();
  const response = await vote(env, bob, question, "up");
  assert.equal(response.status, 403);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM post_votes").get().n, 0);
  assert.deepEqual((await read(env, bob, [question])).own, [question], "the page knows to skip the buttons");
});

test("hidden and blocked posts: votes 404 and reads leave them out", async () => {
  const { env, ann, cat, question, answer } = await setup();
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(answer);
  assert.equal((await vote(env, ann, answer, "up")).status, 404);
  assert.deepEqual((await read(env, ann, [answer])).votable, []);
  env.__sqlite.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(answer);
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(ann.id, cat.id);
  assert.equal((await vote(env, ann, answer, "up")).status, 404, "blocked author");
  assert.deepEqual((await read(env, ann, [question, answer])).votable, [question]);
});

test("banned voters stop counting and can't vote", async () => {
  const { env, ann, cat, question } = await setup();
  await vote(env, ann, question, "up");
  await vote(env, cat, question, "up");
  seedBan(env.__sqlite, cat.id);
  assert.equal((await read(env, ann, [question])).scores[question], 1);
  assert.equal((await vote(env, cat, question, "down")).status, 403);
});

test("the undo window: 0 makes votes final, an old vote can't change", async () => {
  const { env, admin, ann, cat, question, answer } = await setup();
  await vote(env, ann, question, "up");
  env.__sqlite.prepare("UPDATE post_votes SET created_at = created_at - 601 WHERE user_id = ?").run(ann.id);
  assert.equal((await vote(env, ann, question, "down")).status, 409, "past the 10 minute default");
  assert.equal((await undo(env, ann, question)).status, 409);
  assert.equal((await setting(env, admin, "post_voting_undo_vote_action_window", 0)).status, 200);
  assert.equal((await vote(env, ann, answer, "down")).status, 200);
  assert.equal((await undo(env, ann, answer)).status, 409, "0 = final at once");
  assert.equal((await read(env, cat, [answer])).scores[answer], -1);
});

test("guests read scores but can't vote", async () => {
  const { env, ann, question } = await setup();
  await vote(env, ann, question, "up");
  assert.deepEqual(await read(env, null, [question]), { scores: { [question]: 1 }, mine: {}, votable: [question], own: [], canVote: false });
  assert.ok([401, 403].includes((await vote(env, null, question, "up")).status), "signed out");
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM post_votes").get().n, 1);
});

test("bad input is a clear 400", async () => {
  const { env, ann, question } = await setup();
  assert.equal((await vote(env, ann, question, "sideways")).status, 400);
  assert.equal((await vote(env, ann, question, "__proto__")).status, 400);
  assert.equal((await call(env, `${ROUTE}?post=abc`, { method: "PUT", session: ann.session, body: { direction: "up" } })).status, 400);
  const many = Array.from({ length: MAX_VOTE_LIST + 1 }, (_, i) => i + 1).join(",");
  assert.equal((await call(env, `${ROUTE}?posts=${many}`, { session: ann.session })).status, 400);
  assert.throws(() => parseDirection("toString"));
  assert.equal(withinUndoWindow(100, 700, 10), true);
  assert.equal(withinUndoWindow(100, 701, 10), false);
  assert.equal(withinUndoWindow(100, 100, 0), false);
});

// ---- client: public/js/post-votes.js ----
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { attachPostVotes, emptyVoteState, mergeVoteState, sortRepliesByVotes } from "../public/js/post-votes.js";

const docWith = (on) => makeFakeDocument({
  querySelector: (selector) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "other, discourse-post-voting" } : null),
});
function card(doc, id) {
  const node = doc.createElement("article");
  node.dataset.postId = String(id);
  const actions = doc.createElement("div");
  actions.className = "post-actions";
  node.append(actions);
  return node;
}
const bar = (node) => node.querySelector(".post-votes");
const score = (node) => node.querySelector(".post-vote-score").textContent;
const ids = (list) => Array.from(list.children).map((node) => Number(node.dataset.postId));

test("client: mergeVoteState keeps only well-formed entries", () => {
  const state = mergeVoteState(emptyVoteState(), {
    scores: { 1: 3, 2: "x", "-4": 1 }, mine: { 1: -1, 2: 5 }, votable: [1, 0, "3"], own: [1, -2], canVote: true,
  });
  assert.deepEqual([...state.scores], [[1, 3]]);
  assert.deepEqual([...state.mine], [[1, -1]]);
  assert.deepEqual([...state.votable], [1]);
  assert.deepEqual([...state.own], [1]);
  assert.equal(state.canVote, true);
  assert.equal(mergeVoteState(emptyVoteState(), null).canVote, false);
});

test("client: bars, own posts, vote/flip/undo requests and the sort toggle", async () => {
  const doc = docWith(true);
  const root = card(doc, 1);
  const list = doc.createElement("div");
  const [a, b, c, d] = [2, 3, 4, 5].map((id) => card(doc, id));
  list.append(a, b, c, d);
  const holder = doc.createElement("main");
  holder.append(list);
  const calls = [];
  const request = async (path, init) => {
    calls.push([path, init?.method ?? "GET", init?.body]);
    if (!init) return { scores: { 1: 0, 2: 1, 3: 5, 5: 2 }, mine: { 3: 1 }, votable: [1, 2, 3, 5], own: [2], canVote: true };
    if (init.method === "DELETE") return { ok: true, score: 4, mine: 0 };
    return { ok: true, score: init.body.direction === "up" ? 1 : -1, mine: init.body.direction === "up" ? 1 : -1 };
  };
  const state = await attachPostVotes(root, list.children, list, doc, { request });
  assert.deepEqual(calls, [["/api/post-votes?posts=1,2,3,4,5", "GET", undefined]]);
  assert.equal(bar(c), null, "not votable: no bar");
  assert.equal(a.querySelectorAll("button").length, 0, "own post: score only");
  assert.equal(score(a), "1");
  const [up, down] = Array.from(root.querySelectorAll("button"));
  assert.equal(up.getAttribute("aria-pressed"), "false");
  up.listeners.click[0]();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls.at(-1), ["/api/post-votes?post=1", "PUT", { direction: "up" }]);
  assert.equal(score(root), "1");
  assert.equal(root.querySelector(".post-vote-up").getAttribute("aria-pressed"), "true");
  assert.ok(down);
  b.querySelector(".post-vote-up").listeners.click[0]();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls.at(-1), ["/api/post-votes?post=3", "DELETE", undefined], "pressing my own vote takes it back");
  assert.equal(score(b), "4");
  assert.equal(state.mine.has(3), false);
  const toggle = holder.querySelector(".post-votes-sort");
  assert.ok(toggle, "two or more votable replies: the sort toggle");
  toggle.listeners.click[0]();
  assert.deepEqual(ids(list), [3, 5, 2, 4], "by score, unvotable last");
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  toggle.listeners.click[0]();
  assert.deepEqual(ids(list), [2, 3, 4, 5], "page order back");
});

test("client: a failed vote says so; guests get scores only; off means no reads", async () => {
  const doc = docWith(true);
  const root = card(doc, 9);
  const failing = async (path, init) => {
    if (!init) return { scores: { 9: 2 }, mine: {}, votable: [9], own: [], canVote: true };
    throw new Error("409");
  };
  await attachPostVotes(root, [], null, doc, { request: failing });
  root.querySelector(".post-vote-down").listeners.click[0]();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.notEqual(root.querySelector(".post-votes-status").textContent, "");
  assert.equal(score(root), "2");
  const guest = card(doc, 9);
  await attachPostVotes(guest, [], null, doc, { request: async () => ({ scores: { 9: 2 }, votable: [9], canVote: false }) });
  assert.equal(guest.querySelectorAll("button").length, 0);
  let reads = 0;
  const counting = async () => { reads += 1; return {}; };
  assert.equal(await attachPostVotes(card(docWith(false), 1), [], null, docWith(false), { request: counting }), null);
  assert.equal(reads, 0);
  const list = doc.createElement("div");
  list.append(card(doc, 1), card(doc, 2));
  const state = mergeVoteState(emptyVoteState(), { scores: { 1: 1, 2: 1 }, votable: [1, 2] });
  sortRepliesByVotes(list, state);
  assert.deepEqual(ids(list), [1, 2], "ties keep their order");
});
