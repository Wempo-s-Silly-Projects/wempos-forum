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

// Post notices (Discourse-parity A9): off-by-default module; automatic
// new_user / returning_user notices for signed-in non-authors while the post
// is young; custom notices from staff for everyone; plain text only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { cleanNoticeText, noticeFor, recordAutoNotice } from "../api/post-notices.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { createPostNotice, createPostNoticeButton, planNoticeEdit } from "#client/post-notices.js";

const DAY = 86400;
let counter = 0;
interface Person { id: number; session: ForgedSession }
interface PostDetail { notice?: unknown; replies?: { id: unknown; notice?: unknown }[] }
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "pn" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ageDays = (env: TestEnv, postId: number, days: number) => env.__sqlite
  .prepare("UPDATE posts SET created_at = created_at - ? WHERE id = ?").run(Math.round(days * DAY), postId);
const noticeRow = (env: TestEnv, postId: number) => env.__sqlite
  .prepare("SELECT value FROM site_settings WHERE key = ?").get("post_notice." + postId);
const noticeValue = (env: TestEnv, postId: number) => String(noticeRow(env, postId)?.value);
const notePath = (postId: number | string) => "/api/admin/post-notices/" + postId;

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "post-notices", value: true } });
    assert.equal(res.status, 200);
  }
  return { env, owner };
}
async function detail(env: TestEnv, postId: number, who: Person | null = null): Promise<PostDetail> {
  const res = await call(env, "/api/posts/" + postId, who ? { session: who.session } : {});
  assert.equal(res.status, 200);
  return (await res.json()) as PostDetail;
}

test("noticeFor: custom always shows; automatic only to signed-in non-authors on young posts", () => {
  const now = 1_000_000_000;
  const post = { author: { id: 7 }, createdAt: new Date((now - DAY) * 1000).toISOString() };
  const viewer = { id: 8 };
  assert.deepEqual(noticeFor({ type: "custom", text: "hi" }, post, null, now, 14), { type: "custom", text: "hi" });
  assert.deepEqual(noticeFor({ type: "new_user" }, post, viewer, now, 14), { type: "new_user" });
  assert.equal(noticeFor({ type: "new_user" }, post, null, now, 14), null);
  assert.equal(noticeFor({ type: "new_user" }, post, { id: 7 }, now, 14), null);
  assert.equal(noticeFor({ type: "new_user" }, post, viewer, now + 20 * DAY, 14), null);
  const back = noticeFor({ type: "returning_user", lastPostedAt: now - 200 * DAY }, post, viewer, now, 14) ?? assert.fail("no notice");
  assert.equal(back.type, "returning_user");
  assert.equal(back.lastPostedAt, new Date((now - 200 * DAY) * 1000).toISOString());
  assert.equal(noticeFor(null, post, viewer, now, 14), null);
});

test("cleanNoticeText trims, flattens control characters and caps the length", () => {
  assert.equal(cleanNoticeText("  hello\n\tthere  "), "hello there");
  assert.throws(() => cleanNoticeText("   "), /write something/);
  assert.throws(() => cleanNoticeText(42), /write something/);
  assert.throws(() => cleanNoticeText("x".repeat(401)), /under 400/);
});

test("off by default: no notices are written and the admin route 404s", async () => {
  const { env, owner } = await setup({ on: false });
  const member = await person(env);
  const postId = seedPost(env.__sqlite, { authorId: member.id, body: "first!" });
  assert.equal(await recordAutoNotice(env, { postId, authorId: member.id }), null);
  assert.equal(noticeRow(env, postId), undefined);
  const res = await call(env, notePath(postId), { method: "PUT", session: owner.session, body: { text: "hey" } });
  assert.equal(res.status, 404);
});

test("first post gets new_user; a quick second post gets nothing; a post after a long gap gets returning_user", async () => {
  const { env } = await setup();
  const member = await person(env);
  const first = seedPost(env.__sqlite, { authorId: member.id, body: "first!" });
  assert.equal(await recordAutoNotice(env, { postId: first, authorId: member.id }), "new_user");
  assert.equal(JSON.parse(noticeValue(env, first)).type, "new_user");
  const second = seedPost(env.__sqlite, { authorId: member.id, body: "again" });
  assert.equal(await recordAutoNotice(env, { postId: second, authorId: member.id }), null);
  ageDays(env, first, 200);
  ageDays(env, second, 150);
  const third = seedPost(env.__sqlite, { authorId: member.id, body: "i'm back" });
  assert.equal(await recordAutoNotice(env, { postId: third, authorId: member.id }), "returning_user");
  const data = JSON.parse(noticeValue(env, third));
  assert.equal(data.type, "returning_user");
  assert.ok(Number(data.lastPostedAt) > 0);
});

