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

// scripts/demo-content.js: the demo forum's SQL seeds a fresh forum once,
// reads right through the real API, and never touches a forum in use.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyPassword } from "../api/core/passwords.js";
import { getSetting } from "../api/core/settings.js";
import { demoSql, demoStatements, FORUM_NAME, MARKER_KEY, MEMBERS, NO_PASSWORD, POLL, sqlText, THREADS, WELCOME_BODY } from "../scripts/demo-content.js";
import { createSession } from "../api/core/auth.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import worker from "../worker.js";
import { testEnv } from "./helpers/d1.js";

const D1_STATEMENT_LIMIT = 100_000;
const MONTH = 30 * 86400;
const ORIGIN = "https://forum.test";
const PEPPER = randomUUID();
const REPO = "https://github.com/Wempo-s-Silly-Projects/wempos-forum";

const count = (sqlite, sql) => (sqlite.prepare("SELECT COUNT(*) AS n FROM " + sql).get()).n;

// Every row of every table, so "changes nothing" means exactly that.
function dump(sqlite) {
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  // SQLite may note a counter of 0 for a table nothing was written to.
  const isWritten = (row) => row.seq !== 0;
  return JSON.stringify(tables.map(({ name }) => [name, sqlite.prepare(`SELECT * FROM "${name}"`).all().filter(name === "sqlite_sequence" ? isWritten : () => true)]));
}

const now = () => Math.floor(Date.now() / 1000);

function emptyForum() {
  forgetOwnerConfig();
  const env = testEnv({ PASSWORD_PEPPER: PEPPER });
  env.FORUM_DB.migrate();
  return { env, sqlite: env.FORUM_DB.database };
}

const addUser = (sqlite, name, role = "member") => Number(sqlite.prepare(
  "INSERT INTO users (username, username_key, password_salt, password_hash, role, created_at) VALUES (?, ?, 's', 'h', ?, ?)",
).run(name, name.toLowerCase(), role, now()).lastInsertRowid);

const addPost = (sqlite, authorId, visibility = "public") => sqlite.prepare(
  "INSERT INTO posts (author_id, body, visibility, created_at, last_activity_at) VALUES (?, 'a real post', ?, ?, ?)",
).run(authorId, visibility, now(), now());

async function freshForum() {
  const forum = emptyForum();
  return { ...forum, ownerId: addUser(forum.sqlite, "owner", "admin") };
}

const call = (env, path, init) => worker.fetch(new Request(ORIGIN + path, init), env, { waitUntil() {} });

// As a guest with a session, like the sign-in page.
async function send(env, path, body) {
  const { setCookie, csrfToken } = await createSession(new Request(ORIGIN), env, null);
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken, "Content-Type": "application/json" };
  return call(env, path, { method: "POST", headers, body: JSON.stringify(body) });
}

async function demoForum() {
  const forum = await freshForum();
  forum.sqlite.exec(demoSql());
  return forum;
}

async function assertUntouched(sqlite) {
  const before = dump(sqlite);
  sqlite.exec(demoSql());
  assert.equal(dump(sqlite), before);
}

test("the printed SQL is what the script exports, in small statements", () => {
  const printed = execFileSync(process.execPath, ["scripts/demo-content.js"], { encoding: "utf8", cwd: join(import.meta.dirname, "..") });
  assert.equal(printed, demoSql());
  for (const statement of demoStatements()) assert.ok(Buffer.byteLength(statement) < D1_STATEMENT_LIMIT);
});

test("sqlText survives quotes, semicolons and comments, and refuses NUL", async () => {
  const { sqlite } = await freshForum();
  const nasty = "it's '; DROP TABLE posts; -- \"ok\"\nnext line";
  assert.equal((sqlite.prepare("SELECT " + sqlText(nasty) + " AS v").get()).v, nasty);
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
  const seen = [];
  let before = null;
  do {
    const response = await call(env, "/api/posts" + (before ? "?before=" + encodeURIComponent(before) : ""));
    assert.equal(response.status, 200);
    const feed = await response.json();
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
    const feed = await (await call(env, "/api/posts?board=" + board)).json();
    assert.ok(feed.posts.length > 0 && feed.posts.every((post) => post.board === board), board);
  }
});

test("a guest reads replies, nested ones, the poll and a profile", async () => {
  const { env, sqlite } = await demoForum();
  const root = sqlite.prepare("SELECT post_id AS id FROM polls").get();
  const detail = await call(env, "/api/posts/" + root.id);
  assert.equal(detail.status, 200);
  const { poll } = await detail.json();
  assert.equal(poll.question, POLL.question);
  assert.deepEqual(poll.options.map(({ label, count: votes }) => [label, votes]), POLL.options.map(({ label, votes }) => [label, votes.length]));
  const { replies } = await (await call(env, `/api/posts/${root.id}/replies`)).json();
  assert.equal(replies.length, 3);
  const nestedParent = replies.find((reply) => reply.author.username === "sleepy_cactus") ?? assert.fail("a reply with an answer");
  const nested = await (await call(env, `/api/posts/${nestedParent.id}/replies`)).json();
  assert.deepEqual(nested.replies.map((reply) => reply.author.username), ["pixelpickle"]);
  assert.equal((await call(env, "/api/users/mossgoblin42")).status, 200);
});

test("the forum is named and sign-ups are refused", async () => {
  const { env, sqlite } = await demoForum();
  assert.equal((await (await call(env, "/api/branding")).json()).name, FORUM_NAME);
  assert.equal(await getSetting(env, "invite_only"), true);
  const response = await send(env, "/api/auth/register", {
    username: "newperson", password: "correct-horse-battery", consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 },
  });
  assert.equal(response.status, 403);
  assert.equal(count(sqlite, "users WHERE username_key = 'newperson'"), 0);
});

test("nobody can sign in as a made-up member", async () => {
  const { env, sqlite } = await demoForum();
  assert.equal(count(sqlite, `users WHERE role = 'member' AND (password_hash <> '${NO_PASSWORD}' OR password_salt <> '${NO_PASSWORD}')`), 0);
  for (const password of [NO_PASSWORD, "correct-horse-battery"]) {
    assert.equal(await verifyPassword(password, NO_PASSWORD, NO_PASSWORD, PEPPER), false);
    for (const { name } of MEMBERS) {
      const response = await send(env, "/api/auth/login", { username: name, password });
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
    addPost(sqlite, ownerId, visibility);
    await assertUntouched(sqlite);
  }
});

test("no owner yet, or a made-up name already taken: nothing happens", async () => {
  await assertUntouched(emptyForum().sqlite);
  const { sqlite } = await freshForum();
  addUser(sqlite, "MossGoblin42");
  await assertUntouched(sqlite);
});

test("a marker left running by a dead run is closed, never picked up again", async () => {
  for (const withPost of [true, false]) {
    const { sqlite, ownerId } = await freshForum();
    if (withPost) addPost(sqlite, ownerId);
    sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, 'running', 1)").run(MARKER_KEY);
    sqlite.exec(demoSql());
    assert.equal(count(sqlite, "posts"), withPost ? 1 : 0);
    assert.equal(count(sqlite, "users"), 1);
    assert.equal(count(sqlite, "site_settings"), 1);
  }
});
