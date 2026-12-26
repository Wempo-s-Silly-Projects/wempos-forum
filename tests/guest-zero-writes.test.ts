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

// A guest who only reads writes no database row (cost work 2026-12-26).
// The free plan allows 100,000 rows written a day; a new visitor used to
// write a sessions row, every thread view a view_count bump, every page view
// a page_view_counts row, every vitals beacon several web_vitals_daily rows.
// This suite walks a guest through the read paths and fails if SQLite's
// total_changes() moves, then checks the counts still arrive, one batch per kind
// and a guest can still sign in (once) from the stateless guest cookie.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, makeRequest, seedPost, seedUser } from "./helpers/seed.ts";
import { createSession, readSession } from "../api/core/auth.ts";
import { addCount, FLUSH_AT_KEYS, flushCounts, MAX_KEYS_PER_KIND, maybeFlushCounts, pendingKeys, resetCounts, RETRY_AFTER_MS } from "../api/core/write-behind.ts";

const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const changes = (env: TestEnv): number =>
  Number((env.__sqlite.prepare("SELECT total_changes() AS n").get() as { n: number }).n);

async function world() {
  resetCounts();
  const env = makeEnv({ ANALYTICS_ENABLED: "true" });
  const alice = await seedUser(env.__sqlite, { username: "alice", password: "correct horse battery staple" });
  const root = seedPost(env.__sqlite, { authorId: alice, body: "a thread about textures\nwith a body" });
  seedPost(env.__sqlite, { authorId: alice, body: "a reply", parentId: root });
  return { env, alice, root };
}

// Runs one request the way the Worker runtime does, waitUntil work included.
async function visit(env: TestEnv, request: Request): Promise<Response> {
  const later: Promise<unknown>[] = [];
  const response = await worker.fetch(request, env, { waitUntil: (task: Promise<unknown>) => { later.push(task); } } as unknown as ExecutionContext);
  await response.clone().arrayBuffer();
  await Promise.allSettled(later);
  return response;
}

const get = (path: string, cookie: string | null, headers: Record<string, string> = {}) =>
  new Request("https://wempos-forum.com" + path, {
    headers: { "User-Agent": BROWSER, ...(cookie ? { Cookie: cookie } : {}), ...headers },
  });

