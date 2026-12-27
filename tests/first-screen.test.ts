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

// First screen (page speed 2026-12-26): the home feed and a thread's opening
// post are painted into the served HTML (api/first-screen.ts), per viewer,
// from the same API read the client makes. These tests pin the visibility
// law on that HTML (hidden, banned and block-paired posts never appear, for
// guests or members; staff get none), the escaping, spoilers, the view
// counter, and that the page is never stored.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { acceptLanguages, firstScreenPath, renderFirstScreen, SIGN_IN_SCREEN } from "../api/first-screen.ts";
import { routeForPath } from "#client/router.js";
import { searchPath } from "#client/early-fetch.js";
import { searchApiPath } from "#client/search-filters.js";
import { flushCounts, resetCounts } from "../api/core/write-behind.ts";

const SHELL = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const localeFile = (code: string) => {
  try { return readFileSync(new URL(`../public/locales/${code}.json`, import.meta.url), "utf8"); } catch { return null; }
};

// ASSETS that serve the real shell for pages and the real locale files.
function realAssets() {
  return makeAssets((request) => {
    const { pathname } = new URL(request.url);
    const locale = pathname.match(/^\/locales\/([\w-]+)\.json$/);
    if (locale) {
      const text = localeFile(locale[1] ?? "");
      return text ? new Response(text, { headers: { "Content-Type": "application/json" } }) : new Response("nope", { status: 404 });
    }
    return new Response(SHELL, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  });
}

async function world() {
  const env = makeEnv({ ASSETS: realAssets() });
  const db = env.__sqlite;
  const id = {
    alice: await seedUser(db, { username: "alice" }), zzbanned: await seedUser(db, { username: "zzbanned" }),
    zzblocker: await seedUser(db, { username: "zzblocker" }), zzblocked: await seedUser(db, { username: "zzblocked" }),
    viewer: await seedUser(db, { username: "viewer" }), boss: await seedUser(db, { username: "boss", role: "admin" }),
  };
  const publicRoot = seedPost(db, { authorId: id.alice, body: "# Hello VISIBLEOKTXT\n\nfirst **bold** words" });
  const hiddenRoot = seedPost(db, { authorId: id.alice, body: "HIDDENROOTTXT", visibility: "hidden" });
  seedPost(db, { authorId: id.zzbanned, body: "BANNEDTXT root" });
  seedPost(db, { authorId: id.zzbanned, body: "BANNEDTXT reply", parentId: publicRoot });
  seedPost(db, { authorId: id.zzblocker, body: "BLOCKERTXT root" });
  seedPost(db, { authorId: id.zzblocked, body: "BLOCKEDTXT root" });
  seedPost(db, { authorId: id.zzblocked, body: "BLOCKEDTXT reply", parentId: publicRoot });
  seedBan(db, id.zzbanned);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(id.zzblocker, id.zzblocked, 1);
  return { env, db, id, publicRoot, hiddenRoot };
}

type World = Awaited<ReturnType<typeof world>>;
async function page(w: World, path: string, session?: ForgedSession) {
  const res = await call(w.env, path, session ? { session } : {});
  return { res, html: await res.text() };
}
const main = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));

test("first screen: the home HTML carries the first posts, in the client's card markup", async () => {
  const w = await world();
  const { res, html } = await page(w, "/");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const body = main(html);
  assert.match(body, /<div class="first-screen" data-first-screen>/);
  assert.match(body, /<article class="post-card" data-post-id="\d+">/);
  assert.match(body, /<h3 class="post-heading">Hello VISIBLEOKTXT<\/h3><p class="post-body">\n?first <strong>bold<\/strong> words<\/p>/);
  assert.match(body, /<section class="personal-intro"><h1 class="page-heading">/);
  assert.match(body, /<section class="panel">/, "guests get the door panel");
  assert.doesNotMatch(body, /data-i18n="shell\.loading"/, "the loading line gives way");
  assert.doesNotMatch(html, /first-screen-data|<script type="application\/json"/, "no raw JSON rides in the HTML");
});

