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

// The boot island (api/boot-island.ts): start-up reads answered inside the
// document request. It must stay under the free plan's 50 D1 queries, never
// break out of its script tag, and never give one viewer another's answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { islandScript } from "../api/boot-island.ts";
import { seedFromIsland, takeEarly } from "../src/client/early-fetch.ts";
import worker from "../worker.ts";

const SHELL = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const ORIGIN = "https://wempos-forum.com";
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
// Workers Free allows 50 D1 queries per request. A member's thread page takes
// 32 in a warm isolate and 41 in a cold one (2026-12-26); 45 keeps headroom.
const MAX_QUERIES = 45;

const shellEnv = (): TestEnv => makeEnv({
  ASSETS: makeAssets(() => new Response(SHELL, { headers: { "Content-Type": "text/html; charset=utf-8" } })),
});

async function open(env: TestEnv, path: string, opts: { session?: ForgedSession; headers?: Record<string, string>; method?: string } = {}) {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext;
  const headers = new Headers({ "User-Agent": BROWSER, Accept: "text/html", "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", ...opts.headers });
  if (opts.session) headers.set("Cookie", opts.session.cookie);
  const request = new Request(ORIGIN + path, { method: opts.method ?? "GET", headers });
  const response = await worker.fetch(request, env, ctx);
  const html = await response.text();
  await Promise.all(pending);
  const match = /<script type="application\/json" id="boot-data">(.*?)<\/script>/s.exec(html);
  const island = match ? JSON.parse(match[1] ?? "null") as Record<string, { s: number; b: string }> : null;
  return { response, html, island };
}

async function forum() {
  const env = shellEnv();
  const alice = await seedUser(env.__sqlite, { username: "alice" });
  const bob = await seedUser(env.__sqlite, { username: "bob" });
  const root = seedPost(env.__sqlite, { authorId: alice, body: "tricky </script><script>alert(1)</script> <!-- body" });
  for (let i = 0; i < 60; i += 1) seedPost(env.__sqlite, { authorId: bob, body: "reply " + i, parentId: root });
  return { env, root, alice: forgeSession(env.__sqlite, alice), bob: forgeSession(env.__sqlite, bob) };
}

test("a thread page carries its start-up reads and the thread itself", async () => {
  const { env, root } = await forum();
  const { island } = await open(env, "/posts/" + root);
  assert.ok(island);
  for (const path of ["/api/session", "/api/version", "/api/setup/status", "/api/emoji", "/api/presence", "/api/posts/" + root]) {
    assert.equal(island[path]?.s, 200, path);
  }
});

// boot-loader.js copies only scripts with a src out of the template, and
// getElementById never looks inside one.
test("the island sits after the painted posts and outside the template of scripts", async () => {
  const { env, root } = await forum();
  const { html } = await open(env, "/posts/" + root);
  const island = html.indexOf('id="boot-data"');
  assert.ok(island > html.lastIndexOf("</template>") && island > html.indexOf("</main>"));
  assert.ok(island < html.indexOf('<script src="/js/boot-loader.js">'));
});

test("a feed page leaves the feed to its own request", async () => {
  const { env, alice } = await forum();
  const { island } = await open(env, "/", { session: alice });
  assert.ok(island?.["/api/session"]);
  assert.deepEqual(Object.keys(island).filter((path) => /^\/api\/posts(\?|$)/.test(path)), []);
});

test("every page stays under 50 database queries", async () => {
  const { env, root, alice } = await forum();
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const real = db.prepare.bind(db);
  let count = 0;
  db.prepare = (sql: string) => { count += 1; return real(sql); };
  // A feed of 20 cards, each one a query if the page read reply previews.
  for (let i = 0; i < 25; i += 1) seedPost(env.__sqlite, { authorId: 1, body: "thread " + i });
  for (const session of [undefined, alice]) {
    for (const path of ["/", "/posts/" + root, "/?q=thread", "/c/general", "/users/alice", "/rules", "/privacy", "/tags", "/leaderboard", "/notifications", "/bookmarks", "/mine"]) {
      count = 0;
      await open(env, path, session ? { session } : {});
      assert.ok(count <= MAX_QUERIES, path + " took " + count + " queries");
    }
  }
});

