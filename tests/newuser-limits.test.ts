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

// New-member limits (Discourse-parity F4, module newuser-limits): off by
// default; new members (younger than newuser_period_days) are capped on
// links, images, mentions and replies per post; edits are checked too;
// staff and older members never are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { isNewMember, mediaIn } from "../api/newuser-limits.ts";

let counter = 0;
type Who = { session: ForgedSession };
async function person(env: TestEnv, role = "member", { ageDays = 0 } = {}) {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "nu" + role.slice(0, 3) + counter, role });
  if (ageDays) env.__sqlite.prepare("UPDATE users SET created_at = created_at - ? WHERE id = ?").run(ageDays * 86400, id);
  return { id, session: forgeSession(env.__sqlite, id) };
}
const put = (env: TestEnv, owner: Who, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const post = (env: TestEnv, who: Who, body: string) => call(env, "/api/posts", { method: "POST", session: who.session, body: { body } });
const reply = (env: TestEnv, who: Who, id: number, body: string) => call(env, `/api/posts/${id}/replies`, { method: "POST", session: who.session, body: { body } });
const edit = (env: TestEnv, who: Who, id: number, body: string) => call(env, `/api/posts/${id}`, { method: "PATCH", session: who.session, body: { body } });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  if (on) assert.equal((await put(env, owner, "newuser-limits", true)).status, 200);
  return { env, owner };
}
const codeOf = async (res: Response) => ((await res.json()) as { code?: string }).code;
const LINKS3 = "see https://a.example/1 https://b.example/2 https://c.example/3";

test("isNewMember and mediaIn", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  assert.equal(isNewMember({ id: 1, role: "member", joinedAt: "2026-12-17T00:00:00Z" }, 1, now), true);
  assert.equal(isNewMember({ id: 1, role: "member", joinedAt: "2026-12-15T00:00:00Z" }, 1, now), false);
  assert.equal(isNewMember({ id: 1, role: "admin", joinedAt: "2026-12-17T00:00:00Z" }, 1, now), false, "staff never new");
  assert.equal(isNewMember({ id: 1, role: "member", joinedAt: "2026-12-17T00:00:00Z" }, 0, now), false, "0 days = nobody");
  assert.equal(isNewMember({ id: 1, role: "member", joinedAt: null }, 1, now), false);
  assert.equal(mediaIn("![a](x) text ![](y) [not](z)"), 2);
});

test("off by default: a brand-new member posts three links fine", async () => {
  const { env } = await setup({ on: false });
  const fresh = await person(env);
  assert.equal((await post(env, fresh, LINKS3)).status, 201);
});

test("links, images and mentions are capped for new members only", async () => {
  const { env, owner } = await setup();
  const fresh = await person(env);
  let res = await post(env, fresh, LINKS3);
  assert.equal(res.status, 400);
  assert.equal(await codeOf(res), "newuser_too_many_links");
  assert.equal((await post(env, fresh, "two https://a.example/1 https://b.example/2")).status, 201);
  res = await post(env, fresh, "![a](https://a.example/a.png) ![b](https://a.example/b.png)");
  assert.equal(await codeOf(res), "newuser_too_much_media");
  res = await post(env, fresh, "hi @ann @bob @cy");
  assert.equal(await codeOf(res), "newuser_too_many_mentions");
  // An older member and staff aren't limited.
  const old = await person(env, "member", { ageDays: 5 });
  assert.equal((await post(env, old, LINKS3)).status, 201);
  assert.equal((await post(env, owner, LINKS3)).status, 201);
  // Raising the setting lifts the cap.
  assert.equal((await put(env, owner, "newuser_max_links", 5)).status, 200);
  assert.equal((await post(env, fresh, LINKS3)).status, 201);
  // newuser_period_days 0: nobody counts as new.
  assert.equal((await put(env, owner, "newuser_max_links", 0)).status, 200);
  assert.equal((await put(env, owner, "newuser_period_days", 0)).status, 200);
  assert.equal((await post(env, fresh, LINKS3)).status, 201);
});

test("an edit can't sneak the links in afterwards", async () => {
  const { env } = await setup();
  const fresh = await person(env);
  const created = await post(env, fresh, "clean text");
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: number };
  const res = await edit(env, fresh, id, LINKS3);
  assert.equal(res.status, 400);
  assert.equal(await codeOf(res), "newuser_too_many_links");
  assert.equal(env.__sqlite.prepare("SELECT body FROM posts WHERE id = ?").get(id)?.body, "clean text");
});

test("replies per post: counted across the whole conversation, other posts unaffected", async () => {
  const { env, owner } = await setup();
  assert.equal((await put(env, owner, "newuser_max_replies_per_topic", 2)).status, 200);
  const host = await person(env, "member", { ageDays: 9 });
  const root = seedPost(env.__sqlite, { authorId: host.id, body: "root" });
  const other = seedPost(env.__sqlite, { authorId: host.id, body: "other root" });
  const fresh = await person(env);
  const first = await reply(env, fresh, root, "one");
  assert.equal(first.status, 201);
  const hostReply = seedPost(env.__sqlite, { authorId: host.id, body: "level 1", parentId: root });
  assert.equal((await reply(env, fresh, hostReply, "two, nested")).status, 201);
  const res = await reply(env, fresh, root, "three");
  assert.equal(res.status, 400);
  assert.equal(await codeOf(res), "newuser_reply_limit");
  assert.equal((await reply(env, fresh, other, "fine elsewhere")).status, 201);
});
