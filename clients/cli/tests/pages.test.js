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

// The answers that get a page of their own, like a profile: Node only.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { modelLanguage as siteLanguage } from "../../../public/js/shared/translate-languages.js";
import { BOARDS, betterBoard } from "../src/boards.js";
import { readCatalogue } from "../src/commands.js";
import { DESK_PAGES, NUMBER_PAGES } from "../src/desk.js";
import { SOCIALS, badgeFor } from "../src/pages.js";
import { sanitizeImage } from "../src/pictures.js";
import { languageOf, modelLanguage } from "../src/translate.js";
import { drawText, wrap } from "../src/text.js";
import { relativeTime } from "../src/show.js";
import { BOARDS as SITE_BOARDS } from "../../../public/js/shared/boards.js";
import { betterBoard as siteBoard } from "../../../public/js/read/board-hint.js";
import { SOCIALS as SITE_SOCIALS } from "../../../public/js/members/socials.js";
import { badgeFor as siteBadge } from "../../../public/js/members/profile-top.js";
import { sanitizeImage as siteSanitize } from "../../../api/core/images.js";
import { PASSWORD, STAFF_KEY, setup } from "./server.js";
import { totpNow } from "./totp.js";

const english = JSON.parse(readFileSync(new URL("../../../public/locales/en.json", import.meta.url), "utf8"));

test("boards, badges and socials are the website's", () => {
  assert.deepEqual(Object.keys(BOARDS).toSorted(), Object.keys(SITE_BOARDS).toSorted());
  for (const [slug, { key, label, blurb }] of Object.entries(BOARDS)) {
    assert.equal(label, key ? english[`boards.${key}Label`] : SITE_BOARDS[slug].label, slug);
    assert.equal(blurb, key ? english[`boards.${key}Blurb`] : SITE_BOARDS[slug].blurb, slug);
  }
  for (const text of ["short", "i have a suggestion for the forum", "how do i change my picture please", "working on my game with godot now", "look what i made this weekend, a drawing", "just a normal day here for me"]) {
    assert.deepEqual(betterBoard(text), siteBoard(text)?.[0] ?? null, text);
  }
  for (const total of [0, 19, 20, 100, 999, 1000, 10_000]) assert.equal(badgeFor(total), siteBadge(total));
  assert.deepEqual(SOCIALS.map(({ key, name }) => [key, name]), SITE_SOCIALS.map(({ key, name }) => [key, name]));
  for (const [index, { url }] of SOCIALS.entries()) {
    const theirs = SITE_SOCIALS[index];
    for (const handle of ["wempo", "a/b", "x y", "a.b-c_d", "1234567890123456789012"]) assert.equal(url(handle), theirs.url && theirs.pattern.test(handle) ? theirs.url(handle) : null, `${theirs.key} ${handle}`);
  }
});

test("a photo loses what the camera wrote in it, like on the server", () => {
  const segment = (marker, text) => [0xff, marker, 0, text.length + 2, ...Buffer.from(text)];
  const photo = Uint8Array.from([0xff, 0xd8, ...segment(0xe1, "Exif gps here"), ...segment(0xdb, "table"), ...segment(0xfe, "comment"), ...segment(0xda, "ab"), 1, 2, 3, 0xff, 0xd9]);
  const clean = sanitizeImage(photo);
  assert.ok(!Buffer.from(clean.bytes).includes("gps"));
  assert.deepEqual(clean, siteSanitize(photo));
  assert.equal(sanitizeImage(Uint8Array.from(Buffer.from("not a picture at all"))), null);
});

test("a post older than a week has its date, or all of them do", () => {
  const now = Date.parse("2027-01-15T12:00:00Z") / 1000;
  assert.equal(relativeTime("2027-01-09T12:00:00Z", now), "6d ago");
  assert.equal(relativeTime("2027-01-08T12:00:00Z", now), "Jan 8, 2027");
  assert.match(relativeTime("2027-01-15T11:00:00Z", now, undefined, true), /^January 15, 2027 at \d+:00/);
  assert.equal(relativeTime(now + 9 * 86400, now), "in 1w");
});

