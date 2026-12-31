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

// The things around reading and writing: the front page, tips, searches, emoji,
// your language, a line that's gone, and API keys.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { solve } from "../src/altcha.js";
import { crashReport } from "../src/crash.js";
import { nextCard } from "../src/newcomer.js";
import { drawBalls, moveBalls, newBalls } from "../src/toy.js";
import { matchLocale } from "../src/words.js";
import { bestNames, isShouting, sentenceCase } from "../src/writing.js";
import * as site from "../../../public/js/members/newcomer.js";
import * as caps from "../../../public/js/write/caps.js";
import { matchLocale as siteLocale } from "../../../public/js/core/i18n.js";
import { bestMatches } from "../../../public/js/write/mentions.js";
import { PASSWORD, STAFF_KEY, computer, program, setup } from "./server.js";
import { totpNow } from "./totp.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("what's copied from the website is still the same", () => {
  for (const [ours, theirs] of [["emoji-data", "write/emoji-data"], ["shortcodes", "shared/shortcodes"], ["locales", "shared/locales"], ["top-menu", "shared/top-menu"]]) {
    assert.equal(read(`../src/${ours}.js`), read(`../../../public/js/${theirs}.js`), `copy public/js/${theirs}.js to clients/cli/src/`);
  }
  const cleaner = (path) => /function startsWith\([^]*?\nexport function sanitizeImage\(bytes\) \{[^]*?\n\}\n/.exec(read(path))[0];
  assert.equal(cleaner("../src/pictures.js"), cleaner("../../../api/core/images.js"), "copy what takes the notes out of pictures from api/core/images.js to clients/cli/src/pictures.js");
  for (const text of ["HI THERE. I AM HERE", "HELLO @ANN SEE https://X.COM/ABC `CODE` OK", "NO", "привет КАК ДЕЛА ТАМ ВСЕ", "你好你好你好你好你好你好"]) {
    assert.equal(isShouting(text), caps.isShouting(text), text);
    assert.equal(sentenceCase(text), caps.sentenceCase(text), text);
  }
  for (const tag of ["pt-BR", "zh-TW", "zh", "sr-Latn-RS", "no", "xx", "", "iw"]) assert.equal(matchLocale(tag), siteLocale(tag), tag);
  assert.equal(matchLocale("es_MX.UTF-8"), "es");
  assert.equal(matchLocale("C.UTF-8"), null);
  const users = ["Annabel", "Joanna", "ann", "Bob"].map((username) => ({ username }));
  assert.deepEqual(bestNames(users, "@Ann"), bestMatches(users, "ann"));
});

test("a new member gets the website's cards on the same days", () => {
  const now = Date.parse("2027-01-15T12:00:00Z");
  const day = 86_400_000;
  for (let age = -1; age < 12; age += 1) {
    for (const onboarding of [undefined, { postCount: 0, profileDefault: true, needsRecoveryEmail: true }, { postCount: 2, profileDefault: false }]) {
      for (const away of [{}, { welcome: now - day }, { welcome: now }, { "onboarding-off": now }, { "tips-2026-11-21": now - 3 * day }]) {
        const user = { joinedAt: new Date(now - age * day).toISOString(), onboarding };
        assert.equal(nextCard(user, away, now, true), site.nextCard(user, away, now, () => true), JSON.stringify({ age, onboarding, away }));
      }
    }
  }
});

test("the front page says hello, and a new member gets one card a day", async (t) => {
  const { ok, signIn, forum } = await setup(t);
  const guest = await ok("home");
  assert.match(guest, /have fun and meet new people!\n {2}welcome to my Forum!/);
  assert.match(guest, /come join the conversation![\s\S]*movie night/);
  forum.run("UPDATE users SET created_at = CAST(strftime('%s','now') AS INTEGER) - 60 WHERE username = 'Ann'");
  await signIn("Ann");
  assert.match(await ok("home"), /pull up a chair :3/);
  assert.match(await ok("tips", "hide"), /all set/);
  assert.match(await ok("tips"), /no card today/);
  assert.match(await ok("tips", "off"), /are off/);
  await ok("tips", "on");
  assert.match(await ok("tour"), /1\/3[\s\S]*3\/3/);
});