test("first screen: no hidden, banned or block-paired post reaches anyone's HTML", async () => {
  const w = await world();
  const forbiddenFor: [string, keyof World["id"] | null, string[]][] = [
    ["guest", null, []], ["viewer", "viewer", []],
    ["zzblocker", "zzblocker", ["BLOCKEDTXT"]], ["zzblocked", "zzblocked", ["BLOCKERTXT"]],
  ];
  for (const [label, member, side] of forbiddenFor) {
    const session = member ? forgeSession(w.db, w.id[member]) : undefined;
    for (const path of ["/", "/?view=new", "/posts/" + w.publicRoot, "/posts/" + w.hiddenRoot]) {
      const { html } = await page(w, path, session);
      for (const needle of ["HIDDENROOTTXT", "BANNEDTXT", ...side]) {
        assert.ok(!html.includes(needle), `${label} ${path} leaks ${needle}`);
      }
    }
    // Positive control: the visible root is there for everyone.
    assert.ok(main((await page(w, "/", session)).html).includes("VISIBLEOKTXT"), label);
  }
  // An unrelated member sees both sides of the pair.
  const viewer = main((await page(w, "/", forgeSession(w.db, w.id.viewer))).html);
  assert.ok(viewer.includes("BLOCKERTXT") && viewer.includes("BLOCKEDTXT"));
  assert.doesNotMatch(viewer, /<section class="panel">/, "members get no door panel");
});

test("first screen: a hidden thread gets no first screen and no data block (no existence oracle)", async () => {
  const w = await world();
  for (const session of [undefined, forgeSession(w.db, w.id.viewer)]) {
    const { html } = await page(w, "/posts/" + w.hiddenRoot, session);
    assert.doesNotMatch(html, /data-first-screen/);
    assert.match(main(html), /data-i18n="shell\.loading"/);
  }
});

test("first screen: a thread shows its opening post and visible replies, under seo.ts's title heading", async () => {
  const w = await world();
  const { html } = await page(w, "/posts/" + w.publicRoot, forgeSession(w.db, w.id.zzblocker));
  const body = main(html);
  assert.match(body, /<h1 class="server-thread-title page-heading">/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1, "exactly one <h1>");
  assert.doesNotMatch(body, /server-thread-excerpt/, "the card carries the opening text");
  assert.match(body, new RegExp(`<article class="post-card" data-post-id="${w.publicRoot}">`));
  assert.ok(!body.includes("BLOCKEDTXT") && !body.includes("BANNEDTXT"));
});

test("a thread with 100 replies on its page opens (D1 allows 100 bound values, and the post itself is one more)", async () => {
  const w = await world();
  for (let index = 0; index < 120; index += 1) seedPost(w.db, { authorId: w.id.alice, body: "reply " + index, parentId: w.publicRoot });
  for (const session of [undefined, forgeSession(w.db, w.id.viewer)]) {
    const answer = await call(w.env, "/api/posts/" + w.publicRoot, session ? { session } : {});
    assert.equal(answer.status, 200);
    assert.equal((await answer.json<{ replies: unknown[] }>()).replies.length, 100);
    assert.match(main((await page(w, "/posts/" + w.publicRoot, session)).html), /VISIBLEOKTXT/);
  }
});

test("a reply under a post with 100 followers still rings their bells (D1's 100 bound values again)", async () => {
  const w = await world();
  const add = w.db.prepare("INSERT INTO thread_subscriptions (user_id, post_id, created_at) VALUES (?, ?, 1)");
  for (let index = 0; index < 100; index += 1) add.run(await seedUser(w.db, { username: "fan" + index }), w.publicRoot);
  const answer = await call(w.env, `/api/posts/${w.publicRoot}/replies`, { method: "POST", session: forgeSession(w.db, w.id.viewer), body: { body: "hi all" } });
  assert.equal(answer.status, 201);
  const told = w.db.prepare("SELECT COUNT(DISTINCT n.user_id) AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username LIKE 'fan%'").get() as { n: number };
  assert.equal(told.n, 100);
});