test("returning_users_days 0 turns welcome-back notices off, and a notice is never overwritten", async () => {
  const { env, owner } = await setup();
  const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "returning_users_days", value: 0 } });
  assert.equal(res.status, 200);
  const member = await person(env);
  const old = seedPost(env.__sqlite, { authorId: member.id, body: "long ago" });
  ageDays(env, old, 400);
  const now = seedPost(env.__sqlite, { authorId: member.id, body: "back" });
  assert.equal(await recordAutoNotice(env, { postId: now, authorId: member.id }), null);
  const lone = await person(env);
  const firstPost = seedPost(env.__sqlite, { authorId: lone.id, body: "hello" });
  await call(env, notePath(firstPost), { method: "PUT", session: owner.session, body: { text: "pinned note" } });
  await recordAutoNotice(env, { postId: firstPost, authorId: lone.id });
  assert.equal(JSON.parse(noticeValue(env, firstPost)).type, "custom");
});

test("post page: other members see the automatic notice; the author, guests and old posts don't", async () => {
  const { env } = await setup();
  const author = await person(env);
  const reader = await person(env);
  const postId = seedPost(env.__sqlite, { authorId: author.id, body: "first!" });
  await recordAutoNotice(env, { postId, authorId: author.id });
  assert.deepEqual((await detail(env, postId, reader)).notice, { type: "new_user" });
  assert.equal((await detail(env, postId, author)).notice, undefined);
  assert.equal((await detail(env, postId)).notice, undefined);
  ageDays(env, postId, 15);
  assert.equal((await detail(env, postId, reader)).notice, undefined);
});

test("replies carry notices too", async () => {
  const { env } = await setup();
  const starter = await person(env);
  const replier = await person(env);
  const root = seedPost(env.__sqlite, { authorId: starter.id, body: "topic" });
  const reply = seedPost(env.__sqlite, { authorId: replier.id, body: "my first words", parentId: root });
  await recordAutoNotice(env, { postId: reply, authorId: replier.id });
  const post = await detail(env, root, starter);
  const found = (post.replies || []).find((item) => Number(item.id) === reply);
  assert.ok(found, "reply in payload");
  assert.deepEqual(found.notice, { type: "new_user" });
});

test("custom notices: staff only, shown to everyone, removable, plain text", async () => {
  const { env, owner } = await setup();
  const member = await person(env);
  const postId = seedPost(env.__sqlite, { authorId: member.id, body: "hello" });
  assert.equal((await call(env, notePath(postId), { method: "PUT", session: member.session, body: { text: "mine" } })).status, 403);
  assert.equal((await call(env, notePath(postId), { method: "PUT", session: owner.session, body: { text: "  " } })).status, 400);
  assert.equal((await call(env, notePath(999999), { method: "PUT", session: owner.session, body: { text: "x" } })).status, 404);
  const put = await call(env, notePath(postId), { method: "PUT", session: owner.session, body: { text: "<b>be nice</b>" } });
  assert.equal(put.status, 200);
  assert.deepEqual((await detail(env, postId)).notice, { type: "custom", text: "<b>be nice</b>" });
  assert.deepEqual((await detail(env, postId, member)).notice, { type: "custom", text: "<b>be nice</b>" });
  assert.equal((await call(env, notePath(postId), { method: "DELETE", session: owner.session })).status, 200);
  assert.equal((await detail(env, postId)).notice, undefined);
});

test("client: notices are painted as text, and the staff prompt plan reads cancel/clear/save", () => {
  const document = makeFakeDocument();
  const custom = createPostNotice(document, { id: 3, author: { username: "kit" }, notice: { type: "custom", text: "<i>hi</i>" } });
  assert.equal(custom.textContent, "<i>hi</i>");
  assert.equal(custom.getAttribute("role"), "note");
  assert.ok(custom.className.includes("post-notice-custom"));
  assert.ok(createPostNotice(document, { id: 3, author: { username: "kit" }, notice: { type: "new_user" } }));
  assert.equal(createPostNotice(document, { id: 3, notice: { type: "weird" } }), null);
  assert.equal(createPostNotice(document, { id: 3 }), null);
  const button = createPostNoticeButton(document, { id: 9, notice: { type: "custom", text: "old" } });
  assert.equal(button.dataset.action, "post-notice-edit");
  assert.equal(button.dataset.postId, "9");
  assert.equal(button.dataset.noticeText, "old");
  assert.equal(planNoticeEdit("old", null), null);
  assert.equal(planNoticeEdit("old", " old "), null);
  assert.equal(planNoticeEdit("old", ""), "");
  assert.equal(planNoticeEdit("", " new one "), "new one");
});

test("end to end: a member's first real post gets its new_user notice", async () => {
  const { env } = await setup();
  const member = await person(env);
  const res = await call(env, "/api/posts", { method: "POST", session: member.session, body: { body: "hi everyone!", board: "general" } });
  assert.equal(res.status, 201);
  const { id } = (await res.json()) as { id: number };
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(JSON.parse(noticeValue(env, Number(id))).type, "new_user");
});
