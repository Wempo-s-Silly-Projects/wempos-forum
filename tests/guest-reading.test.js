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

// Somebody who only reads writes no row, and what is counted along the way
// still arrives. The free plan allows 100,000 written rows a day.
import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../worker.js";
import { createSession, readSession } from "../api/core/auth.js";
import { hashPassword } from "../api/core/passwords.js";
import { addCount, flushCounts, MAX_KEYS_PER_KIND, maybeFlushCounts, pendingCount, pendingKeys, resetCounts, RETRY_AFTER_MS } from "../api/core/write-behind.js";
import { runScheduledJobs } from "../api/scheduled.js";
import { ANN, BOB, NOW, forum } from "./helpers/forum.js";

const ORIGIN = "https://forum.test";
const LONG_AGO = 31 * 86_400;
const PASSWORD = "correct horse battery staple";
const PEPPER = "pepper ".repeat(6);
const guestCookie = (madeAt, letter) => "__Host-wempo_session=g" + madeAt.toString(36).padStart(7, "0") + letter.repeat(40);

/** A forum with a usable pepper, where Ann has a password, and a browser with one cookie. */
async function guestForum(pepper = PEPPER) {
  resetCounts();
  const small = await forum();
  small.env.PASSWORD_PEPPER = pepper;
  if (pepper === PEPPER) {
    const { salt, hash } = await hashPassword(PASSWORD, pepper);
    small.run("UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?", salt, hash, ANN);
  }
  const visit = async (path, { cookie = "", csrf, body } = {}) => {
    const later = [];
    const reply = await worker.fetch(new Request(ORIGIN + path, {
      method: body ? "POST" : "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 Firefox/140.0", Cookie: cookie, Origin: ORIGIN, "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      body: body && JSON.stringify(body),
    }), small.env, { waitUntil: (task) => later.push(task) });
    const text = await reply.text();
    await Promise.all(later);
    return {
      status: reply.status, cookie: reply.headers.get("Set-Cookie")?.split(";")[0] ?? null,
      body: reply.headers.get("Content-Type")?.includes("json") ? JSON.parse(text) : text,
    };
  };
  const signIn = (cookie, csrf) => visit("/api/auth/login", { cookie, csrf, body: { username: "Ann", password: PASSWORD } });
  const written = () => small.run("SELECT total_changes() AS n")[0].n;
  return { ...small, visit, signIn, written };
}

test("a guest who only reads writes no row", async () => {
  const { visit, post, written } = await guestForum();
  post(1, ANN);
  post(2, BOB, { parent: 1 });
  const before = written();
  const first = await visit("/api/session");
  assert.match(first.cookie, /^__Host-wempo_session=g[0-9a-z]{7}[A-Za-z0-9_-]{40}$/);
  const again = await visit("/api/session", { cookie: first.cookie });
  assert.deepEqual([again.body.csrfToken, again.cookie], [first.body.csrfToken, null]);
  for (const path of ["/api/posts", "/api/posts?board=general", "/api/posts/1", "/api/posts/1", "/api/search?q=post", "/api/version", "/api/profiles/Ann"]) {
    assert.ok((await visit(path, { cookie: first.cookie })).status < 500, path);
  }
  const vitals = await visit("/api/vitals", { cookie: first.cookie, body: { route: "post", metrics: { LCP: 1200, CLS: 0.02 } } });
  assert.equal(vitals.status, 204);
  assert.equal(written() - before, 0);
  assert.equal(pendingCount("view:1"), 2, "held, not dropped");
});

test("views show at once and are saved together", async () => {
  const { env, visit, post, run } = await guestForum();
  post(1, ANN);
  const views = async () => (await visit("/api/posts/1")).body.viewCount;
  const stored = () => run("SELECT view_count AS n FROM posts WHERE id = 1")[0].n;
  assert.deepEqual([await views(), await views(), stored()], [1, 2, 0]);
  assert.equal(await flushCounts(env), 1);
  assert.deepEqual([stored(), pendingKeys(), await views()], [2, 0, 3]);
  await runScheduledJobs("* * * * *", env, () => new Response("{}"));
  assert.equal(stored(), 3, "the minute cron saves what is left");
});

