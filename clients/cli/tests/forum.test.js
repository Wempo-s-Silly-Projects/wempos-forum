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
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { totpNow } from "./totp.js";
import { readCatalogue } from "../src/commands.js";
import { siteOrigin } from "../src/forum.js";
import { PASSWORD, computer, startForum } from "./server.js";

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
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(!readFileSync(file, "utf8").includes(PASSWORD), "the password isn't kept");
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
  assert.match(await ok("security"), /totp enabled: no/);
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

const FILLED = { name: "Ann", member: "3", case: "0123456789" };

test("every command that reads asks for something the forum has", async (t) => {
  const { forum, site } = await setup(t);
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