test("first screen: the worker's read counts no view; the client's own read does", async () => {
  const w = await world();
  resetCounts();
  const views = () => Number(w.db.prepare("SELECT view_count FROM posts WHERE id = ?").get(w.publicRoot)?.view_count ?? 0);
  const before = views();
  const waits: Promise<unknown>[] = [];
  const context = { waitUntil: (task: Promise<unknown>) => { waits.push(task); }, passThroughOnException() {} } as unknown as ExecutionContext;
  await (await call(w.env, "/posts/" + w.publicRoot, { context })).text();
  await Promise.all(waits);
  await flushCounts(w.env);
  assert.equal(views(), before, "the HTML's first screen read is not a view");
  await (await call(w.env, "/api/posts/" + w.publicRoot, { context })).text();
  await Promise.all(waits);
  await flushCounts(w.env);
  assert.equal(views(), before + 1);
});

test("first screen: staff get the plain shell (a desk view never lands in HTML)", async () => {
  const w = await world();
  for (const path of ["/", "/posts/" + w.publicRoot]) {
    const { html } = await page(w, path, forgeSession(w.db, w.id.boss));
    assert.doesNotMatch(html, /data-first-screen/, path);
    assert.ok(!html.includes("HIDDENROOTTXT"));
  }
  const desk = { posts: [{ id: 1, body: "x", visibility: "public", latestReplies: [{ visibility: "hidden" }] }] };
  assert.equal(renderFirstScreen("/api/posts", desk), "", "any hidden post anywhere means no first screen");
});

test("first screen: spoilers stay masked in the HTML", async () => {
  const w = await world();
  const spoiled = seedPost(w.db, { authorId: w.id.alice, body: "open ||SPOILERTXT|| words" });
  for (const path of ["/", "/posts/" + spoiled]) assert.ok(!(await page(w, path)).html.includes("SPOILERTXT"), path);
});