test("the owner picks what the front page opens on", async (t) => {
  const { ok, forum, seen } = await setup(t);
  await forum.owner("admin/modules", "PUT", { id: "top-menu", enabled: true });
  await forum.owner("admin/settings", "PUT", { key: "default_homepage", value: "new" });
  await ok("feed");
  await ok("feed");
  assert.equal(seen.filter(({ path }) => path === "/api/posts?sort=new").length, 2);
  assert.equal(seen.filter(({ path }) => path === "/api/site").length, 1, "asked once a day");
});

test("your last searches are kept here, and gone when you sign out", async (t) => {
  const { ok, signIn, home } = await setup(t);
  await ok("search", "tea");
  assert.match(await ok("searches"), /haven't searched/, "a guest's aren't kept");
  await signIn("Ann");
  for (const query of ["one", "two", "ONE", "3", "4", "5", "6", "7", "8", "9"]) await ok("search", query);
  assert.equal(await ok("searches"), "9\n8\n7\n6\n5\n4\n3\nONE\n");
  await ok("searches", "clear");
  await ok("search", "secret plan");
  await ok("signout");
  assert.ok(!readFileSync(join(home, "wempos-forum", "memory.json"), "utf8").includes("secret plan"));
});

test("names and emoji are easy to find", async (t) => {
  const { ok, run, signIn } = await setup(t);
  await signIn("Ann");
  assert.equal(await ok("mention", "@bo"), "@Bob\n");
  assert.equal((await run(["mention", "zzz"])).code, 1);
  assert.match(await ok("emoji", "find", "red", "heart"), /^❤️ {2}red_heart$/m);
  assert.match(await ok("emoji", "find", "trans", "flag"), /^:trans_flag: {2}trans_flag$/m);
  await ok("emoji", "tone", "5");
  assert.match(await ok("emoji", "find", "waving_hand"), /^👋🏿 /m);
  assert.match(await ok("emoji", "find"), /^👋🏿 {2}waving_hand/);
  assert.match(await ok("emoji", "groups"), /^food \(\d+\)$/m);
  assert.match(await ok("emoji", "groups", "pride"), /:bi_flag:/);
  assert.match((await run(["emoji", "tone", "9"])).trouble, /0 \(none\) to 5/);
});

test("what's too long isn't sent, and shouting gets a quiet note", async (t) => {
  const { run, signIn, forum } = await setup(t);
  await signIn("Ann");
  const count = () => forum.run("SELECT COUNT(*) AS n FROM posts")[0].n;
  const before = count();
  assert.match((await run(["post", "new", "a".repeat(4751)])).trouble, /4751 letters, and 4750 is the most/);
  assert.equal(count(), before);
  const { code, trouble } = await run(["post", "new", "WHY IS NOBODY HERE TODAY"]);
  assert.equal(code, 0);
  assert.match(trouble, /mostly capital letters/);
});

test("without a line you read what you opened, and a reply waits its turn", async (t) => {
  const { ok, run, signIn, forum, pull, plug } = await setup(t);
  await signIn("Ann");
  await ok("post", "1");
  await pull();
  const again = await run(["post", "1"]);
  assert.equal(again.code, 0, again.trouble);
  assert.match(again.trouble, /no line right now/);
  assert.match(again.out, /movie night[\s\S]*me!!/);
  assert.equal((await run(["post", "3"])).code, 1, "never opened, so not here");
  assert.match((await run(["reply", "1", "from the train"])).trouble, /your reply waits here/);
  assert.match(await ok("offline"), /1\. to #1: from the train[\s\S]*#1 Ann/);
  await plug();
  assert.match((await run(["feed"])).trouble, /your reply to #1 that waited is up now/);
  await ok("feed");
  assert.deepEqual(forum.run("SELECT body FROM posts WHERE parent_id = 1 AND body LIKE 'from%'").map(({ body }) => body), ["from the train"]);
  assert.doesNotMatch(await ok("offline"), /wait:/);
});

test("a kept post goes when you may not see it any more, or sign out", async (t) => {
  const { ok, signIn, forum, home } = await setup(t);
  const file = join(home, "wempos-forum", "offline.json");
  await signIn("Ann");
  await ok("post", "3");
  assert.match(readFileSync(file, "utf8"), /a command line/);
  forum.run("UPDATE posts SET visibility = 'hidden' WHERE id = 3");
  const kept = JSON.parse(readFileSync(file, "utf8"));
  for (const one of Object.values(kept)) one.checkedAt = 1;
  writeFileSync(file, JSON.stringify(kept));
  await ok("feed");
  assert.doesNotMatch(readFileSync(file, "utf8"), /a command line/);
  await ok("post", "1");
  await ok("signout");
  assert.ok(!existsSync(file) || !readFileSync(file, "utf8").includes("movie"));
});

/** A forum that only gives these answers: `answer(request)` gives { status, json }. */
async function pretend(t, answer) {
  const seen = [];
  const server = createServer((request, response) => {
    request.resume();
    seen.push(request);
    const { status = 200, json } = answer(request);
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(json));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = `http://127.0.0.1:${server.address().port}`;
  const mine = computer(address, program);
  t.after(() => { mine.remove(); server.closeAllConnections(); server.close(); });
  return { ...mine, seen, address };
}

test("the forum speaks your language", async (t) => {
  const spanish = JSON.parse(read("../../../public/locales/es.json"));
  const { run, seen } = await pretend(t, ({ url }) => {
    if (url === "/locales/es.json") return { json: spanish };
    if (url === "/api/version") return { json: { version: "9.0.0" } };
    if (url === "/api/posts/2") return { status: 404, json: { error: "couldn't find that post.", code: "post_not_found" } };
    const at = new Date(Date.now() - 3 * 864e5).toISOString();
    return { json: { id: 1, body: "hola", createdAt: at, editedAt: at, likeCount: 2, replyCount: 1, author: { id: 3, username: "Ann" } } };
  });
  const { out } = await run(["post", "1"], { env: { LANG: "es_MX.UTF-8" } });
  assert.match(out, /hace 3 días/);
  assert.ok(out.includes(spanish["counts.replies.one"].replace("{count}", "1")) && out.includes(spanish["render.edited"]), out);
  assert.equal((await run(["post", "2"], { env: { LANG: "es_MX.UTF-8" } })).trouble.trim(), spanish["errors.postNotFound"]);
  assert.equal(seen.filter(({ url }) => url.startsWith("/locales/")).length, 1, "kept, not asked every time");
  assert.match((await run(["post", "1"])).out, /1 reply/);
  assert.match((await run(["language", "es"])).out, /Español/);
  assert.match((await run(["post", "1"])).out, /hace 3 días/);
  assert.match((await run(["language", "klingon"])).trouble, /isn't in "klingon"/);
  await run(["language", "auto"]);
  assert.match((await run(["post", "1"])).out, /1 reply/);
});

test("the forum's own words and numbers can't give the terminal orders either", async (t) => {
  const order = "\u001b]0;gotcha\u0007";
  const { run } = await pretend(t, ({ url }) => {
    if (url === "/api/version") return { json: { version: "9.0.0" } };
    if (url === "/locales/es.json") return { json: Object.fromEntries(Object.keys(JSON.parse(read("../../../public/locales/es.json"))).map((key) => [key, `x${order}{count}`])) };
    if (url === "/api/session") return { json: { user: null } };
    return { json: { user: { id: 1, username: "Bob", totpEnabled: false, joinedAt: new Date().toISOString() }, unreadNotifications: `3${order}`, steps: [], done: order, total: order } };
  });
  for (const typed of [["member", "Bob"], ["me"], ["me", "start"], ["home"]]) {
    for (const LANG of ["C", "es_MX.UTF-8"]) assert.doesNotMatch((await run(typed, { env: { LANG } })).out, /[\u001b\u0007]/, typed.join(" ")); // eslint-disable-line no-control-regex
  }
});

test("you can always sign out, also when another file here is broken", async (t) => {
  const { ok, run, signIn, home, site } = await setup(t);
  await signIn("Ann");
  const file = (name) => join(home, "wempos-forum", name);
  for (const name of ["offline.json", "memory.json"]) writeFileSync(file(name), "{ not json");
  const { trouble } = await run(["signout"]);
  assert.match(trouble, /offline\.json.*offline\.json\.bad/);
  assert.equal(JSON.parse(readFileSync(file("sessions.json"), "utf8"))[site]?.cookie, undefined);
  assert.equal(readFileSync(file("offline.json.bad"), "utf8"), "{ not json", "what was in it isn't lost");
  await ok("feed");
  writeFileSync(file("sessions.json"), "{ not json");
  assert.match((await run(["feed"])).trouble, /delete it and sign in again/);
});

test("programs that save at the same time don't lose each other's", { skip: Boolean(program) && "keep.rs has its own" }, async (t) => {
  const { home, remove } = computer("http://127.0.0.1:1");
  t.after(remove);
  const keep = new URL("../src/keep.js", import.meta.url).href;
  const env = { ...process.env, XDG_CONFIG_HOME: home };
  const save = (who) => promisify(execFile)(process.execPath, ["--input-type=module", "-e", `
    import { keepSession, remember } from ${JSON.stringify(keep)};
    for (let turn = 0; turn < 40; turn += 1) remember({ ["${who}-" + turn]: turn });
    keepSession("https://${who}.example", { cookie: undefined, changes: { cookie: "${who}" } });
  `], { env });
  await Promise.all(["a", "b", "c", "d"].map(save));
  const kept = (name) => JSON.parse(readFileSync(join(home, "wempos-forum", name), "utf8"));
  assert.equal(Object.keys(kept("memory.json").everybody).length, 160);
  assert.equal(Object.keys(kept("sessions.json")).length, 4);
  // One that crashed while it was saving doesn't stop the rest for good.
  const lock = join(home, "wempos-forum", "lock");
  writeFileSync(lock, "", { flag: "wx" });
  utimesSync(lock, new Date(0), new Date(0));
  await save("e");
  assert.equal(kept("sessions.json")["https://e.example"].cookie, "e");
});

test("an API key signs you in, and never travels with a cookie or shows up", async (t) => {
  const { ok, run, signIn, forum, seen, home, site: address } = await setup(t);
  const { modules } = (await forum.owner("admin/modules")).body;
  for (const id of ["user-api-keys", "member-api"]) if (modules.some((one) => one.id === id)) await forum.owner("admin/modules", "PUT", { id, enabled: true });
  await signIn("Ann");
  const { token } = JSON.parse(await ok("keys", "new", "terminal", "--scope", "whoami", "--scope", "unread", "--json"));
  await ok("signout");
  assert.match((await run(["signin", "--key"], { input: "nope\n" })).trouble, /start with wk_/);
  assert.equal((await run(["signin", "--key"], { input: `wk_${"a".repeat(43)}\n` })).code, 1);
  const from = seen.length;
  assert.match(await ok("signin", "--key", { input: `${token}\n` }), /hi Ann/);
  assert.match(await ok("me"), /Ann/);
  assert.ok(!(await ok("me", "--json")).includes(token));
  assert.ok(seen.slice(from).every(({ headers }) => headers.authorization === `Bearer ${token}` && !headers.cookie));
  assert.ok(JSON.parse(readFileSync(join(home, "wempos-forum", "sessions.json"), "utf8"))[address].key === token);
  await ok("signout");
  assert.ok(!readFileSync(join(home, "wempos-forum", "sessions.json"), "utf8").includes(token));
});

test("posts from other servers, webhooks and Polytoria worlds", async (t) => {
  const { ok, run, signIn, forum, home, site: address } = await setup(t);
  assert.match((await run(["webhooks"])).trouble, /switched off/);
  forum.env.SITE_ORIGIN = address;
  forum.env.WEBHOOK_FETCH = async (href) => (String(href).startsWith("https://cloudflare-dns.com/") ? Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }) : new Response("ok"));
  for (const id of ["fediverse", "webhooks", "poly-worlds"]) forum.switchOn(id);
  forum.run("INSERT INTO fedi_actors (id, domain, handle, name, inbox, fetched_at) VALUES ('https://m.example/u/zed', 'm.example', 'zed@m.example', 'Zed', 'https://m.example/inbox', 1)");
  forum.run("INSERT INTO fedi_remote_posts (ap_id, actor_id, domain, board, root_post_id, parent_post_id, text, status, created_at) VALUES ('https://m.example/1', 'https://m.example/u/zed', 'm.example', 'general', 1, 1, 'hi from **outside**', 'pending', 1799990000)");
  assert.match(await ok("outside", "1"), /nothing here|none/);
  await signIn("Ann");
  assert.equal((await run(["desk", "outside"])).code, 1);
  await ok("me", "outside", "on");
  assert.match(await ok("me", "outside"), /opt out: no/);
  assert.match(await ok("webhooks", "new", "https://hooks.example/in", "--event", "reply.created"), /secret: \S+/);
  const { webhooks: [{ id }] } = JSON.parse(await ok("webhooks", "--json"));
  assert.match(await ok("webhooks", "test", String(id)), /200/);
  await ok("webhooks", "delete", String(id), "--yes");
  const world = join(home, "house.poly");
  writeFileSync(world, '{"root":{}}');
  const { id: post } = JSON.parse(await ok("post", "new", "my world", "--picture", world, "--json"));
  assert.match(await ok("post", String(post)), /Polytoria world/);
  await ok("signout");
  await ok("signin", "Olu", { input: `${PASSWORD}\n${totpNow(STAFF_KEY)}\n` });
  assert.match(await ok("desk", "outside"), /outside #1 Zed \(@zed@m\.example\).*pending/);
  await ok("desk", "outside", "approve", "1");
  assert.match(await ok("outside", "1"), /hi from \*\*outside\*\*/);
  assert.match(await ok("desk", "takedowns"), /nothing here/);
  forum.env.REMOVAL_CLOCK = "on";
  assert.match(await ok("desk", "takedowns"), /open count: 0/);
});

test("a captcha that only wants to keep the computer busy is refused", () => {
  assert.throws(() => solve({ algorithm: "SHA-256", challenge: "0".repeat(64), salt: "a".repeat(5000), maxnumber: 1 }), /doesn't know/);
});

test("a crash report says nothing about you", () => {
  const error = new SyntaxError('Unexpected token in "my password"');
  error.stack = `SyntaxError: Unexpected token in "my password"\n    at readPost (file:///home/ann smith/clients/cli/src/values.js:12:3)\n    at async Cli.run (/home/ann smith/x/cli.js:5:6)\n    at /home/ann smith/y/show.js:1:2`;
  assert.deepEqual(crashReport(error, "cli-node/1"), {
    build: "cli-node/1", kind: "window-error", route: "home", message: "SyntaxError",
    stack: "at readPost (values.js:12:3)\nat Cli.run (cli.js:5:6)\nat ? (show.js:1:2)",
  });
  // Node's own words for a mistake repeat what it was given.
  const typed = "my password";
  const breaks = [() => spawnSync("none", [`${typed}\0`]), () => new Headers({ a: `${typed}\nx` }), () => "a" in typed, () => null[typed]];
  for (const work of breaks) {
    assert.throws(work, (broke) => broke.message.includes(typed) && !JSON.stringify(crashReport(broke, "b")).includes(typed));
  }
});

test("the balls fall and stay in the box", () => {
  let balls = newBalls(40);
  for (let frame = 0; frame < 500; frame += 1) balls = moveBalls(balls, 40, 10);
  assert.ok(balls.every(({ x, y }) => x >= 0 && x <= 39 && y <= 9));
  assert.equal(drawBalls(balls, 40, 10).split("\r\n").length, 10);
});

test("update says when there's something newer", { skip: Boolean(program) && "only the Node version comes from there" }, async (t) => {
  let version = "99.0.0";
  const { run, address } = await pretend(t, () => (version ? { json: { version } } : { status: 404, json: {} }));
  const env = { WEMPOS_FORUM_REGISTRY: address };
  assert.match((await run(["update"], { env })).out, /new version: 99\.0\.0/);
  version = "0.0.1";
  assert.match((await run(["update"], { env })).out, /the newest one/);
  version = "";
  assert.match((await run(["update"], { env })).out, /nothing newer to get/);
});

test("a ban says why, until when, and how to appeal", async (t) => {
  const { run } = await setup(t);
  const { code, trouble } = await run(["signin", "Ban"], { input: `${PASSWORD}\n` });
  assert.equal(code, 1);
  assert.match(trouble, /reason: x\n/);
  assert.match(trouble, /(?:you're back in \d+\w+|no end date)/);
  assert.match(trouble, /appeal <your name>/);
});