test("a guest cookie signs in once", async () => {
  const { visit, signIn, run } = await guestForum();
  const { cookie, body: { csrfToken } } = await visit("/api/session");
  assert.equal((await signIn(cookie, "0".repeat(40))).status, 403);
  const signedIn = await signIn(cookie, csrfToken);
  assert.equal(signedIn.status, 200);
  assert.equal((await visit("/api/session", { cookie: signedIn.cookie })).body.user.username, "Ann");
  assert.equal((await signIn(cookie, csrfToken)).status, 401);
  const members = run("SELECT COUNT(*) AS n FROM users")[0].n;
  const made = await visit("/api/auth/register", { cookie, csrf: csrfToken, body: { username: "mallory", password: PASSWORD } });
  assert.deepEqual([made.status, run("SELECT COUNT(*) AS n FROM users")[0].n], [401, members]);
});

test("two sign-ins racing on one guest cookie: the second gets a 409", async () => {
  const { env, visit, run } = await guestForum();
  const { cookie } = await visit("/api/session");
  const request = new Request(ORIGIN, { headers: { Cookie: cookie } });
  const guest = await readSession(request, env);
  assert.ok(await createSession(request, env, ANN, guest.tokenHash, true));
  await assert.rejects(createSession(request, env, ANN, guest.tokenHash, true), { status: 409 });
  await assert.rejects(createSession(new Request(ORIGIN, { headers: { Cookie: guestCookie(NOW, "C") } }), env, ANN, guest.tokenHash), { status: 401 });
  assert.equal(run("SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?", guest.tokenHash)[0].n, 0, "the marker can't be read as a session");
});

test("a banned member's try doesn't use the guest cookie up", async () => {
  const { env, visit, run } = await guestForum();
  const { cookie } = await visit("/api/session");
  const request = new Request(ORIGIN, { headers: { Cookie: cookie } });
  const guest = await readSession(request, env);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, ?)", ANN, NOW);
  assert.equal(await createSession(request, env, ANN, guest.tokenHash, true), null);
  assert.ok(await createSession(request, env, BOB, guest.tokenHash, true));
});

test("made-up, old and future guest cookies are worth nothing", async () => {
  const { env, visit, signIn } = await guestForum();
  assert.equal((await signIn(guestCookie(NOW, "A"), "0".repeat(40))).status, 403);
  for (const madeAt of [NOW - LONG_AGO, NOW + 3600]) {
    const cookie = guestCookie(madeAt, "B");
    assert.equal(await readSession(new Request(ORIGIN, { headers: { Cookie: cookie } }), env), null);
    assert.ok((await visit("/api/session", { cookie })).cookie, "a new one instead");
  }
});

test("without a usable pepper guests keep stored sessions", async () => {
  const { visit, run } = await guestForum("short");
  const before = run("SELECT COUNT(*) AS n FROM sessions")[0].n;
  assert.match((await visit("/api/session")).cookie, /^__Host-wempo_session=[A-Za-z0-9_-]{43}$/);
  assert.equal(run("SELECT COUNT(*) AS n FROM sessions")[0].n, before + 1);
});

const quietly = async (work) => {
  const { error } = console;
  console.error = () => {};
  try { return await work(); } finally { console.error = error; }
};
const statement = (database) => database.prepare("x");
const databaseWith = (batch) => ({ FORUM_DB: { prepare: () => ({}), batch } });

test("a save that never answers holds nothing up, and a broken table only its own counts", async () => {
  resetCounts();
  addCount("view:1", statement);
  void flushCounts(databaseWith(() => new Promise(() => {})));
  addCount("view:1", statement);
  addCount("page:1", (database) => database.prepare("broken"));
  const env = { FORUM_DB: { prepare: (sql) => sql, batch: async ([sql]) => { if (sql === "broken") throw new Error("no table"); } } };
  assert.equal(await quietly(() => flushCounts(env)), 1);
  assert.deepEqual([pendingCount("view:1"), pendingCount("page:1")], [0, 1]);
  resetCounts();
});

test("a table that can't be written is tried once a minute and leaves room for the others", async () => {
  resetCounts();
  let tries = 0;
  const env = databaseWith(async () => { tries += 1; throw new Error("no table"); });
  for (let i = 0; i < MAX_KEYS_PER_KIND * 2; i += 1) addCount("referrer:" + i, statement);
  assert.equal(pendingKeys(), MAX_KEYS_PER_KIND);
  await quietly(async () => {
    const flush = async (now) => {
      const later = [];
      maybeFlushCounts(env, { waitUntil: (task) => later.push(task) }, now);
      await Promise.all(later);
    };
    const now = Date.now();
    for (const at of [now, now + 1, now + 2]) await flush(at);
    assert.equal(tries, 1);
    await flush(now + RETRY_AFTER_MS + 1);
    assert.equal(tries, 2);
  });
  addCount("view:1", statement);
  assert.equal(pendingKeys(), MAX_KEYS_PER_KIND + 1);
  resetCounts();
});
