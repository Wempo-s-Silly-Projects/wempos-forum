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

// Unlist (Discourse-parity A2): staff-only, roots only, off by default. An
// unlisted post leaves every list members, guests and robots read, while its
// link keeps working. Pins Discourse's GHSA-qf99-xpx6-hgxp (any signed-in
// user could unlist) and GHSA-h2q4-93mj-v5xr (hidden topics leaking through
// RSS / metadata).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { UNLISTED_PREFIX } from "../api/core/unlisted.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "ul" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

type Person = Awaited<ReturnType<typeof person>>;
interface Row { id: number }
interface Listing { posts: Row[]; replies?: Row[]; threads: Row[] }
const toggleModule = async (env: TestEnv, owner: Person, value: boolean) => {
  const saved = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "unlist", value } });
  assert.equal(saved.status, 200);
};

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const member = await person(env);
  if (on) await toggleModule(env, owner, true);
  const hidden = seedPost(env.__sqlite, { authorId: member.id, body: "zebra secret plans" });
  const shown = seedPost(env.__sqlite, { authorId: member.id, body: "zebra open plans" });
  const reply = seedPost(env.__sqlite, { authorId: member.id, body: "zebra reply inside", parentId: hidden });
  return { env, owner, staff, member, hidden, shown, reply };
}

const unlist = (env: TestEnv, who: Person | null, id: number, method = "PUT") =>
  call(env, "/api/admin/threads/" + id + "/unlist", { method, session: who?.session ?? null });
const stored = (env: TestEnv, id: number) => env.__sqlite.prepare("SELECT 1 AS x FROM site_settings WHERE key = ?").get(UNLISTED_PREFIX + id) ?? null;
const feedIds = async (env: TestEnv, who: Person | null, query = "") =>
  (((await (await call(env, "/api/posts" + query, { session: who?.session ?? null })).json()) as Listing).posts || []).map((p) => p.id);

test("module off by default: the unlist route 404s and nothing is stored", async () => {
  const { env, staff, hidden } = await setup({ on: false });
  assert.equal((await unlist(env, staff, hidden)).status, 404);
  assert.equal(stored(env, hidden), null);
});

test("only staff unlist (GHSA-qf99): members, guests and banned staff are refused", async () => {
  const { env, staff, member, hidden } = await setup();
  assert.equal((await unlist(env, member, hidden)).status, 403);
  assert.ok([401, 403].includes((await unlist(env, null, hidden)).status), "guest refused");
  const banned = await person(env, "moderator");
  seedBan(env.__sqlite, banned.id);
  assert.notEqual((await unlist(env, banned, hidden)).status, 200);
  assert.equal(stored(env, hidden), null);
  assert.equal((await unlist(env, staff, hidden)).status, 200);
  assert.ok(stored(env, hidden));
});

test("roots only, and a missing post is a 404", async () => {
  const { env, staff, reply } = await setup();
  assert.equal((await unlist(env, staff, reply)).status, 400);
  assert.equal((await unlist(env, staff, 999999)).status, 404);
});

test("an unlisted post leaves the feed for members and guests, but staff still see it", async () => {
  const { env, staff, member, hidden, shown } = await setup();
  assert.ok((await feedIds(env, member)).includes(hidden));
  await unlist(env, staff, hidden);
  for (const who of [member, null]) {
    const ids = await feedIds(env, who);
    assert.ok(!ids.includes(hidden), "hidden from the feed");
    assert.ok(ids.includes(shown), "others stay");
    assert.ok(!(await feedIds(env, who, "?sort=new")).includes(hidden), "hidden from sort=new");
  }
  assert.ok((await feedIds(env, staff)).includes(hidden), "staff still see it");
});

test("the link still works and carries the flag", async () => {
  const { env, staff, member, hidden } = await setup();
  await unlist(env, staff, hidden);
  const read = await call(env, "/api/posts/" + hidden, { session: member.session });
  assert.equal(read.status, 200);
  const body = (await read.json()) as Record<string, unknown> & { post?: Record<string, unknown> };
  const post = body.post ?? body;
  assert.equal(post.id, hidden);
  assert.equal(post.unlisted, true);
});

test("search, profile and tag listings drop it", async () => {
  const { env, staff, member, hidden, shown, reply } = await setup();
  const before = (await (await call(env, "/api/search?q=zebra&in=replies", { session: member.session })).json()) as Listing;
  assert.ok((before.replies || []).some((r) => r.id === reply), "sanity: the reply is searchable while listed");
  const db = env.__sqlite;
  const tagId = Number(db.prepare("INSERT INTO forum_tags (slug, label, created_by, created_at) VALUES ('zz', 'ZZ', ?, 1)")
    .run(staff.id).lastInsertRowid);
  for (const id of [hidden, shown]) db.prepare("INSERT INTO thread_tags (post_id, tag_id) VALUES (?, ?)").run(id, tagId);
  await unlist(env, staff, hidden);
  const search = (await (await call(env, "/api/search?q=zebra&in=replies", { session: member.session })).json()) as Listing;
  assert.ok(!search.posts.map((p) => p.id).includes(hidden), "search posts");
  assert.ok(search.posts.map((p) => p.id).includes(shown));
  assert.ok(!(search.replies || []).some((r) => r.id === reply), "replies under it");
  const profile = (await (await call(env, "/api/users/" + member.id + "/threads", { session: null })).json()) as Listing;
  assert.ok(!profile.threads.map((p) => p.id).includes(hidden), "profile");
  const tag = (await (await call(env, "/api/tags/zz/posts")).json()) as Listing;
  const tagIds = (tag.threads || tag.posts || []).map((p) => p.id);
  assert.ok(!tagIds.includes(hidden) && tagIds.includes(shown), "tag listing");
});

test("RSS, sitemap and MCP never name it (GHSA-h2q4)", async () => {
  const { env, staff, hidden, shown } = await setup();
  await unlist(env, staff, hidden);
  const rss = await (await call(env, "/feed.xml")).text();
  assert.ok(!rss.includes("/posts/" + hidden + "<") && !rss.includes("/posts/" + hidden + "\""), "rss");
  assert.ok(rss.includes("/posts/" + shown));
  const sitemap = await (await call(env, "/sitemap.xml")).text();
  assert.ok(!sitemap.includes("/posts/" + hidden + "<"), "sitemap");
  assert.ok(sitemap.includes("/posts/" + shown + "<"));
  const mcp = await call(env, "/mcp", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "recent_posts", arguments: {} } },
  });
  const reply = (await mcp.json()) as { result: { content: { text: string }[] } };
  const rows = JSON.parse(String(reply.result.content[0]?.text)) as Row[];
  assert.ok(!rows.some((r) => r.id === hidden), "mcp");
  assert.ok(rows.some((r) => r.id === shown));
});

test("relist puts it back; turning the module off relists everything", async () => {
  const { env, owner, staff, member, hidden, shown } = await setup();
  await unlist(env, staff, hidden);
  await unlist(env, staff, shown);
  assert.equal((await unlist(env, staff, hidden, "DELETE")).status, 200);
  assert.equal(stored(env, hidden), null);
  assert.ok((await feedIds(env, member)).includes(hidden));
  assert.ok(!(await feedIds(env, member)).includes(shown));
  await toggleModule(env, owner, false);
  assert.ok((await feedIds(env, member)).includes(shown), "module off = listed");
});
