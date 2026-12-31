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

// The plain version: pages and forms that work without any script (api/plain/).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createSession } from "../api/core/auth.js";
import { resetCrawlerBudget, settleCrawlerBudget, utcDay } from "../api/core/crawler-budget.js";
import { hashPassword } from "../api/core/passwords.js";
import { plainHref, plainPath, nextPage } from "../api/plain/address.js";
import worker from "../worker.js";
import { TestD1 } from "./helpers/d1.js";
import { ANN, BANNED, BLOCKED, BOB, NOW, forum } from "./helpers/forum.js";

const file = (path) => readFileSync(new URL(`../public${path}`, import.meta.url));
// What one request may ask the database on the free plan.
const MOST_QUERIES = 50;
const LYNX = "Lynx/2.9.2 libwww-FM/2.14";
const ORIGIN = "https://forum.test";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

/** Reads what a browser would send back from a form: [{ action, method, fields, buttons }]. */
function formsIn(html) {
  const unescaped = (text) => text.replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const attribute = (tag, name) => { const found = new RegExp(` ${name}="([^"]*)"`).exec(tag); return found && unescaped(found[1]); };
  return [...html.matchAll(/<form[^>]*>[\s\S]*?<\/form>/g)].map(([form]) => {
    const start = /^<form[^>]*>/.exec(form)[0];
    const fields = {};
    const buttons = {};
    for (const [tag] of form.matchAll(/<input[^>]*>/g)) {
      const [name, type, value] = ["name", "type", "value"].map((wanted) => attribute(tag, wanted));
      if (type === "submit") buttons[name ?? ""] = value;
      else if (!["checkbox", "radio"].includes(type) || / checked/.test(tag)) fields[name] = value ?? "";
    }
    for (const [, tag, text] of form.matchAll(/(<textarea[^>]*>)([\s\S]*?)<\/textarea>/g)) fields[attribute(tag, "name")] = unescaped(text).replace(/^\n/, "");
    for (const [, tag, options] of form.matchAll(/(<select[^>]*>)([\s\S]*?)<\/select>/g)) {
      fields[attribute(tag, "name")] = attribute(/<option[^>]* selected[^>]*>/.exec(options)?.[0] ?? /<option[^>]*>/.exec(options)[0], "value");
    }
    return { action: attribute(start, "action"), method: attribute(start, "method"), fields, buttons };
  });
}

/** A visitor without scripts: keeps cookies, follows links, fills in forms. */
async function plainForum(options) {
  const site = await forum(options);
  const searchDb = new TestD1();
  await searchDb.exec(readFileSync(new URL("../migrations-search/0001_search_index.sql", import.meta.url), "utf8"));
  const assets = { fetch: async ({ url }) => {
    const { pathname } = new URL(url);
    return pathname.startsWith("/locales/") ? new Response(file(pathname)) : new Response(file("/index.html"), { headers: { "Content-Type": "text/html" } });
  } };
  Object.assign(site.env, { ASSETS: assets, CAPTCHA: "off", SEARCH_DB: searchDb, PASSWORD_PEPPER: crypto.randomUUID().repeat(2), ANALYTICS_ENABLED: "true" });
  const waiting = [];
  const visitor = async (userId = null, agent = LYNX) => {
    let cookie = userId ? (await createSession(new Request(ORIGIN), site.env, userId)).setCookie.split(";")[0] : "";
    const go = async (path, { method = "GET", body, headers = {} } = {}) => {
      const request = new Request(new URL(path, ORIGIN), { method, redirect: "manual", body, headers: { "User-Agent": agent, "CF-Connecting-IP": "203.0.113.9", ...(cookie && { Cookie: cookie }), ...headers } });
      const reply = await worker.fetch(request, site.env, { waitUntil: (work) => waiting.push(work) });
      const [fresh] = reply.headers.getSetCookie().filter((line) => line.startsWith("__Host-wempo_session="));
      if (fresh) cookie = fresh.split(";")[0];
      const html = await reply.text();
      return { status: reply.status, to: reply.headers.get("Location"), headers: reply.headers, html, forms: formsIn(html) };
    };
    const send = (action, fields, headers = {}) => go(action, {
      method: "POST", body: new URLSearchParams(fields).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
    });
    /** Opens a page, fills in the form that goes to `action`, and presses `button`. */
    const fill = async (path, action, fields = {}, button = "", headers = {}) => {
      const page = await go(path);
      const form = page.forms.find((one) => one.action === action);
      assert.ok(form, `${path} has no form for ${action}: ${page.status} ${page.forms.map((one) => one.action)}`);
      const sent = { ...form.fields, ...(button && { [button]: form.buttons[button] }), ...fields };
      return { ...await send(action, sent, headers), sent, again: () => send(action, sent, headers) };
    };
    return { go, send, fill, cookie: () => cookie };
  };
  return { ...site, visitor, settled: () => Promise.all(waiting) };
}

