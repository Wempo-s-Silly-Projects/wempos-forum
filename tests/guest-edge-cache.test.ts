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

// Guest edge cache (12-17, after the D1 5M rows/day outage): guest feed
// pages and thread reply trees come from caches.default for 60 s, keyed by
// a generation that D1 triggers (migration 0116) bump on any hide, removal,
// edit, ban or unlist. These tests pin both sides: guests stop hitting D1
// for repeat reads, and moderation still takes content away at once.
import assert from "node:assert/strict";
import test from "node:test";
import { guestQueryKey } from "../api/core/edge-cache.ts";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";

interface CacheEntry { body: string; headers: [string, string][] }
type CacheGlobal = { caches?: { default: { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> } } };

function installFakeCache() {
  const store = new Map<string, CacheEntry>();
  const stats = { hits: 0, puts: 0 };
  (globalThis as unknown as CacheGlobal).caches = {
    default: {
      async match(request) {
        const entry = store.get(request.url);
        if (!entry) return undefined;
        stats.hits += 1;
        return new Response(entry.body, { headers: entry.headers });
      },
      async put(request, response) {
        stats.puts += 1;
        store.set(request.url, { body: await response.text(), headers: [...response.headers] });
      },
    },
  };
  return { store, stats, remove: () => { delete (globalThis as unknown as CacheGlobal).caches; } };
}

// Counts the posts queries the handlers prepare (the D1-heavy part).
function spyPostReads(env: TestEnv) {
  const seen: string[] = [];
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    seen.push(sql);
    return prepare(sql);
  };
  return () => seen.filter((sql) => /FROM posts/.test(sql)).length;
}

async function seedThread(env: TestEnv) {
  const sqlite = env.__sqlite;
  const authorId = await seedUser(sqlite, { username: "cache_author" });
  const replierId = await seedUser(sqlite, { username: "cache_replier" });
  const rootId = seedPost(sqlite, { authorId, body: "root post for caching" });
  const replyId = seedPost(sqlite, { authorId: replierId, body: "a reply guests see", parentId: rootId });
  return { sqlite, authorId, replierId, rootId, replyId };
}

test("guest feed: a repeat read comes from the edge cache, not D1", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    await seedThread(env);
    const postReads = spyPostReads(env);
    const first = await call(env, "/api/posts");
    assert.equal(first.status, 200);
    const readsAfterFirst = postReads();
    assert.ok(readsAfterFirst > 0);
    const second = await call(env, "/api/posts");
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), await first.json());
    assert.equal(postReads(), readsAfterFirst, "second guest read skips the posts queries");
    assert.equal(fake.stats.hits, 1);
  } finally {
    fake.remove();
  }
});

test("member feed: never read from or written to the guest cache", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const { sqlite, authorId } = await seedThread(env);
    const session = forgeSession(sqlite, authorId);
    await call(env, "/api/posts", { session });
    await call(env, "/api/posts", { session });
    assert.equal(fake.stats.puts, 0);
    assert.equal(fake.stats.hits, 0);
  } finally {
    fake.remove();
  }
});

test("guest detail: hiding a reply or banning its author drops it at once", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const { sqlite, rootId, replyId, replierId } = await seedThread(env);
    const replyIds = async () => {
      const response = await call(env, `/api/posts/${rootId}`);
      assert.equal(response.status, 200);
      const body = await response.json<{ replies: { id: number }[] }>();
      return body.replies.map((reply) => reply.id);
    };
    assert.deepEqual(await replyIds(), [replyId]);
    assert.deepEqual(await replyIds(), [replyId]);
    assert.equal(fake.stats.hits, 1, "second read used the cached tail");

    sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(replyId);
    assert.deepEqual(await replyIds(), [], "hidden reply is gone without waiting for the TTL");

    sqlite.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(replyId);
    assert.deepEqual(await replyIds(), [replyId]);
    seedBan(sqlite, replierId);
    assert.deepEqual(await replyIds(), [], "a ban hides the author's reply at once");
  } finally {
    fake.remove();
  }
});