test("a guest who only reads writes no row: session, lists, threads, profile, search, page view, vitals", async () => {
  const { env, root } = await world();
  const before = changes(env);
  const session = await visit(env, get("/api/session", null));
  assert.equal(session.status, 200);
  const cookie = (session.headers.get("Set-Cookie") || "").split(";")[0] || "";
  assert.match(cookie, /^__Host-wempo_session=g/, "a new visitor gets a stateless guest cookie");
  const { csrfToken } = await session.json<{ csrfToken: string }>();
  assert.ok(csrfToken, "and a CSRF token for signing in");

  const again = await visit(env, get("/api/session", cookie));
  assert.equal((await again.json<{ csrfToken: string }>()).csrfToken, csrfToken, "the same guest keeps the same token");
  assert.equal(again.headers.get("Set-Cookie"), null);

  for (const path of ["/api/posts", "/api/posts?board=general", `/api/posts/${root}`, `/api/posts/${root}`,
    "/api/presence", "/api/search?q=texture", "/api/tags", "/api/users/alice", "/api/version"]) {
    const response = await visit(env, get(path, cookie));
    assert.ok(response.status < 500, path + " answered " + response.status);
  }
  const page = await visit(env, get(`/posts/${root}`, cookie, { Accept: "text/html" }));
  assert.equal(page.status, 200);
  const vitals = await visit(env, new Request("https://wempos-forum.com/api/vitals", {
    method: "POST",
    headers: { "User-Agent": BROWSER, Cookie: cookie, Origin: "https://wempos-forum.com", "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify({ route: "post", metrics: { LCP: 1200, CLS: 0.02 } }),
  }));
  assert.equal(vitals.status, 204);

  assert.equal(changes(env) - before, 0, "a reading guest wrote rows");
  assert.ok(pendingKeys() > 0, "the counts are held, not dropped");
  resetCounts();
});

test("held counts land one batch per kind: views, page views and vitals, with the views shown at once", async () => {
  const { env, root } = await world();
  const views = async () => (await (await visit(env, get(`/api/posts/${root}`, null))).json<{ viewCount: number }>()).viewCount;
  assert.equal(await views(), 1);
  assert.equal(await views(), 2, "this isolate shows the views it holds");
  await visit(env, get(`/posts/${root}`, null, { Accept: "text/html" }));
  await visit(env, new Request("https://wempos-forum.com/api/vitals", {
    method: "POST",
    headers: { "User-Agent": BROWSER, Origin: "https://wempos-forum.com", "Content-Type": "application/json" },
    body: JSON.stringify({ route: "post", metrics: { LCP: 1200 } }),
  }));
  const batches: number[] = [];
  const real = env.FORUM_DB;
  const counting = new Proxy(real, {
    get(target, key) {
      if (key === "batch") return (statements: unknown[]) => { batches.push(statements.length); return target.batch(statements as never); };
      const value = Reflect.get(target, key) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  assert.equal(await flushCounts({ ...env, FORUM_DB: counting }), 3);
  assert.deepEqual(batches, [1, 1, 1], "one batch per kind of count");
  const sqlite = env.__sqlite;
  assert.equal((sqlite.prepare("SELECT view_count AS n FROM posts WHERE id = ?").get(root) as { n: number }).n, 2);
  assert.equal((sqlite.prepare("SELECT SUM(views) AS n FROM page_view_counts").get() as { n: number }).n, 1);
  assert.equal((sqlite.prepare("SELECT SUM(count) AS n FROM web_vitals_daily").get() as { n: number }).n, 1);
  assert.equal(await views(), 3, "the count carries on from the stored total");
  resetCounts();
});

test("a stateless guest signs in once: the cookie becomes a member session and can't be used again", async () => {
  const { env } = await world();
  const session = await visit(env, get("/api/session", null));
  const cookie = (session.headers.get("Set-Cookie") || "").split(";")[0] || "";
  const { csrfToken } = await session.json<{ csrfToken: string }>();
  const login = () => visit(env, new Request("https://wempos-forum.com/api/auth/login", {
    method: "POST",
    headers: {
      "User-Agent": BROWSER, Cookie: cookie, Origin: "https://wempos-forum.com",
      "Content-Type": "application/json", "X-CSRF-Token": csrfToken,
    },
    body: JSON.stringify({ username: "alice", password: "correct horse battery staple" }),
  }));
  const first = await login();
  assert.equal(first.status, 200);
  const member = (first.headers.get("Set-Cookie") || "").split(";")[0] || "";
  assert.match(member, /^__Host-wempo_session=[A-Za-z0-9_-]{43}$/);
  const me = await (await visit(env, get("/api/session", member))).json<{ user: { username: string } | null }>();
  assert.equal(me.user?.username, "alice");
  assert.equal((await login()).status, 401, "the guest cookie is spent");
  const users = () => (env.__sqlite.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  const register = await visit(env, new Request("https://wempos-forum.com/api/auth/register", {
    method: "POST",
    headers: {
      "User-Agent": BROWSER, Cookie: cookie, Origin: "https://wempos-forum.com",
      "Content-Type": "application/json", "X-CSRF-Token": csrfToken,
    },
    body: JSON.stringify({ username: "mallory", password: "correct horse battery staple" }),
  }));
  assert.deepEqual([register.status, users()], [401, 1], "and refused before an account is made");
  const guestHash = createHash("sha256").update(cookie.split("=")[1] ?? "").digest("hex");
  assert.equal(env.__sqlite.prepare("SELECT 1 FROM sessions WHERE token_hash = ?").get(guestHash), undefined,
    "an older build can't take the marker for a guest session");
  // The sign-in answer can get lost on the way: a reload must not hand the
  // spent cookie back, or this browser could never sign in again.
  const reload = await visit(env, get("/api/session", cookie));
  const fresh = (reload.headers.get("Set-Cookie") || "").split(";")[0] || "";
  assert.match(fresh, /^__Host-wempo_session=g/, "a spent guest cookie is replaced");
  assert.notEqual(fresh, cookie);
});

test("the leaderboard copy everyone shares is built as a guest, whoever asks first", async () => {
  const { env, alice } = await world();
  const bob = await seedUser(env.__sqlite, { username: "bob", password: "correct horse battery staple" });
  const { cookie } = forgeSession(env.__sqlite, bob);
  const seen: string[] = [];
  // Bob blocks alice after the "any blocks?" check and before the board query.
  const racing = new Proxy(env.FORUM_DB, {
    get(target, key) {
      const value = Reflect.get(target, key) as unknown;
      if (key !== "prepare") return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      return (sql: string) => {
        if (sql.includes("reactions_received") && !seen.length) {
          seen.push(sql);
          env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(bob, alice);
        }
        return target.prepare(sql);
      };
    },
  });
  const response = await visit({ ...env, FORUM_DB: racing }, get("/api/leaderboard", cookie));
  const { allTime } = await response.json<{ allTime: { leaderboard: { username: string }[] } }>();
  assert.equal(seen.length, 1);
  assert.deepEqual(allTime.leaderboard.map((row) => row.username), ["alice"], "bob's block must not leak into the shared copy");
});

test("a forged guest cookie gets no CSRF pass, and a wrong token is refused", async () => {
  const { env } = await world();
  const forged = "__Host-wempo_session=g" + Math.floor(Date.now() / 1000).toString(36).padStart(7, "0") + "A".repeat(40);
  const response = await visit(env, new Request("https://wempos-forum.com/api/auth/login", {
    method: "POST",
    headers: {
      "User-Agent": BROWSER, Cookie: forged, Origin: "https://wempos-forum.com",
      "Content-Type": "application/json", "X-CSRF-Token": "0".repeat(40),
    },
    body: JSON.stringify({ username: "alice", password: "correct horse battery staple" }),
  }));
  assert.equal(response.status, 403);
  const expired = "__Host-wempo_session=g" + (Math.floor(Date.now() / 1000) - 31 * 86400).toString(36).padStart(7, "0") + "B".repeat(40);
  const session = await (await visit(env, get("/api/session", expired))).json<{ user: null; csrfToken: string }>();
  assert.ok(session.csrfToken, "an expired guest cookie just gets a fresh guest session");
});

test("a signed-in member's session is untouched by the guest change", async () => {
  const { env, alice } = await world();
  const member = forgeSession(env.__sqlite, alice);
  const me = await (await visit(env, makeRequest("/api/session", { session: member }))).json<{ user: { id: number } | null }>();
  assert.equal(me.user?.id, alice);
});

test("a flush nobody finishes never holds up the next one, and a broken table only holds up its own counts", async () => {
  const { env, root } = await world();
  await visit(env, get(`/api/posts/${root}`, null));
  const stuck = { ...env, FORUM_DB: { prepare: env.FORUM_DB.prepare.bind(env.FORUM_DB), batch: () => new Promise(() => {}) } } as unknown as TestEnv;
  void flushCounts(stuck); // a cancelled request: its D1 call never answers
  await visit(env, get(`/api/posts/${root}`, null));
  assert.equal(await flushCounts(env), 1, "the next flush goes straight through");

  await visit(env, get(`/posts/${root}`, null, { Accept: "text/html" })); // a thread page: one view, one page view
  env.__sqlite.exec("DROP TABLE page_view_counts");
  const original = console.error;
  console.error = () => {};
  try {
    await visit(env, get(`/api/posts/${root}`, null));
    assert.equal(await flushCounts(env), 1, "the view goes in");
  } finally {
    console.error = original;
  }
  assert.equal(pendingKeys(), 1, "the page view waits for its table");
  resetCounts();
});

test("two sign-ins racing on one guest cookie: one wins, the other gets 409", async () => {
  const { env, alice } = await world();
  const session = await visit(env, get("/api/session", null));
  const cookie = (session.headers.get("Set-Cookie") || "").split(";")[0] || "";
  const request = get("/", cookie);
  const guest = await readSession(request, env);
  assert.ok(guest);
  assert.ok(await createSession(request, env, alice, guest.tokenHash, true));
  await assert.rejects(createSession(request, env, alice, guest.tokenHash, true), { status: 409 });
});

test("a pepper too short for passwords keeps stored guest sessions", async () => {
  resetCounts();
  const env = makeEnv({ PASSWORD_PEPPER: "short" });
  const cookie = ((await visit(env, get("/api/session", null))).headers.get("Set-Cookie") || "").split(";")[0] || "";
  assert.match(cookie, /^__Host-wempo_session=[A-Za-z0-9_-]{43}$/);
});

test("a table that can't be written: no retry on every request, and room left for the other kinds", async () => {
  resetCounts();
  let batches = 0;
  const env = { FORUM_DB: { prepare: () => ({ bind: () => ({}) }), batch: () => { batches += 1; return Promise.reject(new Error("no such table")); } } } as unknown as TestEnv;
  const statement = (db: { prepare: (sql: string) => unknown }) => db.prepare("x") as never;
  for (let i = 0; i < MAX_KEYS_PER_KIND * 2; i += 1) addCount("referrer:h" + i, statement);
  assert.equal(pendingKeys(), MAX_KEYS_PER_KIND);
  assert.ok(MAX_KEYS_PER_KIND > FLUSH_AT_KEYS);
  const later: Promise<unknown>[] = [];
  const ctx = { waitUntil: (task: Promise<unknown>) => { later.push(task); } };
  const original = console.error;
  console.error = () => {};
  try {
    for (let i = 0; i < 5; i += 1) {
      maybeFlushCounts(env, ctx);
      await Promise.all(later);
    }
    assert.equal(batches, 1, "one try, then a pause");
    maybeFlushCounts(env, ctx, Date.now() + RETRY_AFTER_MS + 1);
    await Promise.all(later);
    assert.equal(batches, 2, "tried again after the pause");
  } finally {
    console.error = original;
  }
  addCount("view:1", statement);
  assert.equal(pendingKeys(), MAX_KEYS_PER_KIND + 1, "views still have room");
  resetCounts();
});