/** Answers how many queries were made so far. A batch counts as one: https://developers.cloudflare.com/d1/platform/limits/ (read 2026-12-27). */
function countQueries(env) {
  let queries = 0;
  const counted = (statement) => new Proxy(statement, {
    get(real, name) {
      const value = real[name];
      if (name === "bind") return (...values) => counted(real.bind(...values));
      if (["first", "all", "run", "raw"].includes(name)) queries += 1;
      return typeof value === "function" ? value.bind(real) : value;
    },
  });
  for (const db of [env.FORUM_DB, env.SEARCH_DB]) {
    const [prepare, batch] = [db.prepare.bind(db), db.batch.bind(db)];
    db.prepare = (sql) => counted(prepare(sql));
    db.batch = (statements) => {
      queries += 1;
      return batch(statements);
    };
  }
  return () => queries;
}

const count = (run, sql, ...values) => Number(run(sql, ...values)?.[0]?.n ?? NaN);

test("reads the feed, a board and a whole conversation, all replies included", async () => {
  const site = await plainForum();
  site.post(1, ANN, { board: "help", body: "# how\n\nplease **help** <script>alert(1)</script>" });
  for (let id = 2; id <= 131; id += 1) site.post(id, BOB, { parent: 1, body: `answer number ${id}.` });
  const guest = await site.visitor();
  const home = await guest.go("/plain");
  assert.equal(home.status, 200);
  assert.match(home.html, /href="\/plain\/posts\/1"/);
  assert.doesNotMatch(home.html, /<script|<button|onclick|style="/i);
  assert.match((await guest.go("/plain/c/help")).html, /please/);
  const newest = await guest.go("/plain/posts/1");
  assert.match(newest.html, /<strong>help<\/strong> &lt;script&gt;/);
  assert.match(newest.html, /answer number 131\./);
  const [older] = /\/plain\/posts\/1\?before=\d+/.exec(newest.html);
  const seen = newest.html + (await guest.go(older)).html;
  for (let id = 2; id <= 131; id += 1) assert.ok(seen.includes(`answer number ${id}.`), `reply ${id}`);
});

test("signs in with a form, and never sends anybody to another site afterwards", async () => {
  const site = await plainForum();
  const { salt, hash, version } = await hashPassword("a long enough password", site.env.PASSWORD_PEPPER);
  site.run("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ?", salt, hash, version, ANN);
  const guest = await site.visitor();
  const wrong = await guest.fill("/plain/signin", "/plain/signin", { username: "Ann", password: "not the right one" });
  assert.equal(wrong.status, 403, "not a 401: Lynx and w3m would ask for a password of their own");
  assert.match(wrong.html, /role="alert"/);
  assert.match(wrong.html, /value="Ann"/);
  assert.doesNotMatch(wrong.html, /not the right one/);
  const right = await guest.fill("/plain/signin?next=https://evil.example/", "/plain/signin", { username: "Ann", password: "a long enough password" });
  assert.equal(right.status, 303);
  assert.equal(right.to, "/plain");
  assert.match((await guest.go("/plain")).html, /action="\/plain\/signout"/);
  const out = await guest.fill("/plain", "/plain/signout");
  assert.equal(out.to, "/plain?done=signed-out");
  assert.doesNotMatch((await guest.go("/plain")).html, /action="\/plain\/signout"/);
});

test("posts and replies once, however often the form is sent", async () => {
  const site = await plainForum();
  const ann = await site.visitor(ANN);
  const made = await ann.fill("/plain/new?board=help", "/plain/new", { body: "how do i\r\nplay?" });
  assert.equal(made.status, 303, made.html);
  const [, id] = /^\/plain\/posts\/(\d+)\?done=post$/.exec(made.to);
  assert.equal((await made.again()).to, made.to);
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM posts"), 1);
  assert.deepEqual({ ...site.run("SELECT body, board FROM posts")[0] }, { body: "how do i\nplay?", board: "help" });
  const bob = await site.visitor(BOB);
  const reply = await bob.fill(`/plain/posts/${id}`, `/plain/posts/${id}/reply`, { body: "with friends" });
  assert.match(reply.to, new RegExp(`^/plain/posts/${id}\\?done=reply#reply-\\d+$`));
  const both = await Promise.all([reply.again(), reply.again()]);
  assert.deepEqual(both.map(({ to }) => to), [reply.to, reply.to]);
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM posts WHERE parent_id = ?", Number(id)), 1);
  assert.match((await bob.go(reply.to)).html, /role="status"/);
});

test("likes, polls, saving and following say what they want, so twice is the same as once", async () => {
  const site = await plainForum();
  site.post(1, ANN, { body: "hello" });
  const bob = await site.visitor(BOB);
  const liked = await bob.fill("/plain/posts/1", "/plain/posts/1/react", {}, "like");
  assert.equal(liked.to, "/plain/posts/1#reply-1");
  await liked.again();
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM reactions WHERE post_id = 1 AND value = 'like'"), 1);
  await bob.fill("/plain/posts/1", "/plain/posts/1/react", {}, "none");
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM reactions"), 0);
  const saved = await bob.fill("/plain/posts/1", "/plain/posts/1/save");
  await saved.again();
  assert.match((await bob.go("/plain/saved")).html, /hello/);
  await bob.fill("/plain/posts/1", "/plain/posts/1/save");
  assert.doesNotMatch((await bob.go("/plain/saved")).html, /hello/);
});

test("reports, edits and deletes", async () => {
  const site = await plainForum();
  site.post(1, ANN, { body: "hello" });
  const bob = await site.visitor(BOB);
  const reported = await bob.fill("/plain/posts/1/report", "/plain/posts/1/report", { reason: "it's spam" });
  assert.equal(reported.to, "/plain/posts/1?done=report");
  assert.equal((await reported.again()).to, reported.to);
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM reports"), 1);
  const ann = await site.visitor(ANN);
  const edited = await ann.fill("/plain/posts/1/edit", "/plain/posts/1/edit", { body: "hello again" });
  await edited.again();
  assert.equal(site.run("SELECT body FROM posts")[0].body, "hello again");
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM post_edits"), 1);
  assert.equal((await bob.go("/plain/posts/1/edit")).forms.some(({ action }) => action.endsWith("/edit")), false);
  const forced = await bob.send("/plain/posts/1/edit", { csrf: (await bob.go("/plain")).forms[0].fields.csrf, body: "mine now" });
  assert.equal(forced.status, 403);
  const gone = await ann.fill("/plain/posts/1/delete", "/plain/posts/1/delete");
  assert.equal(gone.status, 303);
  assert.equal((await gone.again()).status, 303);
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM posts"), 0);
});

test("settings are saved", async () => {
  const site = await plainForum();
  const ann = await site.visitor(ANN);
  const profile = await ann.fill("/plain/settings", "/plain/settings/profile", { bio: "i like frogs", flair: "frog", "social-github": "ann" });
  assert.equal(profile.to, "/plain/settings?done=saved", profile.html);
  const seen = (await ann.go("/plain/users/Ann")).html;
  assert.match(seen, /i like frogs/);
  assert.equal((await ann.go("/plain/settings")).forms.find(({ action }) => action.endsWith("/profile")).fields["social-github"], "ann");
  const status = await ann.fill("/plain/settings", "/plain/settings/status", { text: "asleep" });
  assert.equal(status.status, 303, status.html);
  const notifications = await ann.fill("/plain/settings/notifications", "/plain/settings/notifications", { mention: undefined });
  assert.equal(notifications.status, 303);
  assert.equal((await ann.fill("/plain/settings/people", "/plain/settings/presence", {}, "invisible")).status, 303);
  const wrong = await ann.fill("/plain/settings/security", "/plain/settings/password", { currentPassword: "nope nope nope", newPassword: "another long password" });
  assert.equal(wrong.status, 403);
  assert.doesNotMatch(wrong.html, /nope nope|another long/);
});

test("a form from another site changes nothing and shows nothing of what it sent", async () => {
  const site = await plainForum();
  site.post(1, ANN, { body: "hello" });
  const bob = await site.visitor(BOB, FIREFOX);
  const { csrf } = (await bob.go("/plain/posts/1")).forms.find(({ action }) => action.endsWith("/reply")).fields;
  const fields = { csrf, body: "<b>buy frogs</b>", once: "aaaaaaaaaaaaaaaaaaaaaaaa" };
  const foreign = [
    { Origin: "https://evil.example" }, { Origin: "null" }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site", Origin: "https://blog.forum.test" },
    { Referer: "https://evil.example/page" }, { "Sec-Fetch-Site": "none" }, { Origin: "http://forum.test" },
  ];
  for (const headers of foreign) {
    const reply = await bob.send("/plain/posts/1/reply", fields, headers);
    assert.equal(reply.status, 403, JSON.stringify(headers));
    assert.doesNotMatch(reply.html, /buy frogs/);
  }
  // An old browser says nothing about where a form was: the token is what's missing.
  for (const token of [undefined, "", "wrong", "a".repeat(csrf.length)]) {
    const { body, once } = fields;
    assert.equal((await bob.send("/plain/posts/1/reply", { body, once, ...(token !== undefined && { csrf: token }) })).status, 403);
  }
  const ann = await site.visitor(ANN);
  assert.equal((await ann.send("/plain/posts/1/reply", fields)).status, 403, "somebody else's token");
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM posts"), 1);
  const json = await bob.go("/plain/posts/1/reply", { method: "POST", body: JSON.stringify(fields), headers: { "Content-Type": "text/plain" } });
  assert.equal(json.status, 415);
  assert.equal((await bob.go(`/plain/posts/1/delete?csrf=${csrf}`)).status, 200, "opening an address never does anything");
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM posts"), 1);
  assert.equal((await bob.send("/plain/posts/1/reply", fields, { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Referer: `${ORIGIN}/plain/posts/1` })).status, 303);
});

test("hidden, locked, blocked and banned are what they are in the app, and typed words aren't lost", async () => {
  const site = await plainForum();
  site.post(1, ANN, { body: "hello" });
  site.post(2, BOB, { parent: 1, body: "a hidden answer" });
  const bob = await site.visitor(BOB);
  const page = (await bob.go("/plain/posts/1")).forms.find(({ action }) => action.endsWith("/reply"));
  site.run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  const refused = await bob.send(page.action, { ...page.fields, body: "my long answer" });
  assert.equal(refused.status, 404);
  assert.match(refused.html, /my long answer/);
  assert.doesNotMatch(refused.html, /hello/);
  assert.equal((await bob.go("/plain/posts/1")).status, 404);
  assert.equal((await bob.go("/plain/posts/2")).status, 404);
  assert.equal((await bob.go("/plain/posts/999")).status, 404);
  site.run("UPDATE posts SET visibility = 'public' WHERE id = 1");
  const banned = await site.visitor(BANNED);
  const { csrf } = (await banned.go("/plain")).forms[0].fields;
  assert.equal((await banned.send("/plain/posts/1/reply", { csrf, body: "let me in", once: "b".repeat(24) })).status, 403);
  const blocked = await site.visitor(BLOCKED);
  const token = (await blocked.go("/plain")).forms[0].fields.csrf;
  site.run("INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", ANN, BLOCKED, NOW);
  assert.ok((await blocked.send("/plain/posts/1/reply", { csrf: token, body: "hi", once: "c".repeat(24) })).status >= 400);
  assert.equal(count(site.run, "SELECT COUNT(*) AS n FROM posts"), 2);
  const guest = await site.visitor();
  const guestToken = (await guest.go("/plain/signin")).forms.find(({ action }) => action === "/plain/signin").fields.csrf;
  const unsigned = await guest.send("/plain/posts/1/reply", { csrf: guestToken, body: "keep me", once: "d".repeat(24) });
  assert.equal(unsigned.status, 403);
  assert.match(unsigned.html, /keep me/);
});

test("spoilers stay covered until they're asked for", async () => {
  const site = await plainForum();
  site.post(1, ANN, { body: "the end: ||it was the frog||" });
  const guest = await site.visitor();
  assert.doesNotMatch((await guest.go("/plain")).html, /the frog/);
  const covered = await guest.go("/plain/posts/1");
  assert.doesNotMatch(covered.html, /the frog/);
  assert.match((await guest.go(/\/plain\/posts\/1\?spoilers=1/.exec(covered.html)[0])).html, /the frog/);
});

test("every page answers, and stays within the queries a request may make", async () => {
  const site = await plainForum();
  site.post(1, ANN, { board: "help", body: "hello" });
  for (let id = 2; id <= 100; id += 1) site.post(id, BOB, { parent: 1, body: "yes" });
  const ann = await site.visitor(ANN);
  const guest = await site.visitor();
  const asked = countQueries(site.env);
  for (const path of ["", "?view=new", "?view=unanswered", "/c/help", "/posts/1", "/posts/2", "/posts/1/edit", "/posts/2/report", "/new", "/search", "/search?q=hello", "/users/Ann", "/mine", "/saved",
    "/notifications", "/signin", "/settings", "/settings/security", "/settings/notifications", "/settings/people", "/rules", "/terms", "/privacy", "/copyright", "/take-it-down", "/leaderboard"]) {
    for (const who of [ann, guest]) {
      const before = asked();
      const reply = await who.go(`/plain${path}`);
      assert.ok(asked() - before <= MOST_QUERIES, `/plain${path} took ${asked() - before} queries`);
      assert.equal(reply.status, 200, `/plain${path}: ${reply.status}`);
      assert.match(reply.html, /<h[12]/, `/plain${path}`);
      assert.doesNotMatch(reply.html, /\bplain\.[a-z]+[A-Z]|undefined|\[object/, `/plain${path}`);
    }
  }
  assert.equal((await guest.go("/plain/nothing")).status, 404);
  assert.equal((await guest.go("/plainer")).status, 404);
});

test("addresses have a plain twin, and nothing leads off the forum by accident", () => {
  assert.equal(plainPath("/posts/5", "", "#reply-9"), "/plain/posts/9");
  assert.equal(plainHref("/users/Ann", ORIGIN), "/plain/users/Ann");
  assert.equal(plainHref("https://example.com/posts/5", ORIGIN), "https://example.com/posts/5");
  for (const bad of ["//evil.example", "https://evil.example/plain", "/\\evil.example", "javascript:alert(1)", "/admin", "/plainer", null, "/plain/../admin"]) {
    assert.equal(nextPage(bad, ORIGIN), "/plain", String(bad));
  }
  assert.equal(nextPage("/plain/posts/5?x=1", ORIGIN), "/plain/posts/5?x=1");
});

test("the app's page leads here when its scripts don't run", async () => {
  const site = await plainForum();
  site.post(1, ANN, { body: "hello" });
  const page = (await (await site.visitor(null, FIREFOX)).go("/posts/1")).html;
  assert.match(page, /<noscript><meta http-equiv="refresh" content="0;url=\/plain\/posts\/1"><\/noscript><\/head>/);
  assert.match(page, /<div class="first-screen".*<p class="plain-offer">[^\n]*href="\/plain\/posts\/1\?late=1"[^\n]*<\/p><\/div><\/main>/s);
  const robot = (await (await site.visitor()).go("/posts/1")).html;
  assert.doesNotMatch(robot, /http-equiv="refresh"/);
  assert.match(robot, /<noscript><p[^>]*>[^\n]*href="\/plain\/posts\/1"/);
});

async function setPassword(site, id, password) {
  const { salt, hash, version } = await hashPassword(password, site.env.PASSWORD_PEPPER);
  site.run("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ?", salt, hash, version, id);
}

/** An Anubis that asks every browser for its sum, lets text browsers in and refuses "BadBot". */
const doorman = { getByName: () => ({ async fetch(request) {
  const agent = request.headers.get("User-Agent") ?? "";
  if (new URL(request.url).pathname === "/.within.website/") return new Response("<html><head></head><body>do the sum</body></html>", { headers: { "Content-Type": "text/html" } });
  return new Response(null, { status: agent.includes("BadBot") ? 403 : agent.includes("Mozilla") ? 401 : 200 });
} }) };

/** A browser with scripts off, with every cookie it's given. */
function scriptless(site, agent = FIREFOX) {
  const jar = new Map();
  const go = async (path, fields = null) => {
    const body = fields && new URLSearchParams(fields).toString();
    const reply = await worker.fetch(new Request(new URL(path, ORIGIN), { method: body === null ? "GET" : "POST", redirect: "manual", ...(body !== null && { body }),
      headers: { "User-Agent": agent, "CF-Connecting-IP": "203.0.113.9", Cookie: [...jar].map((pair) => pair.join("=")).join("; "), ...(body !== null && { "Content-Type": "application/x-www-form-urlencoded" }) } }), site.env, { waitUntil() {} });
    for (const line of reply.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      if (/Max-Age=0/i.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    const html = await reply.text();
    return { status: reply.status, to: reply.headers.get("Location"), html, forms: formsIn(html) };
  };
  return { go, jar };
}

test("without scripts a short wait opens the plain pages, and nothing else", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  resetCrawlerBudget();
  const site = await plainForum();
  Object.assign(site.env, { CAPTCHA: "anubis", ANUBIS: doorman });
  site.post(1, ANN, { body: "hello there" });
  const { go, jar } = scriptless(site);
  const first = await go("/plain/posts/1?x=1");
  assert.equal(first.status, 200);
  assert.doesNotMatch(first.html, /hello there|<script/);
  assert.match(first.html, /<meta http-equiv="refresh" content="3;url=\/plain\/posts\/1\?x=1&amp;waited=1">/);
  assert.doesNotMatch((await go("/plain/posts/1?x=1&waited=1")).html, /hello there/, "too early");
  t.mock.timers.tick(3000);
  const passed = await go("/plain/posts/1?x=1&waited=1");
  assert.deepEqual([passed.status, passed.to], [303, "/plain/posts/1?x=1"]);
  assert.match((await go(passed.to)).html, /hello there/);

  const asked = await go("/posts/1");
  assert.equal(asked.status, 307, "the app keeps the full check");
  const sum = (await go(asked.to)).html;
  assert.match(sum, /<noscript><meta http-equiv="refresh" content="0;url=\/plain\/posts\/1"><\/noscript><\/head><body>do the sum/);
  assert.doesNotMatch((await go(`/.within.website/?redir=${encodeURIComponent("https://evil.example/posts/1")}`)).html, /refresh/);
  assert.equal((await go("/api/posts/1")).status, 401, "so does the API");
  const copied = scriptless(site, `${FIREFOX} other`);
  for (const [name, value] of jar) copied.jar.set(name, value);
  assert.doesNotMatch((await copied.go("/plain/posts/1")).html, /hello there/, "a pass belongs to one browser");
  const refused = scriptless(site, "Mozilla/5.0 BadBot");
  assert.equal((await refused.go("/plain/posts/1")).status, 403, "who Anubis refuses can't wait");

  const signIn = (await go("/plain/signin")).forms.find(({ action }) => action === "/plain/signin");
  await setPassword(site, ANN, "right horse battery");
  assert.equal((await go("/plain/signin", { ...signIn.fields, username: "Ann", password: "right horse battery" })).to, "/plain");
  assert.match((await go("/plain")).html, /action="\/plain\/signout"/);
});

test("a browser without cookies isn't sent round for ever, and waiting has a small share of the day", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  resetCrawlerBudget();
  const site = await plainForum();
  Object.assign(site.env, { CAPTCHA: "anubis", ANUBIS: doorman });
  site.post(1, ANN, { body: "hello there" });
  const visitor = scriptless(site);
  await visitor.go("/plain");
  visitor.jar.clear();
  const lost = await visitor.go("/plain?waited=1");
  assert.equal(lost.status, 403);
  assert.doesNotMatch(lost.html, /http-equiv="refresh"/);

  await settleCrawlerBudget();
  resetCrawlerBudget();
  site.run("INSERT OR REPLACE INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, 5000, 0, 0)", `${utcDay(Date.now())} plain`);
  await visitor.go("/plain");
  await settleCrawlerBudget();
  assert.equal((await visitor.go("/plain")).status, 503);
  const ann = scriptless(site);
  const [name, value] = (await createSession(new Request(ORIGIN), site.env, ANN)).setCookie.split(";")[0].split("=");
  ann.jar.set(name, value);
  assert.match((await ann.go("/plain/posts/1")).html, /hello there/, "members are never counted");
});

test("odd and doubled forms: a second sign-in doesn't sign out, a made-up key or code breaks nothing", async () => {
  const site = await plainForum();
  await setPassword(site, ANN, "right horse battery");
  const { go, jar } = scriptless(site);
  const { fields } = (await go("/plain/signin?next=/plain/new")).forms.find(({ action }) => action === "/plain/signin");
  const guest = new Map(jar);
  const sent = { ...fields, username: "Ann", password: "right horse battery" };
  assert.equal((await go("/plain/signin", sent)).to, "/plain/new");
  const second = scriptless(site);
  for (const [name, value] of guest) second.jar.set(name, value);
  const twice = await second.go("/plain/signin", sent);
  assert.deepEqual([twice.status, twice.to], [303, "/plain/signin?next=%2Fplain%2Fnew"]);
  assert.deepEqual([...second.jar], [...guest], "no new guest cookie over the member's");
  assert.match((await go(twice.to)).html, /href="\/plain\/new">open the page/);

  assert.equal((await go("/plain?done=constructor")).status, 200);
  const { csrf } = (await go("/plain")).forms[0].fields;
  assert.equal((await go("/plain/new", { csrf, body: "hi", board: "help", once: "a\r\nX: y" })).status, 400);
});