test("guest detail: a hidden root 404s at once and view counts keep going up", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const { sqlite, rootId } = await seedThread(env);
    const views = async () => {
      const response = await call(env, `/api/posts/${rootId}`);
      assert.equal(response.status, 200);
      return Number((await response.json<{ viewCount: unknown }>()).viewCount);
    };
    const first = await views();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await views();
    assert.ok(second > first, "the view counter still runs on cached reads");
    sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(rootId);
    assert.equal((await call(env, `/api/posts/${rootId}`)).status, 404);
  } finally {
    fake.remove();
  }
});

test("guest cache: no generation table means no cache, never stale", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    await seedThread(env);
    env.__sqlite.exec("DROP TABLE guest_cache_gen");
    assert.equal((await call(env, "/api/posts")).status, 200);
    assert.equal((await call(env, "/api/posts")).status, 200);
    assert.equal(fake.stats.puts, 0);
  } finally {
    fake.remove();
  }
});

test("guestQueryKey: only allowed params, in a fixed order, junk ignored", () => {
  const allowed = ["board", "before", "sort", "unanswered"];
  const key = (query: string) => guestQueryKey("/api/posts", new URLSearchParams(query), allowed);
  assert.equal(key("sort=new&board=general"), key("board=general&sort=new"));
  assert.equal(key("board=general&x=" + "r".repeat(50)), key("board=general"));
  assert.equal(key("board=general&board=other"), key("board=general"));
  assert.equal(key(""), "/api/posts");
  assert.equal(key("utm_source=a"), "/api/posts");
});

test("guest feed: random junk params share the cached page", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    await seedThread(env);
    const postReads = spyPostReads(env);
    assert.equal((await call(env, "/api/posts?x=1")).status, 200);
    const reads = postReads();
    assert.equal((await call(env, "/api/posts?x=2&y=3")).status, 200);
    assert.equal(postReads(), reads, "junk params hit the same cache entry");
  } finally {
    fake.remove();
  }
});

test("sitemap: cached for guests, and hiding a post rebuilds it at once", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const { sqlite, rootId } = await seedThread(env);
    const postReads = spyPostReads(env);
    const sitemap = async () => {
      const response = await call(env, "/sitemap.xml");
      assert.equal(response.status, 200);
      return response.text();
    };
    assert.match(await sitemap(), new RegExp("/posts/" + rootId + "\\b"));
    const reads = postReads();
    await sitemap();
    assert.equal(postReads(), reads, "second read came from the edge cache");
    sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(rootId);
    assert.doesNotMatch(await sitemap(), new RegExp("/posts/" + rootId + "\\b"), "hidden post drops out without waiting 5 minutes");
  } finally {
    fake.remove();
  }
});

// The three pages that read every post (2026-12-26): one shared copy for
// everyone who would get the guests' answer, live builds for the rest.
const turnOn = (env: TestEnv, ...ids: string[]) => {
  for (const id of ids) env.__sqlite.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES (?, 1, 1, NULL)").run(id);
};
const block = (env: TestEnv, from: number, to: number) =>
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(from, to);