test("first screen: member text and names are escaped", () => {
  const evil = {
    id: 7, body: "<img src=x onerror=alert(1)> </script><script>alert(2)</script> [x](javascript:alert(3)) \"q\"",
    createdAt: "2026-01-01T00:00:00.000Z", author: { username: "a\"><b>", avatarUrl: "javascript:alert(4)" },
  };
  const html = renderFirstScreen("/api/posts/7", evil);
  assert.ok(!/<img src=x|<script|<b>|href="javascript|src="javascript/i.test(html), html);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test("first screen: a new account's outbound links are text, like in the app", () => {
  const body = "[free](https://spam.test/a?b=1&c=2) [here](/posts/3) @bob\n\n- [item](https://spam.test/list)\n\n> [quoted](https://spam.test/quote)";
  const thread = (author: Record<string, unknown>) => renderFirstScreen("/api/posts/7", {
    id: 7, body, createdAt: "2026-01-01T00:00:00.000Z", author: { username: "a", ...author },
    replies: [{ id: 8, body: "[reply](https://spam.test/reply)", createdAt: "2026-01-01T00:00:00.000Z", author: { username: "a", ...author } }],
  });
  const fresh = thread({ isNew: true, role: "user" });
  assert.doesNotMatch(fresh, /href="https?:/);
  assert.match(fresh, /<span class="plain-link">free \(https:\/\/spam\.test\/a\?b=1&amp;c=2\)<\/span>/);
  assert.match(fresh, /<a [^>]*href="\/posts\/3"/, "links inside the forum stay");
  for (const author of [{ isNew: false, role: "user" }, { isNew: true, role: "admin" }]) {
    assert.match(thread(author), /href="https:\/\/spam\.test\/reply"/);
  }
});

test("first screen: no link or avatar can leave the site dressed as a local path", () => {
  // Browsers read "/\\host" and "/<tab>/host" as "//host" (another site).
  for (const target of ["//evil.test", "/\\evil.test", "/\t/evil.test"]) {
    const html = renderFirstScreen("/api/posts/7", {
      id: 7, body: `[x](${target})`, createdAt: "2026-01-01T00:00:00.000Z", author: { username: "a", avatarUrl: target + "/a.png" },
    });
    assert.ok(html.includes("post-card"));
    assert.doesNotMatch(html, /(?:href|src)="[^"]*evil/, JSON.stringify(target));
  }
});

test("first screen: each page reads what the client's own render reads", () => {
  const at = (path: string, modules: string[] = []) => {
    const url = new URL("https://forum.test" + path);
    return firstScreenPath(routeForPath(url.pathname, url.search), url, modules);
  };
  assert.equal(at("/"), "/api/posts");
  assert.equal(at("/?view=new"), "/api/posts?sort=new");
  assert.equal(at("/posts/12"), "/api/posts/12");
  assert.equal(at("/", ["top-menu"]), null, "the top menu can pick the view client-side");
  assert.equal(at("/?q=hi"), "/api/search?q=hi&in=replies");
  assert.equal(at("/signin"), SIGN_IN_SCREEN);
  assert.equal(at("/c/general"), "/api/posts?board=general");
  assert.equal(at("/c/help?view=new"), "/api/posts?board=help&sort=new");
  assert.equal(at("/c/suggestions?view=new"), "/api/posts?board=suggestions");
  assert.equal(at("/c/nope"), null);
  assert.equal(at("/users/alice"), "/api/users/alice");
  assert.equal(at("/users/%C3%A9%2F"), "/api/users/%C3%A9%2F");
  assert.equal(at("/users/%E0%A4%A"), null);
  assert.equal(at("/?settings=security"), "/?settings=security");
  assert.equal(at("/tags"), "/api/tags");
  assert.equal(at("/admin"), null);
  assert.equal(at("/setup"), null);
  assert.equal(renderFirstScreen("/api/posts", { posts: [] }), "", "an empty feed keeps the plain shell");
});

test("first screen: a search page carries its results, marked like the app's, and nobody's hidden words", async () => {
  const w = await world();
  const { res, html } = await page(w, "/?q=visibleok");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const body = main(html);
  assert.match(body, /<h2>search results<\/h2><p class="muted">results for “visibleok”<\/p><nav class="search-filters">/);
  assert.match(body, /<article class="post-card" data-post-id="\d+">/);
  const people = main((await page(w, "/?q=alic")).html);
  assert.match(people, /<a href="\/users\/alice"><mark[^>]*>alic<\/mark>e<\/a>/);
  for (const word of ["hiddenroottxt", "bannedtxt"]) {
    const found = main((await page(w, "/?q=" + word)).html);
    assert.doesNotMatch(found, /<article/, word);
    assert.doesNotMatch(found, /<ul class="result-list">/, word);
  }
  for (const [who, name] of [["zzblocker", "blockedtxt"], ["zzblocked", "blockertxt"]] as const) {
    const session = forgeSession(w.db, w.id[who]);
    assert.doesNotMatch(main((await page(w, "/?q=" + name, session)).html), /<article/, who + " never sees the other side");
  }
  const staff = forgeSession(w.db, w.id.boss);
  assert.doesNotMatch((await page(w, "/?q=visibleok", staff)).html, /data-first-screen/);
});

test("first screen: a search query and found text are escaped, spoilers stay masked", () => {
  const chrome = { t: (key: string, vars?: Record<string, unknown>) => key + (vars?.query ?? ""), guest: true, view: "latest" as const };
  const html = renderFirstScreen('/api/search?q=%3Cimg+src%3Dx%3E&in=replies', {
    users: [{ username: '"><img src=x>', bio: "<img src=x>" }], posts: [],
    replies: [{ id: 3, threadId: 2, body: "<img src=x> ||SECRETWORD||" }, { id: 4, threadId: "javascript:1", body: "BADTHREAD" }],
  }, chrome);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /SECRETWORD|BADTHREAD/);
  assert.match(html, /href="\/posts\/2"/);
});

test("first screen: the early search read is exactly the app's own", () => {
  for (const path of ["/?q=hi", "/?q=a+b%26c", "/?q=%20caf%C3%A9%20", "/?q=x&since=week", "/?q=x&since=any&sort=new", "/?q=x&since=bogus&sort=relevant"]) {
    const url = new URL("https://forum.test" + path);
    const route = routeForPath(url.pathname, url.search);
    assert.equal(route.name, "search", path);
    assert.equal(searchPath(url), searchApiPath(route as Parameters<typeof searchApiPath>[0]), path);
  }
  for (const path of ["/", "/?q=", "/?q=+", "/?q=x&wt=1", "/search?q=x"]) {
    assert.equal(searchPath(new URL("https://forum.test" + path)), null, path);
  }
});

test("first screen: sign-in paints its form, which can't send a password before the app is ready", async () => {
  const w = await world();
  const body = main((await page(w, "/signin")).html);
  assert.match(body, /data-first-screen/);
  assert.match(body, /<form data-form="signin" method="post" action="\/signin">/, "never a GET, so never in the address bar or a log");
  assert.match(body, /<button type="submit" class="button button-primary" disabled>/, "a disabled default button also stops Enter");
  assert.match(body, /<input id="signin-password" name="password" type="password" autocomplete="current-password" required maxlength="128">/);
  const viewer = forgeSession(w.db, w.id.viewer);
  assert.doesNotMatch(main((await page(w, "/signin", viewer)).html), /signin-password/, "a signed-in member is sent home");
});

test("first screen: a profile carries its name and bio; banned and blocked ones give nothing away", async () => {
  const w = await world();
  w.db.prepare("UPDATE users SET bio = ? WHERE id IN (?, ?, ?)").run("<img src=x> BIOTXT", w.id.alice, w.id.zzbanned, w.id.zzblocker);
  const body = main((await page(w, "/users/alice")).html);
  assert.match(body, /<h1 class="page-heading profile-name">alice<\/h1>/);
  assert.match(body, /&lt;img src=x&gt; BIOTXT/);
  assert.doesNotMatch(main((await page(w, "/users/zzbanned")).html), /data-first-screen/);
  const blocked = forgeSession(w.db, w.id.zzblocked);
  assert.doesNotMatch(main((await page(w, "/users/zzblocker", blocked)).html), /BIOTXT/);
  assert.doesNotMatch(main((await page(w, "/users/nobody_here")).html), /data-first-screen/);
});

test("first screen: settings show their tabs to a member and a sign-in link to a guest", async () => {
  const w = await world();
  const member = main((await page(w, "/?settings=security", forgeSession(w.db, w.id.viewer))).html);
  assert.match(member, /<h1 class="page-heading">account settings<\/h1>/);
  assert.match(member, /aria-selected="true" disabled>security<\/button>/);
  assert.match(member, /<h2 class="settings-group-title">security<\/h2>/);
  const odd = main((await page(w, "/?settings=%22%3E%3Cimg%3E", forgeSession(w.db, w.id.viewer))).html);
  assert.match(odd, /aria-selected="true" disabled>profile<\/button>/);
  assert.doesNotMatch(odd, /<img>/);
  const guest = main((await page(w, "/?settings")).html);
  assert.match(guest, /settings-sign-in/);
  assert.doesNotMatch(guest, /settings-tab/);
});

test("first screen: every board paints its own name and only its visible posts", async () => {
  const w = await world();
  const { BOARDS } = await import("#client/boards.js");
  const table = JSON.parse(localeFile("en") ?? "{}") as Record<string, string>;
  for (const { slug } of BOARDS) {
    const body = main((await page(w, "/c/" + slug)).html);
    const key = slug.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
    assert.ok(body.includes(`<h2>${(table[`boards.${key}Label`] ?? "?").replaceAll("&", "&amp;")}</h2>`), slug);
    assert.match(body, new RegExp(`href="/c/${slug}" data-app-link aria-selected="true"`));
    assert.equal(body.includes("VISIBLEOKTXT"), slug === "general", slug);
    assert.doesNotMatch(body, /HIDDENROOTTXT|BANNEDTXT/);
  }
});

test("first screen: Accept-Language order is the browser's preference order", () => {
  assert.deepEqual(acceptLanguages("fr-CA,fr;q=0.9,en;q=0.8,*;q=0.1"), ["fr-CA", "fr", "en"]);
  assert.deepEqual(acceptLanguages("en;q=0.2, de"), ["de", "en"]);
  assert.deepEqual(acceptLanguages(null), []);
});