test("names and tags are links in a terminal that has them", () => {
  const [line] = drawText("hi @Ann in #help", { site: "https://forum.test" });
  assert.match(line, /\u001b\]8;;https:\/\/forum\.test\/users\/Ann\u001b\\/); // eslint-disable-line no-control-regex
  assert.match(line, /\u001b\]8;;https:\/\/forum\.test\/c\/help\u001b\\/); // eslint-disable-line no-control-regex
  assert.equal(wrap(line, 80).length, 1);
  assert.ok(!drawText("hi @Ann")[0].includes("]8;"));
});

test("a board says what it's for, and ideas have their place", async (t) => {
  const { ok, forum } = await setup(t);
  assert.match(await ok("boards"), /help +help & bugs\n +something broke/);
  assert.match(await ok("board", "general"), /^general chatter\n {2}everyday chatter/);
  forum.post(10, 3, { body: "a dark mode", board: "suggestions" });
  assert.match(await ok("board", "suggestions"), /#10 Ann · rank 1 by votes/);
  assert.ok(JSON.parse(await ok("board", "general", "--json")).posts.length);
});

test("a long post is folded in a list, not when you open it", async (t) => {
  const { ok, forum } = await setup(t);
  forum.post(10, 3, { body: Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n") });
  const list = await ok("feed");
  assert.match(list, /line 14\n {2}\.\.\. there's more: post 10/);
  assert.ok(!list.includes("line 15"));
  assert.match(await ok("post", "10"), /line 30/);
});

test("banners go away until there's a new one", async (t) => {
  const { ok, forum } = await setup(t);
  for (const id of ["banner", "welcome"]) await forum.owner("admin/modules", "PUT", { id, enabled: true });
  await forum.owner("admin/banner", "PUT", { postId: 1 });
  assert.match(await ok("home"), /on top/);
  await ok("banner", "hide");
  await ok("welcome", "hide");
  const home = await ok("home");
  assert.doesNotMatch(home, /on top/);
  await forum.owner("admin/banner", "PUT", { postId: 3 });
  assert.match(await ok("home"), /on top.*post 3/);
});

test("an open post has its tags, its answer, and what's new since last time", async (t) => {
  const { ok, signIn, forum } = await setup(t);
  await forum.owner("admin/modules", "PUT", { id: "discourse-solved", enabled: true });
  forum.post(10, 3, { body: "how do i do this?", board: "help" });
  forum.post(11, 4, { parent: 10, body: "like this", board: "help" });
  await signIn("Ann");
  assert.doesNotMatch(await ok("post", "10"), /new since/);
  await ok("solve", "10", "11");
  forum.post(12, 4, { parent: 10, body: "or like that", board: "help" });
  const seen = await ok("post", "10");
  assert.match(seen, /#10 .*solved/);
  assert.match(seen, /#11 .*the answer/);
  assert.match(seen, /new since you were last here\n+#12/);
  assert.match(await ok("board", "help"), /#10 .*solved/);
});

test("a profile looks like one", async (t) => {
  const { ok, signIn, forum } = await setup(t);
  await forum.owner("admin/modules", "PUT", { id: "discourse-narrative-bot", enabled: true });
  await signIn("Ann");
  await ok("me", "edit", "--bio", "hi, i'm Ann", "--flair", "tea", "--socials", '{"github":"annie"}');
  await ok("me", "status", "making tea", "--emoji", "🍵");
  const mine = await ok("member", "Ann");
  assert.match(mine, /^Ann · tea · new forumer\n🍵 making tea\n/);
  assert.match(mine, /1 post · 0 replies\nmember since \w+ \d+, \d{4}\n/);
  assert.match(mine, /hi, i'm Ann/);
  assert.match(mine, /GitHub: annie {2}https:\/\/github\.com\/annie/);
  assert.match(mine, /next badge: standard forumer \(1 of 20\)/);
  assert.match(mine, /recent posts\n {2}#1 .*movie night/);
  assert.match(await ok("me"), /^Ann, a member\n/);
  assert.match(await ok("security"), /two-step sign-in is off/);
  assert.match(await ok("me", "start"), /1? of 5 done[\s\S]*☑ write a short bio/);
});

test("the desk says what waits where", async (t) => {
  const { ok, forum } = await setup(t);
  await forum.bob("posts/1/reports", "POST", { reason: "spam" });
  await ok("signin", "Olu", { input: `${PASSWORD}\n${await totpNow(STAFF_KEY)}\n` });
  assert.match(await ok("desk"), /1 +reported posts +desk reports\n/);
});

test("writing: a hint for the board, where it is, a box to tick, code to copy", async (t) => {
  const { ok, run, signIn, forum } = await setup(t);
  await signIn("Ann");
  const { out, trouble } = await run(["post", "new", "how do i change my picture? can't figure it out"]);
  assert.match(out, /it's up: http:\/\/127\.0\.0\.1:\d+\/posts\/4/);
  assert.match(trouble, /try help & bugs\?/);
  await forum.owner("admin/modules", "PUT", { id: "checklist", enabled: true });
  await ok("post", "edit", "1", "- [ ] milk\n- [ ] bread");
  assert.match(await ok("post", "tick", "1", "2"), /☐ milk|\[ \] milk[\s\S]*\[x\] bread/);
  await ok("post", "edit", "1", "see\n```js\nlet a = 1;\n```\nand\n```\nb\n```");
  assert.equal(await ok("post", "code", "1"), "let a = 1;\n");
  assert.equal(await ok("post", "code", "1", "2"), "b\n");
});

test("what you wrote in the editor comes back when it didn't go up", async (t) => {
  const { home } = await setup(t);
  const { keepDraft, takeDraft } = await import("../src/drafts.js");
  const before = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = home;
  t.after(() => { if (before === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = before; });
  const cli = { site: "https://forum.test", forum: { me: 3 }, has: () => false };
  await keepDraft(cli, "reply:4", "half a thought");
  assert.equal(await takeDraft(cli, "reply:4"), "half a thought");
  await keepDraft(cli, "reply:4", "");
  assert.equal(await takeDraft(cli, "reply:4"), "");
});

test("a link to this forum opens it here", async (t) => {
  const { ok, run, site } = await setup(t);
  assert.match(await ok(`${site}/posts/1`), /movie night/);
  assert.match(await ok(`${site}/c/updates`), /forum news[\s\S]*command line/);
  assert.match(await ok(`${site}/users/Ann`), /^Ann/);
  assert.match((await run([`${site}/users/%E0`])).trouble, /isn't a link/);
  assert.match(await ok("terms"), /terms/i);
  assert.match(await ok("source"), /^https:\/\/github\.com\/Wempo-s-Silly-Projects\/wempos-forum$/m);
  assert.match(await ok("feeds"), /\/feed\.xml/);
});

const asOwner = async (ok) => ok("signin", "Olu", { input: `${PASSWORD}\n${await totpNow(STAFF_KEY)}\n` });

test("the settings say what they do", async (t) => {
  const { ok } = await setup(t);
  await asOwner(ok);
  const all = await ok("desk", "settings");
  assert.match(all, /\n {2}on +polls +\S/);
  assert.doesNotMatch(all, /modules\./, "no names of texts");
  const found = await ok("desk", "settings", "welcome banner");
  assert.ok(found.split("\n").length < all.split("\n").length && found.includes("welcome"));
  assert.match(await ok("desk", "settings", "set", "wall", "false"), /^off +wall +/);
  assert.match(await ok("desk", "settings", "--changed"), /off +wall/);
  assert.doesNotMatch(await ok("desk", "settings", "--changed"), /polls/);
  assert.match(await ok("desk", "modules", "set", "wall", "on"), /^on +wall +/);
  assert.match(await ok("desk", "modules", "wall"), /on +wall/);
  assert.match(await ok("desk", "settings", "no such thing at all"), /nothing matches that/);
});

test("invites, the owner's chair and a member's own link", async (t) => {
  const { ok, forum, site, signIn } = await setup(t);
  await signIn("Ann");
  assert.equal((await ok("me", "invite")).trim(), `${site}/join?ref=Ann`);
  assert.match(await ok("upgrade", "status"), /old account\. move it before .*: upgrade|up to date/);
  await ok("signout");
  for (const id of ["invite-codes", "community-import"]) await forum.owner("admin/modules", "PUT", { id, enabled: true });
  await asOwner(ok);
  assert.match(await ok("desk", "invites", "new", "--uses", "2"), new RegExp(`${site}/signin\\?invite=\\S+`));
  assert.match(await ok("owner"), /nobody's handing the forum over right now/);
  assert.match(await ok("import"), /nothing's being brought in right now/);
  assert.match(await ok("member", "Bob"), /staff: desk member Bob/);
});

test("languages are told apart like on the website", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const rules = (path) => read(path).split("// Shorter texts are guesses.")[1].split("\nlet profiles = null;")[0].trimEnd();
  assert.equal(rules("../src/translate.js"), rules("../../../public/js/read/lang-detect.js"), "copy the rules of public/js/read/lang-detect.js to clients/cli/src/translate.js");
  for (const file of ["data", "expressions"]) {
    const hash = createHash("sha384").update(read(`../src/vendor/franc-min/${file}.js`)).digest("base64");
    assert.ok(read("../../../public/index.html").includes(`franc-min@6.2.0/${file}.js": "sha384-${hash}"`), `${file}.js is the website's`);
  }
  for (const tag of ["pt-BR", "zh-Hant", "nb", "iw", "es"]) assert.equal(modelLanguage(tag), siteLanguage(tag));
});

test("a post in another language is translated, and says so", async (t) => {
  const spanish = "hola a todos, quiero saber cómo puedo cambiar la foto de mi perfil en este foro, gracias por la ayuda";
  assert.equal(await languageOf(spanish), "es");
  assert.equal(await languageOf("hi"), null);
  const { ok, forum, seen, signIn } = await setup(t, { env: { AI: { run: async () => ({ translated_text: "hi everyone, how do I change my picture" }) } } });
  await forum.owner("admin/modules", "PUT", { id: "translate", enabled: true });
  forum.post(20, 4, { body: spanish });
  await signIn("Ann");
  const shown = await ok("post", "20");
  assert.match(shown, /hi everyone, how do I change my picture/);
  assert.match(shown, /translated by AI from Spanish · the original: post 20 --original/);
  assert.match(await ok("post", "20", "--original"), /hola a todos/);
  assert.match(await ok("post", "translate", "20"), /hi everyone/);
  await ok("me", "translate", "off");
  const asked = seen.length;
  assert.match(await ok("post", "20"), /hola a todos/);
  assert.ok(!seen.slice(asked).some(({ path }) => path.includes("translation")));
});

test("every page of the desk and of the numbers says something readable", async (t) => {
  const { ok, forum, signIn } = await setup(t);
  const { modules } = (await forum.owner("admin/modules")).body;
  for (const { id } of modules) await forum.owner("admin/modules", "PUT", { id, enabled: true });
  forum.post(30, 4, { body: "buy my \u001b[31mstuff" });
  await signIn("Ann");
  await ok("report", "30", "spam");
  await ok("signout");
  await asOwner(ok);
  const { commands } = readCatalogue();
  const inputs = { name: "Bob", member: "Bob", username: "Bob" };
  for (const address of [...Object.keys(DESK_PAGES), ...Object.keys(NUMBER_PAGES)]) {
    const [method, path] = address.split(" ");
    if (method !== "GET") continue;
    const command = commands.find((one) => one.method === "GET" && one.path === path);
    assert.ok(command, `${address} has a command`);
    const said = await ok(...command.words, ...command.args.filter(({ isRequired }) => isRequired).map(({ name }) => inputs[name] ?? "1"));
    assert.ok(said.trim(), address);
    assert.doesNotMatch(said, /undefined|NaN|\[object/, address);
    assert.ok(!said.includes("\u001b"), address);
  }
  const reports = await ok("desk", "reports");
  assert.match(reports, /^#1 spam · by Ann · just now\n {2}post 30 by Bob: buy my \[31mstuff\n {2}desk reports solve 1 dismiss · desk reports solve 1 hide_post · desk reports claim 1$/m);
  await ok("desk", "reports", "claim", "1");
  assert.match(await ok("desk", "reports"), /Olu is on it/);
});