for (const path of ["/api/leaderboard", "/api/user-directory"]) {
  test(path + ": members share the guests' copy, but a blocked pair never does", async () => {
    const fake = installFakeCache();
    try {
      const env = makeEnv();
      const { sqlite, authorId, replierId } = await seedThread(env);
      const plain = await seedUser(sqlite, { username: "cache_plain" });
      turnOn(env, "user-directory");
      block(env, replierId, authorId);
      const guest = await (await call(env, path)).text();
      assert.match(guest, /cache_author/);
      const postReads = spyPostReads(env);
      const member = await (await call(env, path, { session: forgeSession(sqlite, plain) })).text();
      assert.equal(member, guest);
      assert.equal(postReads(), 0, "a member with no blocks reads no posts");
      // Both sides of the block are left out of each other's list.
      const blocker = await (await call(env, path, { session: forgeSession(sqlite, replierId) })).text();
      const blocked = await (await call(env, path, { session: forgeSession(sqlite, authorId) })).text();
      assert.doesNotMatch(blocker, /cache_author/);
      assert.doesNotMatch(blocked, /cache_replier/);
      // And neither of those live answers became the shared copy.
      assert.equal(await (await call(env, path)).text(), guest);
      // A ban takes the member out at once.
      seedBan(sqlite, authorId);
      assert.doesNotMatch(await (await call(env, path, { session: forgeSession(sqlite, plain) })).text(), /cache_author/);
    } finally {
      fake.remove();
    }
  });
}

test("member list: hiding a profile takes it out of the shared copy at once; the member and staff still see it", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const { sqlite, authorId } = await seedThread(env);
    const plain = await seedUser(sqlite, { username: "cache_plain" });
    const boss = await seedUser(sqlite, { username: "cache_boss", role: "admin" });
    turnOn(env, "user-directory");
    sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', 1)").run();
    const path = "/api/user-directory";
    assert.match(await (await call(env, path)).text(), /cache_author/);
    const own = forgeSession(sqlite, authorId);
    const saved = await call(env, "/api/me/hide-profile", { method: "PUT", session: own, body: { hidden: true } });
    assert.equal(saved.status, 200);
    assert.doesNotMatch(await (await call(env, path)).text(), /cache_author/);
    assert.doesNotMatch(await (await call(env, path, { session: forgeSession(sqlite, plain) })).text(), /cache_author/);
    assert.match(await (await call(env, path, { session: own })).text(), /cache_author/);
    assert.match(await (await call(env, path, { session: forgeSession(sqlite, boss) })).text(), /cache_author/);
  } finally {
    fake.remove();
  }
});

test("about page: the counts are one shared copy, and a hidden post leaves them at once", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const { sqlite, rootId, authorId } = await seedThread(env);
    turnOn(env, "about");
    const topics = async (session?: ReturnType<typeof forgeSession>) =>
      (await (await call(env, "/api/about", session ? { session } : {})).json<{ stats: { topics: number } }>()).stats.topics;
    assert.equal(await topics(), 1);
    const postReads = spyPostReads(env);
    assert.equal(await topics(forgeSession(sqlite, authorId)), 1);
    assert.equal(postReads(), 0);
    sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(rootId);
    assert.equal(await topics(), 0);
  } finally {
    fake.remove();
  }
});

// The page answers these lists itself (api/boot-island.ts), so the shared copy
// has to hold there too: tests/route-budgets.json only shows the cold read.
test("a page that carries the leaderboard or member list uses the shared copy too", async () => {
  const fake = installFakeCache();
  try {
    const shell = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
    const env = makeEnv({ ASSETS: makeAssets(() => new Response(shell, { headers: { "Content-Type": "text/html; charset=utf-8" } })) });
    await seedThread(env);
    const plain = await seedUser(env.__sqlite, { username: "cache_plain" });
    turnOn(env, "user-directory");
    const headers = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", Accept: "text/html" };
    for (const path of ["/leaderboard", "/users"]) {
      const first = await (await call(env, path, { headers })).text();
      assert.match(first, /cache_author/, path);
      const { puts, hits } = fake.stats;
      assert.ok(puts > 0, path + ": the first view saves the list");
      const member = await (await call(env, path, { headers, session: forgeSession(env.__sqlite, plain) })).text();
      assert.match(member, /cache_author/, path);
      assert.equal(fake.stats.puts, puts, path + ": the next view builds nothing");
      assert.equal(fake.stats.hits, hits + 1, path + ": one read of the shared copy per page view");
    }
  } finally {
    fake.remove();
  }
});