test("a thread's first screen is painted from the island's answer, not a second read", async () => {
  const { env, root, alice } = await forum();
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const real = db.prepare.bind(db);
  const seen = new Map<string, number>();
  db.prepare = (sql: string) => { seen.set(sql, (seen.get(sql) ?? 0) + 1); return real(sql); };
  const { html, island } = await open(env, "/posts/" + root, { session: alice });
  assert.ok(island?.["/api/posts/" + root]);
  assert.match(html, /<div class="first-screen" data-first-screen>/);
  const replyReads = [...seen].filter(([sql]) => /FROM posts/.test(sql) && /parent_id/.test(sql) && /ORDER BY/.test(sql));
  assert.ok(replyReads.length > 0, "the thread read runs");
  assert.deepEqual(replyReads.map(([, times]) => times), replyReads.map(() => 1));
});

test("post text can't break out of the island's script tag", async () => {
  const { env, root } = await forum();
  const { html, island } = await open(env, "/posts/" + root);
  assert.ok(island?.["/api/posts/" + root]?.b.includes("</script><script>alert(1)"), "the text survives, decoded");
  assert.ok(!html.includes("<script>alert(1)"), "but never as markup");
  const script = islandScript({ "/x": { s: 200, t: "application/json", b: "</script><!--&\u2028" } });
  assert.equal(script.indexOf("</script>"), script.length - "</script>".length);
  assert.ok(!script.includes("<!--") && !script.includes("\u2028"));
});

test("each viewer gets only their own answers, in a page no cache may keep", async () => {
  const { env, alice, bob } = await forum();
  const who = async (session?: ForgedSession) => {
    const { response, island } = await open(env, "/", session ? { session } : {});
    assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
    const user = (JSON.parse(island?.["/api/session"]?.b ?? "{}") as { user?: { username?: string } | null }).user;
    return user?.username ?? null;
  };
  assert.deepEqual([await who(alice), await who(bob), await who(), await who(alice)], ["alice", "bob", null, "alice"]);
});

test("a new guest's session cookie reaches the browser with the page", async () => {
  const { env } = await forum();
  const { response } = await open(env, "/");
  assert.ok(response.headers.getSetCookie().some((cookie) => cookie.startsWith("__Host-wempo_session=")));
});

test("robots and HEAD requests get no island", async () => {
  const { env, root } = await forum();
  const robot = await open(env, "/posts/" + root, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ExampleBot/1.0; +https://example.com/bot)" } });
  assert.equal(robot.island, null);
  assert.equal((await open(env, "/posts/" + root, { method: "HEAD" })).island, null);
});

test("a hidden post never reaches a guest through the island", async () => {
  const { env, root } = await forum();
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(root);
  const { html, island } = await open(env, "/posts/" + root);
  assert.notEqual(island?.["/api/posts/" + root]?.s, 200);
  assert.ok(!html.includes("tricky"));
});

test("login_required: a guest's page carries no posts", async () => {
  const { env, root } = await forum();
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', 1)").run();
  const { response, html } = await open(env, "/posts/" + root);
  assert.equal(response.status >= 300 && response.status < 400, true);
  assert.ok(!html.includes("tricky"));
});

test("opening a page writes no presence: that stays with the client", async () => {
  const { env, alice } = await forum();
  const { island } = await open(env, "/", { session: alice });
  assert.equal(island?.["/api/presence"], undefined);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM presence").get()?.n, 0);
});

test("the client hands each island answer out once and ignores a broken island", async () => {
  const doc = (textContent: string) => ({ getElementById: () => ({ textContent }) });
  assert.deepEqual(seedFromIsland(doc("{not json")), []);
  assert.deepEqual(seedFromIsland(null), []);
  const good = { s: 200, t: "application/json", b: '{"ok":1}' };
  assert.deepEqual(seedFromIsland(doc(JSON.stringify({ "/api/island-a": good, "/api/island-b": { s: "x", b: 1 } }))), ["/api/island-a"]);
  assert.deepEqual(await (await takeEarly("/api/island-a"))?.json(), { ok: 1 });
  assert.equal(await takeEarly("/api/island-a"), null);
});
