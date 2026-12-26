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

// scripts/demo-content.ts: the demo forum's SQL seeds a fresh forum once,
// reads right through the real API, and never touches a forum in use.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { verifyPassword } from "../api/core/passwords.ts";
import { getSetting } from "../api/core/site-settings.ts";
import { demoSql, demoStatements, FORUM_NAME, MARKER_KEY, MEMBERS, NO_PASSWORD, POLL, sqlText, THREADS, WELCOME_BODY } from "../scripts/demo-content.ts";
import { makeEnv, splitSql, TEST_PEPPER, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";

const D1_STATEMENT_LIMIT = 100_000;
const MONTH = 30 * 86400;
const REPO = "https://github.com/Wempo-s-Silly-Projects/wempos-forum";

interface ApiPost {
  id: number; body: string; board: string; createdAt: string; lastActivityAt: string; pinnedAt: string | null; likeCount: number;
  parent: { id: number } | null; author: { username: string; role: string | null };
}
interface Feed { posts: ApiPost[]; nextBefore: string | null }

const count = (sqlite: DatabaseSync, sql: string): number => (sqlite.prepare("SELECT COUNT(*) AS n FROM " + sql).get() as { n: number }).n;

// Every row of every table, so "changes nothing" means exactly that.
function dump(sqlite: DatabaseSync): string {
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[];
  return JSON.stringify(tables.map(({ name }) => [name, sqlite.prepare(`SELECT * FROM "${name}"`).all()]));
}

async function freshForum(): Promise<{ env: TestEnv; sqlite: DatabaseSync; ownerId: number }> {
  const env = makeEnv();
  const ownerId = await seedUser(env.__sqlite, { username: "owner", role: "admin" });
  return { env, sqlite: env.__sqlite, ownerId };
}

async function demoForum() {
  const forum = await freshForum();
  forum.sqlite.exec(demoSql());
  return forum;
}

async function assertUntouched(sqlite: DatabaseSync): Promise<void> {
  const before = dump(sqlite);
  sqlite.exec(demoSql());
  assert.equal(dump(sqlite), before);
}

test("the printed SQL is what the script exports, in small statements", () => {
  const printed = execFileSync(process.execPath, ["scripts/demo-content.ts"], { encoding: "utf8", cwd: join(import.meta.dirname, "..") });
  assert.equal(printed, demoSql());
  assert.deepEqual(splitSql(printed), demoStatements());
  for (const statement of demoStatements()) assert.ok(Buffer.byteLength(statement) < D1_STATEMENT_LIMIT);
});

test("sqlText survives quotes, semicolons and comments, and refuses NUL", async () => {
  const { sqlite } = await freshForum();
  const nasty = "it's '; DROP TABLE posts; -- \"ok\"\nnext line";
  assert.equal((sqlite.prepare("SELECT " + sqlText(nasty) + " AS v").get() as { v: string }).v, nasty);
  assert.throws(() => sqlText("a\0b"));
});

test("only the repo link appears in the content", () => {
  const links = demoSql().match(/(?:https?:\/\/|www\.)[^\s']+/g) ?? [];
  assert.deepEqual([...new Set(links)], [REPO]);
});

test("a fresh forum gets the members, threads, replies, likes and poll", async () => {
  const { sqlite } = await demoForum();
  assert.equal(count(sqlite, "users WHERE role = 'member'"), MEMBERS.length);
  assert.equal(count(sqlite, "posts WHERE parent_id IS NULL"), THREADS.length + 1);
  const replies = count(sqlite, "posts WHERE parent_id IS NOT NULL");
  assert.ok(replies >= 75 && replies <= 100, replies + " replies");
  assert.ok(count(sqlite, "posts c JOIN posts p ON p.id = c.parent_id WHERE p.parent_id IS NOT NULL") >= 15, "nested replies");
  const likes = THREADS.flatMap((thread) => [thread, ...thread.replies, ...thread.replies.flatMap((reply) => reply.replies)])
    .reduce((sum, post) => sum + post.likes.length, 0);
  assert.equal(count(sqlite, "reactions"), likes);
  assert.equal(count(sqlite, "poll_votes"), POLL.options.reduce((sum, option) => sum + option.votes.length, 0));
  assert.equal(count(sqlite, "pragma_foreign_key_check"), 0);
});

test("times sit in the last 30 days, in order, and the counts agree", async () => {
  const { sqlite, ownerId } = await demoForum();
  assert.equal(count(sqlite, `posts WHERE created_at < ${now() - MONTH - 60} OR created_at > unixepoch()`), 0);
  assert.equal(count(sqlite, "posts c JOIN posts p ON p.id = c.parent_id WHERE c.created_at <= p.created_at OR c.id <= p.id"), 0);
  assert.equal(count(sqlite, "posts a JOIN posts b ON b.id > a.id AND b.created_at < a.created_at WHERE a.author_id <> " + ownerId), 0, "ids follow time");
  assert.equal(count(sqlite, "posts p JOIN users u ON u.id = p.author_id WHERE p.created_at < u.created_at"), 0, "nobody posts before joining");
  assert.equal(count(sqlite, "posts c JOIN posts p ON p.id = c.parent_id WHERE c.board <> p.board"), 0);
  assert.equal(count(sqlite, "reactions r JOIN posts p ON p.id = r.post_id WHERE r.created_at < p.created_at OR r.created_at > unixepoch()"), 0);
  assert.equal(count(sqlite, "poll_votes v JOIN polls q ON q.id = v.poll_id WHERE v.voted_at < q.created_at OR v.voted_at > unixepoch()"), 0);
  const wrongActivity = "posts r WHERE r.parent_id IS NULL AND r.last_activity_at <> (SELECT MAX(x.created_at) FROM posts x " +
    "WHERE x.id = r.id OR x.parent_id = r.id OR x.parent_id IN (SELECT id FROM posts WHERE parent_id = r.id))";
  assert.equal(count(sqlite, wrongActivity), 0);
  const level = "(SELECT 1 AS lvl, c.parent_id AS root FROM posts c JOIN posts r ON r.id = c.parent_id AND r.parent_id IS NULL " +
    "UNION ALL SELECT 2, q.parent_id FROM posts c JOIN posts q ON q.id = c.parent_id WHERE q.parent_id IS NOT NULL)";
  assert.deepEqual(
    sqlite.prepare("SELECT root_id, lvl, n FROM thread_reply_totals ORDER BY root_id, lvl").all(),
    sqlite.prepare(`SELECT root AS root_id, lvl, COUNT(*) AS n FROM ${level} GROUP BY root, lvl ORDER BY root, lvl`).all(),
  );
});

test("a guest reads every thread, the pinned welcome first", async () => {
  const { env } = await demoForum();
  const seen: ApiPost[] = [];
  let before: string | null = null;
  do {
    const response = await call(env, "/api/posts" + (before ? "?before=" + encodeURIComponent(before) : ""));
    assert.equal(response.status, 200);
    const feed: Feed = await response.json<Feed>();
    seen.push(...feed.posts);
    before = feed.nextBefore;
  } while (before && seen.length < 100);
  assert.equal(seen.length, THREADS.length + 1);
  assert.equal(new Set(seen.map((post) => post.id)).size, seen.length);
  const [welcome, ...rest] = seen;
  assert.equal(welcome?.body, WELCOME_BODY);
  assert.ok(welcome?.pinnedAt);
  assert.equal(welcome.author.role, "owner");
  assert.deepEqual(rest.map((post) => post.body).sort(), THREADS.map((thread) => thread.body).sort());
  assert.ok(rest.every((post) => post.pinnedAt === null));
  for (const board of ["general", "game-dev", "showcase", "help", "suggestions", "updates"]) {
    const feed = await (await call(env, "/api/posts?board=" + board)).json<Feed>();
    assert.ok(feed.posts.length > 0 && feed.posts.every((post) => post.board === board), board);
  }
});

test("a guest reads replies, nested ones, the poll and a profile", async () => {
  const { env, sqlite } = await demoForum();
  const root = sqlite.prepare("SELECT post_id AS id FROM polls").get() as { id: number };
  const detail = await call(env, "/api/posts/" + root.id);
  assert.equal(detail.status, 200);
  const { poll } = await detail.json<{ poll: { question: string; options: { label: string; count: number }[] } }>();
  assert.equal(poll.question, POLL.question);
  assert.deepEqual(poll.options.map(({ label, count: votes }) => [label, votes]), POLL.options.map(({ label, votes }) => [label, votes.length]));
  const { replies } = await (await call(env, `/api/posts/${root.id}/replies`)).json<{ replies: ApiPost[] }>();
  assert.equal(replies.length, 3);
  const nestedParent = replies.find((reply) => reply.author.username === "sleepy_cactus") ?? assert.fail("a reply with an answer");
  const nested = await (await call(env, `/api/posts/${nestedParent.id}/replies`)).json<{ replies: ApiPost[] }>();
  assert.deepEqual(nested.replies.map((reply) => reply.author.username), ["pixelpickle"]);
  assert.equal((await call(env, "/api/users/mossgoblin42")).status, 200);
});

test("the forum is named and sign-ups are refused", async () => {
  const { env, sqlite } = await demoForum();
  assert.equal((await (await call(env, "/api/branding")).json<{ name: string }>()).name, FORUM_NAME);
  assert.equal(await getSetting(env, "invite_only"), true);
  const response = await call(env, "/api/auth/register", {
    method: "POST", session: forgeSession(sqlite, null),
    body: { username: "newperson", password: "correct-horse-battery", consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 } },
  });
  assert.equal(response.status, 403);
  assert.equal(count(sqlite, "users WHERE username_key = 'newperson'"), 0);
});

test("nobody can sign in as a made-up member", async () => {
  const { env, sqlite } = await demoForum();
  assert.equal(count(sqlite, `users WHERE role = 'member' AND (password_hash <> '${NO_PASSWORD}' OR password_salt <> '${NO_PASSWORD}')`), 0);
  for (const password of [NO_PASSWORD, "correct-horse-battery"]) {
    assert.equal(await verifyPassword(password, NO_PASSWORD, NO_PASSWORD, TEST_PEPPER), false);
    for (const { name } of MEMBERS) {
      const response = await call(env, "/api/auth/login", { method: "POST", session: forgeSession(sqlite, null), body: { username: name, password } });
      assert.equal(response.status, 401, name);
    }
  }
});

test("a second run changes nothing, even after the owner changed things", async () => {
  const { sqlite } = await demoForum();
  await assertUntouched(sqlite);
  sqlite.exec("UPDATE site_settings SET value = 'my forum' WHERE key = 'site_name'");
  sqlite.exec("UPDATE site_settings SET value = 'false' WHERE key = 'setting.invite_only'");
  await assertUntouched(sqlite);
});

test("a forum with one real post stays exactly as it was, hidden posts count too", async () => {
  for (const visibility of ["public", "hidden"]) {
    const { sqlite, ownerId } = await freshForum();
    seedPost(sqlite, { authorId: ownerId, body: "a real post", visibility });
    await assertUntouched(sqlite);
  }
});

test("no owner yet, or a made-up name already taken: nothing happens", async () => {
  await assertUntouched(makeEnv().__sqlite);
  const { sqlite } = await freshForum();
  await seedUser(sqlite, { username: "MossGoblin42" });
  await assertUntouched(sqlite);
});

test("a marker left running by a dead run is closed, never picked up again", async () => {
  for (const withPost of [true, false]) {
    const { sqlite, ownerId } = await freshForum();
    if (withPost) seedPost(sqlite, { authorId: ownerId, body: "a real post" });
    sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, 'running', 1)").run(MARKER_KEY);
    sqlite.exec(demoSql());
    assert.equal(count(sqlite, "posts"), withPost ? 1 : 0);
    assert.equal(count(sqlite, "users"), 1);
    assert.equal(count(sqlite, "site_settings"), 1);
  }
});
