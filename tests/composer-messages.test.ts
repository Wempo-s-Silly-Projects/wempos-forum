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

// Composer nudges (Discourse-parity A25): off-by-default module. Pins
// Discourse's GHSA-4fx9-5m29-83p4 (composer messages leaking posts the
// replier can't see) and GHSA-c5h6-6gg5-84fh (a composer message as XSS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { findComposerMessage } from "../api/composer-messages.ts";
import { attachComposerMessages, composerMessagesPath, createComposerMessage, messageText } from "#client/composer-messages.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "cm" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
const setSetting = (env: TestEnv, owner: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const ask = (env: TestEnv, who: Person | null, postId: number | string) =>
  call(env, "/api/composer-messages?postId=" + postId, { session: who?.session ?? null });
const post = (env: TestEnv, author: Person, parentId: number | null = null) => seedPost(env.__sqlite, { authorId: author.id, body: "hi", parentId });
const report = (env: TestEnv, postId: number, reporter: Person) => env.__sqlite
  .prepare("INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (?, ?, 'mean', 'open', 0)")
  .run(postId, reporter.id);
const find = (env: TestEnv, viewer: Person, postId: number) =>
  findComposerMessage(env, { id: viewer.id, role: "member" } as Parameters<typeof findComposerMessage>[1], postId);

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  if (on) assert.equal((await setSetting(env, owner, "composer-messages", true)).status, 200);
  return { env, owner };
}

// A post where viewer's last three replies each came right after partner's.
async function backAndForth(env: TestEnv, { people = true } = {}) {
  const author = await person(env); const viewer = await person(env); const partner = await person(env);
  const root = post(env, author);
  if (people) for (let i = 0; i < 3; i += 1) post(env, await person(env), root);
  for (let i = 0; i < 3; i += 1) { post(env, partner, root); post(env, viewer, root); }
  return { root, viewer, partner };
}

test("off by default: the endpoint 404s", async () => {
  const { env } = await setup({ on: false });
  const member = await person(env);
  assert.equal((await ask(env, member, 1)).status, 404);
});

test("guests are refused and the post id must be a positive number", async () => {
  const { env } = await setup();
  const member = await person(env);
  assert.ok([401, 403].includes((await ask(env, null, 1)).status));
  assert.equal((await ask(env, member, "abc")).status, 400);
  assert.equal((await ask(env, member, 0)).status, 400);
  const missing = await ask(env, member, 99999);
  assert.equal(missing.status, 200);
  assert.deepEqual(await missing.json(), { message: null });
});

test("no message for a post the viewer can't see, a reply, or their own post", async () => {
  const { env } = await setup();
  const banned = await person(env); const viewer = await person(env);
  const hidden = post(env, banned);
  report(env, hidden, viewer);
  seedBan(env.__sqlite, banned.id);
  assert.equal(await find(env, viewer, hidden), null);
  const root = post(env, await person(env));
  const reply = post(env, await person(env), root);
  report(env, reply, viewer);
  assert.equal(await find(env, viewer, reply), null);
  const mine = post(env, viewer);
  report(env, mine, await person(env)); report(env, mine, await person(env));
  assert.equal(await find(env, viewer, mine), null);
});

test("don't feed the trolls: your own open report, or enough reporters", async () => {
  const { env } = await setup();
  const root = post(env, await person(env));
  const viewer = await person(env);
  assert.equal(await find(env, viewer, root), null);
  report(env, root, viewer);
  assert.deepEqual(await find(env, viewer, root), { id: "dont_feed_the_trolls" });
  const other = await person(env);
  assert.equal(await find(env, other, root), null, "one reporter is under the default of 2");
  report(env, root, await person(env));
  assert.deepEqual(await find(env, other, root), { id: "dont_feed_the_trolls" });
  env.__sqlite.prepare("UPDATE reports SET status = 'dismissed'").run();
  assert.equal(await find(env, other, root), null, "only open reports count");
});

test("get a room: names the partner once, through the HTTP route too", async () => {
  const { env } = await setup();
  const { root, viewer, partner } = await backAndForth(env);
  const res = await ask(env, viewer, root);
  assert.equal(res.status, 200);
  const username = env.__sqlite.prepare("SELECT username FROM users WHERE id = ?").get(partner.id)?.username;
  assert.deepEqual(await res.json(), { message: { id: "get_a_room", username } });
  assert.equal(await find(env, viewer, root), null, "once per post");
});

