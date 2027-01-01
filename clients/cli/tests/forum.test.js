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

// The program itself, run like somebody would, against the real forum's code.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { totpNow } from "./totp.js";
import { readCatalogue } from "../src/commands.js";
import { siteOrigin } from "../src/forum.js";
import { PASSWORD, STAFF_KEY, computer, startForum } from "./server.js";

// WEMPOS_FORUM_PROGRAM runs the same tests on another version, like the Rust one.
const program = process.env.WEMPOS_FORUM_PROGRAM ? [process.env.WEMPOS_FORUM_PROGRAM] : undefined;

async function setup(t, options) {
  const server = await startForum(options);
  const mine = computer(server.site, program);
  t.after(async () => { mine.remove(); await server.close(); });
  /** Runs a command that has to work, and gives what it said. */
  const ok = async (...typed) => {
    const last = typeof typed.at(-1) === "object" ? typed.pop() : {};
    const { code, out, trouble } = await mine.run(typed, last);
    assert.equal(code, 0, `${typed.join(" ")}: ${trouble}`);
    return out;
  };
  const signIn = (name) => ok("signin", name, { input: `${PASSWORD}\n` });
  return { ...server, ...mine, ok, signIn };
}

test("guests can read", async (t) => {
  const { ok } = await setup(t);
  assert.match(await ok("feed"), /#1 Ann · new here · general .*\n {2}who's up for a movie night\? ▒▒▒/);
  assert.match(await ok("post", "1", "--spoilers"), /the dog lives[\s\S]*#2 Bob[\s\S]*me!!/);
  assert.equal(JSON.parse(await ok("post", "1", "--json")).id, 1);
});

test("signing in, writing and signing out", async (t) => {
  const { ok, run, signIn, home, forum } = await setup(t);
  assert.match(await signIn("Ann"), /hi Ann/);
  const file = join(home, "wempos-forum", "sessions.json");
  assert.ok(!readFileSync(file, "utf8").includes(PASSWORD), "the password isn't kept");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(!(await ok("me")).includes("csrf"));
  assert.match((await run(["signin", "Bob"])).trouble, /already signed in as Ann/);

  await ok("post", "new", "hello from", "the terminal", "--board", "help");
  const [post] = forum.run("SELECT id, body, board FROM posts ORDER BY id DESC LIMIT 1");
  assert.deepEqual({ ...post, id: 0 }, { id: 0, body: "hello from the terminal", board: "help" });
  await ok("reply", String(post.id), "-", { input: "two\nlines\n" });
  assert.equal(forum.run("SELECT body FROM posts WHERE parent_id = ?", post.id)[0].body, "two\nlines");
  await ok("like", "3");
  await ok("poll", "new", String(post.id), "tea?", "--option", "yes", "--option", "no");
  assert.match(await ok("post", String(post.id)), /tea\?\n {2}\[\d+\] yes \(0 votes\)/);
  await ok("follow", "Bob");
  assert.match(await ok("following"), /Bob/);
  await ok("wall", "write", "Bob", "hi neighbour");
  assert.match(await ok("wall", "Bob"), /hi neighbour/);

  const unsure = await run(["post", "delete", String(post.id)]);
  assert.equal(unsure.code, 1);
  assert.match(unsure.trouble, /add --yes/);
  await ok("post", "delete", String(post.id), "--yes");
  assert.equal(forum.run("SELECT COUNT(*) AS n FROM posts WHERE id = ? AND visibility = 'public'", post.id)[0].n, 0);

  assert.match(await ok("signout"), /signed out/);
  assert.equal(forum.run("SELECT COUNT(*) AS n FROM sessions WHERE user_id = 3").at(0).n, 1, "only the test's own session is left");
  assert.match((await run(["like", "3"])).trouble, /sign in/);
});

test("quoting puts their words on top, and sharing gives a link", async (t) => {
  const { ok, run, signIn, forum, site } = await setup(t);
  assert.equal(await ok("share", "2"), `${site}/posts/2\n`);
  assert.match(await ok("share", "1", "bluesky"), /^https:\/\/bsky\.app\/intent\/compose\?text=who/);
  await signIn("Ann");
  await ok("quote", "2", "same here");
  await ok("quote", "1", "-", "--part", "movie night", { input: "yes\n" });
  assert.deepEqual(forum.run("SELECT parent_id, body FROM posts WHERE id > 3 ORDER BY id").map((row) => ({ ...row })), [
    { parent_id: 1, body: "> @Bob: me!!\nsame here" }, { parent_id: 1, body: "> @Ann: movie night\nyes" },
  ]);
  assert.match((await run(["quote", "1", "-"])).trouble, /nothing was written/);
  assert.match((await run(["quote", "1", "hi", "--part", "the dog"])).trouble, /isn't in the post/);
});

test("a wrong password says so and keeps nothing", async (t) => {
  const { run, ok } = await setup(t);
  const { code, trouble } = await run(["signin", "Ann"], { input: "nope nope nope\n" });
  assert.equal(code, 1);
  assert.ok(trouble.trim() && !trouble.includes("    at "), trouble);
  assert.equal(JSON.parse(await ok("me", "--json")).user, null);
});

test("two-step sign-in is switched on, asked for and off again", async (t) => {
  const { ok, run, signIn, forum } = await setup(t);
  await signIn("Bob");
  const { secret } = JSON.parse(await ok("2fa", "on", "--json", { input: `${PASSWORD}\n` }));
  await ok("2fa", "confirm", { input: `${totpNow(secret)}\n` });
  await ok("signout");
  forum.run("DELETE FROM totp_used_steps");
  assert.equal((await run(["signin", "Bob"], { input: `${PASSWORD}\n000000\n` })).code, 1);
  assert.match(await ok("signin", "Bob", { input: `${PASSWORD}\n${totpNow(secret)}\n` }), /hi Bob/);
  forum.run("DELETE FROM totp_used_steps");
  await ok("2fa", "off", "--yes", { input: `${PASSWORD}\n${totpNow(secret)}\n` });
  assert.match(await ok("security", "--json"), /"totpEnabled": false/);
});

test("pictures go up and come down", async (t) => {
  const { ok, run, signIn, home, forum } = await setup(t);
  await signIn("Ann");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  writeFileSync(join(home, "dot.png"), png);
  await ok("post", "new", "look", "--picture", "dot.png");
  const [{ id }] = forum.run("SELECT id FROM attachments");
  assert.match((await run(["post", "new", "look", "--picture", "gone.png"])).trouble, /no such file/);
  assert.equal((await forum.admin(`admin/attachments/${id}/approve`, "POST", {})).status, 200);
  await ok("picture", id, "--out", "back.png");
  assert.ok(existsSync(join(home, "back.png")));
  assert.match((await run(["picture", id, "--out", "back.png"])).trouble, /already there/);
  // The forum picks a name, but never which of your files goes.
  const name = (await run(["picture", id])).trouble.replace(/^saved /, "").trim();
  writeFileSync(join(home, name), "mine");
  assert.match((await run(["picture", id, "--yes"])).trouble, /already there/);
  assert.equal(readFileSync(join(home, name), "utf8"), "mine");
  await ok("picture", id, "--out", name, "--yes");
  assert.notEqual(readFileSync(join(home, name), "utf8"), "mine");
  await ok("me", "export", "--out", "mine.json");
  assert.equal(JSON.parse(readFileSync(join(home, "mine.json"), "utf8")).formatVersion, 1);
  assert.equal(statSync(join(home, "mine.json")).mode & 0o777, 0o600, "nobody else here reads your data");
});

test("a piped password never ends up in a text", async (t) => {
  const { run, seen } = await setup(t);
  for (const typed of [["appeal", "Bob"], ["appeal", "Bob", "-"]]) {
    const { code, trouble } = await run(typed, { input: `${PASSWORD}\n123456\n` });
    assert.equal(code, 1);
    assert.match(trouble, /nobody's here to answer that/);
  }
  assert.ok(!seen.some(({ method }) => method === "POST"), "nothing was sent");
});

/** A forum that only gives these answers: `reply(request)` gives the text of one. */
async function pretend(t, reply) {
  const server = createServer((request, response) => {
    request.resume();
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(reply(request));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const mine = computer(`http://127.0.0.1:${server.address().port}`, program);
  t.after(() => { mine.remove(); server.closeAllConnections(); server.close(); });
  return { ...mine, site: `http://127.0.0.1:${server.address().port}` };
}

test("a program that's still busy leaves a newer sign-in alone", async (t) => {
  let whileItWaits = () => {};
  const { run, home, site } = await pretend(t, () => { whileItWaits(); return '{"user":null,"csrfToken":"late"}'; });
  const file = join(home, "wempos-forum", "sessions.json");
  const keep = (cookie) => writeFileSync(file, JSON.stringify({ [site]: { cookie } }));
  mkdirSync(join(home, "wempos-forum"));
  keep("old");
  whileItWaits = () => keep("new");
  assert.equal((await run(["me"])).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { [site]: { cookie: "new" } });
});

test("a cut-off answer to something you sent says to look first", async (t) => {
  const { run } = await pretend(t, ({ method }) => (method === "GET" ? '{"user":null,"csrfToken":"a"}' : '{"id":'));
  assert.match((await run(["post", "new", "hi"])).trouble, /check if it went through/);
});

test("an answer can't give the terminal orders", async (t) => {
  const { run } = await pretend(t, () => JSON.stringify({ id: "1\u001b]0;x\u0007", body: "a\u009b31m\u202eb", createdAt: "\u001b[2J", "k\u001b[1m": "v" }));
  // eslint-disable-next-line no-control-regex
  const orders = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e]/;
  for (const typed of [["post", "1"], ["me"]]) {
    assert.doesNotMatch((await run(typed)).out, orders);
    const { out } = await run([...typed, "--json"]);
    assert.doesNotMatch(out, orders);
    assert.equal(JSON.parse(out).body, "a\u009b31m\u202eb");
  }
});

test("the captcha for apps is done on the way", async (t) => {
  const { ok, signIn, seen } = await setup(t, { env: { CAPTCHA: "altcha", ALTCHA_SECRET: "a test secret that is long enough", ALTCHA_DIFFICULTY: "2000" } });
  assert.match(await signIn("Ann"), /hi Ann/);
  assert.match(await ok("feed"), /movie night/);
  assert.ok(seen.every(({ headers }) => headers["x-wempo-client"]?.startsWith("cli-")), "it always says what it is");
});

/** Anubis, when it doesn't know somebody yet. */
const ANUBIS = { getByName: () => ({ fetch: async () => new Response("", { status: 401 }) }) };

test("with the browser captcha on, guests get the reading page and an honest no", async (t) => {
  const { ok, run, seen } = await setup(t, { env: { CAPTCHA: "anubis", ANUBIS } });
  assert.match(await ok("feed"), /movie night/);
  assert.match(await ok("post", "1"), /me!!/);
  const { code, trouble } = await run(["signin", "Ann"], { input: `${PASSWORD}\n` });
  assert.equal(code, 1);
  assert.match(trouble, /browser captcha/);
  assert.ok(!seen.some(({ path }) => path === "/api/auth/login"), "the password was never sent");
});

/** A forum with signing in through the website on, behind the browser captcha like the live one. */
async function websiteSignIn(t) {
  const all = await setup(t, { env: { CAPTCHA: "anubis", ANUBIS } });
  all.forum.switchOn("app-sign-in");
  all.forum.switchOn("user-api-keys");
  /** Somebody says yes on the website. */
  const approve = async (asker, asked, proof) => {
    const { status, body } = await asker("app-signin/approve", "POST", { ...Object.fromEntries(asked), ...proof });
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  };
  return { ...all, approve };
}

const pageIn = (out) => /http:\/\/\S+\/app-signin\?\S+/.exec(out)?.[0];
const answerIn = ({ to }) => Object.fromEntries(new URL(to).searchParams);
const REDEEM = "/api/app-signin/redeem";

/** Starts signing in over ssh; `answer(page)` gives what somebody types then. */
function typing(run, answer) {
  let out = "";
  let isAsked = false;
  return run(["signin"], {
    env: { DISPLAY: ":9", SSH_CONNECTION: "1 2 3 4" }, input: null,
    onOut: async (part, { stdin }) => {
      out += part;
      if (isAsked || !pageIn(out) || !out.endsWith("\n")) return;
      isAsked = true;
      stdin.end(await answer(new URL(pageIn(out)).searchParams));
    },
  });
}

/** Starts signing in with a browser here; `answer(page, back)` plays the browser. */
async function inBrowser(run, typed, answer) {
  let out = "";
  let page;
  let playing;
  const ended = await run(typed, {
    env: { DISPLAY: ":9" },
    onOut: (part, child) => {
      out += part;
      if (page || !pageIn(out) || !out.endsWith("\n")) return;
      page = new URL(pageIn(out));
      playing = answer(page.searchParams, (query, path = "/", options = {}) => fetch(`http://127.0.0.1:${page.searchParams.get("port")}${path}?${new URLSearchParams(query)}`, options));
      // Or it would wait for a browser that broke.
      playing.catch(() => child.kill());
    },
  });
  await playing;
  return { ...ended, page };
}

test("signing in through the website, with the browser coming back", async (t) => {
  const { forum, ok, run, approve, seen } = await websiteSignIn(t);
  const { code, out, trouble, page } = await inBrowser(run, ["signin"], async (asked, back) => {
    const { code: good, state } = answerIn(await approve(forum.ann, asked));
    assert.equal((await back({ code: good, state: "x".repeat(32) })).status, 404, "somebody else's answer doesn't count");
    assert.equal((await back({ code: good })).status, 404);
    assert.equal((await back({ state })).status, 404);
    assert.equal((await back({ code: good, state }, "/other")).status, 404);
    const last = await back({ code: good, state });
    assert.equal(last.status, 200);
    assert.ok(!(await last.text()).includes(good));
  });
  assert.equal(code, 0, trouble);
  assert.match(out, /hi Ann/);
  assert.equal(page.searchParams.get("desk"), null, "a plain member, unless they ask");
  assert.equal(seen.filter(({ path }) => path === REDEEM).length, 1);

  // Behind the captcha, everything works.
  await ok("post", "new", "from my own terminal", "--board", "general");
  assert.match(await ok("post", "4"), /from my own terminal/);
  assert.match(await ok("apps"), /cli/);
  assert.match((await run(["signin"])).trouble, /already signed in as Ann/);
  assert.match((await run(["keys", "new", "mine", "--scope", "read"])).trouble, /website/);

  // Ended on the website: the way back in is the same.
  forum.run("DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM app_sessions)");
  assert.match((await run(["me"])).trouble, /try just: signin/);
  const again = await inBrowser(run, ["signin"], async (asked, back) => back(answerIn(await approve(forum.bob, asked))));
  assert.match(again.out, /hi Bob/, again.trouble);
  await ok("signout");
  assert.equal(forum.run("SELECT COUNT(*) AS n FROM app_sessions")[0].n, 0);
});

test("signing in through the website, next to others and after a key", async (t) => {
  const { forum, site, run, approve, home, ok } = await websiteSignIn(t);
  // Another command in between can keep a cookie of its own.
  const file = join(home, "wempos-forum", "sessions.json");
  const mixed = await typing(run, async (asked) => {
    const { code } = await approve(forum.ann, asked);
    await run(["feed"]);
    return `NOPE\n${code}\n`;
  });
  assert.match(mixed.out, /hi Ann/, mixed.trouble);
  assert.match(await ok("me"), /Ann/);
  await ok("signout");

  // Two at once: the first one stays, and the second one hears about it.
  const second = await inBrowser(run, ["signin"], async (asked, back) => {
    const first = await inBrowser(run, ["signin"], async (other, home) => home(answerIn(await approve(forum.ann, other))));
    assert.match(first.out, /hi Ann/, first.trouble);
    // A browser can bring other programs' cookies along, a lot of them.
    return back(answerIn(await approve(forum.bob, asked)), "/", { headers: { Cookie: `x=\u00e9${"y".repeat(20_000)}` } });
  });
  assert.equal(second.code, 1);
  assert.match(second.trouble, /at the same time/);
  assert.match(await ok("me"), /Ann/);
  await ok("signout");

  // A key that was deleted doesn't stand in the way.
  writeFileSync(file, JSON.stringify({ [site]: { key: `wk_${"a".repeat(43)}`, me: "1" } }));
  const after = await inBrowser(run, ["signin"], async (asked, back) => back(answerIn(await approve(forum.bob, asked))));
  assert.match(after.out, /hi Bob/, after.trouble);
  assert.ok(!readFileSync(file, "utf8").includes("wk_"));
});

test("the desk is asked for, and no is no", async (t) => {
  const { forum, ok, run, approve, seen } = await websiteSignIn(t);
  const no = await inBrowser(run, ["signin"], (asked, back) => back({ error: "denied", state: asked.get("state") }));
  assert.equal(no.code, 1);
  assert.match(no.trouble, /you said no/);
  assert.ok(!seen.some(({ path }) => path === REDEEM));
  assert.match((await run(["signin", "--desk"], { env: { DISPLAY: ":9", SSH_CONNECTION: "1 2 3 4" } })).trouble, /same computer/);
  assert.match((await run(["signin", "Olu", "--desk"])).trouble, /leave your name out/);

  const proof = { currentPassword: PASSWORD, code: totpNow(STAFF_KEY) };
  const yes = await inBrowser(run, ["signin", "--desk"], async (asked, back) => back(answerIn(await approve(forum.owner, asked, proof))));
  assert.match(yes.out, /hi Olu/, yes.trouble);
  await ok("desk", "log");
});

test("over ssh, or without a screen, you type the website's code", async (t) => {
  const { forum, run, approve } = await websiteSignIn(t);
  const child = await typing(run, async (asked) => {
    assert.equal(asked.get("port"), null);
    const { code } = await approve(forum.ann, asked);
    return `NOPE\n${code.toLowerCase().replace("-", " ")}\n`;
  });
  assert.equal(child.code, 0, child.trouble);
  assert.match(child.out, /hi Ann/);
  assert.match(child.trouble, /isn't right/);

  await run(["signout"]);
  const gone = await typing(run, async () => "NOPE\nNOPE\n");
  assert.equal(gone.code, 1);
  assert.match(gone.trouble, /ran out/);
});

const FILLED = { name: "Ann", member: "3", case: "0123456789" };

test("every command that reads asks for something the forum has", async (t) => {
  const { forum, site } = await setup(t, { env: { REMOVAL_CLOCK: "on", REMOVAL_DRILLS: "on" } });
  for (const { id, enabled, readOnly } of (await forum.owner("admin/modules")).body.modules) {
    if (!enabled && !readOnly) await forum.owner("admin/modules", "PUT", { id, enabled: true });
  }
  assert.ok(site);
  const gone = [];
  for (const { method, path } of readCatalogue().commands) {
    if (!["GET", "SAVE"].includes(method)) continue;
    const filled = path.replace(/^\/api\//, "").replace(/\{(\w+)\}/g, (_, name) => FILLED[name] ?? (/\/(?:attachments|gifs)\//.test(path) ? "00000000-0000-4000-8000-000000000000" : "1"));
    const { status, body } = await forum.owner(filled);
    if (status === 405 || body?.code === "api_not_found") gone.push(`${path}: ${status}`);
  }
  assert.deepEqual(gone, []);
});

test("only this computer may go without https", () => {
  assert.equal(siteOrigin("wempos-forum.com/c/help"), "https://wempos-forum.com");
  assert.equal(siteOrigin("http://localhost:8787"), "http://localhost:8787");
  assert.throws(() => siteOrigin("http://wempos-forum.com"), /https/);
  assert.throws(() => siteOrigin("file:///etc/passwd"), /isn't a website/);
});

/** A small stand-in for an older forum: `answer(request, body)` gives { status, json, cookie }. */
async function olderForum(t, answer) {
  const seen = [];
  const server = createServer(async (incoming, outgoing) => {
    const parts = [];
    for await (const part of incoming) parts.push(part);
    const text = Buffer.concat(parts).toString();
    const request = { method: incoming.method, path: incoming.url, headers: incoming.headers, body: text ? JSON.parse(text) : undefined };
    seen.push(request);
    const { status = 200, json, cookie } = answer(request) ?? { status: 404, json: { error: "That API endpoint does not exist." } };
    outgoing.writeHead(status, { "Content-Type": "application/json", ...(cookie && { "Set-Cookie": cookie }) });
    outgoing.end(JSON.stringify(json));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { site: `http://127.0.0.1:${server.address().port}`, seen };
}

test("another forum has its own sign-in, and nothing of one goes to the other", async (t) => {
  const { ok, run, site, seen, home } = await setup(t);
  const elsewhere = { WEMPOS_FORUM_SITE: "" };
  const second = await startForum();
  t.after(second.close);
  assert.match(await ok("forums", { env: elsewhere }), /^\* https:\/\/wempos-forum\.com/);
  await ok("forums", "add", site, { env: elsewhere });
  await ok("signin", "Ann", { input: `${PASSWORD}\n`, env: elsewhere });
  assert.match(await ok("forums", "add", second.site, { env: elsewhere }), /sign in with/);
  assert.equal(JSON.parse(await ok("me", "--json", { env: elsewhere })).user, null);
  await ok("signin", "Bob", { input: `${PASSWORD}\n`, env: elsewhere });
  const kept = JSON.parse(readFileSync(join(home, "wempos-forum", "sessions.json"), "utf8"));
  assert.notEqual(kept[site].cookie, kept[second.site].cookie);
  assert.ok(!JSON.stringify(second.seen).includes(kept[site].cookie) && !JSON.stringify(seen).includes(kept[second.site].cookie));
  assert.ok(!JSON.stringify(second.seen).includes(kept[site].csrf));

  assert.doesNotMatch(await ok("forums", "use", site, { env: elsewhere }), /sign in with/);
  assert.match(await ok("me", { env: elsewhere }), /Ann/);
  await ok("forums", "remove", site, { env: elsewhere });
  assert.ok(!readFileSync(join(home, "wempos-forum", "sessions.json"), "utf8").includes(site));
  assert.match((await run(["forums", "use", site], { env: elsewhere })).trouble, /don't know/);
  assert.match(await ok("forums", { env: elsewhere }), /^\* https:\/\/wempos-forum\.com/);
});

test("an older forum: its cookie name, its token without a code, its captcha, and what it lacks", async (t) => {
  let token = "first";
  let isStaleOnce = true;
  const salt = "salt?expires=9999999999";
  const old = await olderForum(t, ({ method, path, headers, body }) => {
    const isIn = headers.cookie === "wempo_session=in";
    switch (`${method} ${path}`) {
      case "GET /api/version": return { json: { version: "5.96.0", commit: "" } };
      case "GET /api/branding": return { json: { name: "An \u001bold\none" } };
      case "GET /api/session": return { json: { user: isIn ? { id: 3, username: "Ann" } : null, csrfToken: token }, cookie: isIn ? undefined : "wempo_session=guest; Path=/; HttpOnly" };
      case "GET /api/altcha/challenge": return { json: { algorithm: "SHA-256", salt, maxnumber: 50, signature: "s", challenge: createHash("sha256").update(`${salt}7`).digest("hex") } };
      case "POST /api/auth/login":
        if (!body.altcha) return { status: 403, json: { error: "Human verification is required." } };
        assert.equal(JSON.parse(Buffer.from(body.altcha, "base64").toString()).number, 7);
        return { json: { user: { id: 3 }, csrfToken: token }, cookie: "wempo_session=in; Path=/; HttpOnly" };
      case "PUT /api/posts/1/reaction":
        if (isStaleOnce) { isStaleOnce = false; token = "second"; return { status: 403, json: { error: "Your security token is out of date. Reload the page and try again." } }; }
        assert.deepEqual([headers["x-csrf-token"], headers.cookie], ["second", "wempo_session=in"]);
        return { json: { ok: true } };
      default: return undefined;
    }
  });
  const env = { WEMPOS_FORUM_SITE: "" };
  const mine = computer(old.site, program);
  t.after(mine.remove);
  const run = async (typed, input) => { const { code, out, trouble } = await mine.run(typed, { env, input }); return { code, said: out + trouble }; };
  assert.match((await run(["forums", "add", old.site])).said, /version 5\.96\.0/);
  assert.match((await run(["forums"])).said, /\n\* http.* {2}An old · version 5\.96\.0\n$/);
  assert.match((await run(["signin", "Ann"], `${PASSWORD}\n`)).said, /hi Ann/);
  assert.equal((await run(["like", "1"])).code, 0);
  const asked = old.seen.length;
  const { said } = await run(["top"]);
  assert.match(said, /this forum runs 5\.96\.0\. that came with 5\.1XTENDED/);
  // Only asked whether it's still that old, never for what it lacks.
  assert.deepEqual(old.seen.slice(asked).map(({ path }) => path), ["/api/version"]);
  assert.match((await run(["help", "wiki"])).said, /doesn't have it/);
  assert.match((await run(["leaderboard", "week"])).said, /doesn't have|too|more than|came with/);
  assert.match((await run(["help"])).said, /newer commands aren't here/);
});

test("something that isn't a Wempo's Forum doesn't get added", async (t) => {
  const other = await olderForum(t, () => ({ json: { hello: "there" } }));
  const mine = computer(other.site, program);
  t.after(mine.remove);
  const { code, trouble } = await mine.run(["forums", "add", other.site]);
  assert.equal(code, 1);
  assert.match(trouble, /doesn't look like a Wempo's Forum/);
  assert.match((await mine.run(["forums"], { env: { WEMPOS_FORUM_SITE: "" } })).out, /^\* https:\/\/wempos-forum\.com\n$/);
});