test("get a room needs 5 people, a clean run, and a partner who isn't banned or blocked", async () => {
  const { env } = await setup();
  const small = await backAndForth(env, { people: false });
  assert.equal(await find(env, small.viewer, small.root), null);

  const broken = await backAndForth(env);
  post(env, await person(env), broken.root); post(env, broken.viewer, broken.root);
  assert.equal(await find(env, broken.viewer, broken.root), null, "the last reply followed someone else");

  const banned = await backAndForth(env);
  seedBan(env.__sqlite, banned.partner.id);
  assert.equal(await find(env, banned.viewer, banned.root), null);

  const blocked = await backAndForth(env);
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)").run(blocked.partner.id, blocked.viewer.id);
  assert.equal(await find(env, blocked.viewer, blocked.root), null);
});

test("dominating: a big enough share of a big enough conversation, once", async () => {
  const { env, owner } = await setup();
  assert.equal((await setSetting(env, owner, "summary_posts_required", 4)).status, 200);
  const root = post(env, await person(env));
  const viewer = await person(env);
  post(env, viewer, root);
  assert.equal(await find(env, viewer, root), null, "2 posts is under 4");
  post(env, viewer, root); post(env, await person(env), root);
  assert.deepEqual(await find(env, viewer, root), { id: "dominating_topic" });
  assert.equal(await find(env, viewer, root), null, "once per post");
  const quiet = await person(env);
  post(env, quiet, post(env, quiet));
  post(env, quiet, root);
  assert.equal(await find(env, quiet, root), null, "1 of 5 is under 40%");
});

test("new members (under educate_until_posts) skip the gentle hints but not the troll warning", async () => {
  const { env, owner } = await setup();
  assert.equal((await setSetting(env, owner, "summary_posts_required", 2)).status, 200);
  const root = post(env, await person(env));
  const newbie = await person(env);
  post(env, newbie, root);
  assert.equal(await find(env, newbie, root), null);
  report(env, root, newbie);
  assert.deepEqual(await find(env, newbie, root), { id: "dont_feed_the_trolls" });
});

test("client: text only, unknown ids paint nothing, the username stays text", () => {
  const doc = makeFakeDocument();
  assert.equal(messageText(null), "");
  assert.equal(messageText({ id: "<img src=x onerror=alert(1)>" }), "");
  assert.equal(messageText({ id: "get_a_room" }), "", "no name, no hint");
  assert.equal(createComposerMessage(doc, { id: "nope" }), null);
  const evil = "<b onclick=x>pat</b>";
  const box = createComposerMessage(doc, { id: "get_a_room", username: evil });
  assert.equal(box.getAttribute("role"), "status");
  assert.equal(box.querySelector("p").textContent, messageText({ id: "get_a_room", username: evil }));
  assert.equal(box.querySelector("b"), null);
  assert.ok(createComposerMessage(doc, { id: "dont_feed_the_trolls" }).className.includes("composer-message-urgent"));
  assert.equal(composerMessagesPath("12abc"), "/api/composer-messages?postId=NaN");
});

test("client: asks once on the first keystroke and puts the hint above the form", async () => {
  const doc = makeFakeDocument();
  const panel = doc.createElement("section");
  const form = doc.createElement("form");
  const field = doc.createElement("textarea");
  form.append(field); panel.append(form);
  const asked: string[] = [];
  const done = attachComposerMessages({ panel, postId: 7, doc, fetcher: async (path: string) => { asked.push(path); return { message: { id: "dominating_topic" } }; } });
  assert.equal(asked.length, 0, "nothing until typing starts");
  await field.fire("input"); await field.fire("input");
  await done;
  assert.deepEqual(asked, ["/api/composer-messages?postId=7"]);
  const notice = panel.querySelector(".composer-message");
  assert.ok(notice);
  await (notice.querySelector("button") ?? assert.fail("no dismiss button")).fire("click");
  assert.equal(panel.querySelector(".composer-message"), null);
});

test("client: a failed read shows nothing", async () => {
  const doc = makeFakeDocument();
  const panel = doc.createElement("section");
  const form = doc.createElement("form");
  const field = doc.createElement("textarea");
  form.append(field); panel.append(form);
  const done = attachComposerMessages({ panel, postId: 7, doc, fetcher: async () => { throw new Error("offline"); } });
  await field.fire("input");
  await done;
  assert.equal(panel.querySelector(".composer-message"), null);
});
