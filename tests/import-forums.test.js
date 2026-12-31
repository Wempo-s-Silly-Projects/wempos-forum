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

// phpBB and XenForo readers (public/js/import-readers/phpbb.js, xenforo.js) and
// their markup conversion, on made-up dumps in tests/fixtures/import-forums/.
// The invariant: every post row comes out as exactly one ImportPost or one
// MissingItem of kind 'post', and a topic's start comes before its replies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBbcode } from "../public/js/import-readers/bbcode.js";
import { convertDiscourseRaw } from "../public/js/import-readers/discourse-markup.js";
import { renderTree } from "../public/js/import-readers/markup.js";
import { canSignIn, dumpTable, EARLIER, insertRows, LATER, NOW } from "./helpers/old-forum.js";
import { bcrypt, hex, phpass, signsIn } from "./helpers/old-hashes.js";
import { convertPhpbbText, readPhpbb } from "../public/js/import-readers/phpbb.js";
import { rows } from "../public/js/import-readers/sql-dump.js";
import { convertXenforoText, readXenforo, xfSlug } from "../public/js/import-readers/xenforo.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/import-forums/${name}`, import.meta.url), "utf8");

/** Re-openable source, cut into small chunks like a browser File stream. */
function source(text, size = 97) {
  return async function* () {
    for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
  };
}

async function run(read, text, options = {}, size) {
  const batches = [];
  for await (const b of read(source(text, size), options)) batches.push(b);
  return {
    batches,
    posts: batches.flatMap((b) => b.posts),
    missing: batches.flatMap((b) => b.missing),
    members: batches.flatMap((b) => b.members),
    places: batches.flatMap((b) => b.places),
  };
}

async function postRowCount(text, table) {
  let n = 0;
  for await (const r of rows(source(text)(), new Set([table]))) n += r.table === table ? 1 : 0;
  return n;
}

/** Every post row is one post or one missing 'post'; nothing twice. */
function assertAccounted(r, rowCount) {
  const ids = [...r.posts.map((p) => p.sourceId), ...r.missing.filter((m) => m.kind === "post").map((m) => m.sourceId)];
  assert.equal(ids.length, rowCount, "imported + missing posts = rows in the dump");
  assert.equal(new Set(ids).size, ids.length, "no post counted twice");
}

/** Starts before replies; replies point at a start that came earlier;
 *  authors and places were sent before (or with) the post. */
function assertOrdered(r) {
  const started = new Set();
  const members = new Set();
  const places = new Set();
  for (const b of r.batches) {
    b.members.forEach((m) => members.add(m.sourceId));
    b.places.forEach((p) => places.add(p.sourceId));
    for (const p of b.posts) {
      if (p.topicId === null) started.add(p.sourceId);
      else assert.ok(started.has(p.topicId), `reply ${p.sourceId} before its topic ${p.topicId}`);
      assert.ok(members.has(p.authorId), `author ${p.authorId} of ${p.sourceId} not sent first`);
      assert.ok(places.has(p.placeId), `place ${p.placeId} of ${p.sourceId} not sent first`);
    }
  }
}

const byId = (r, id) => {
  const p = r.posts.find((x) => x.sourceId === id);
  assert.ok(p, `post ${id}`);
  return p;
};

// ------------------------------------------------------------------ phpBB 3.3

test("phpBB 3.3 backup: every post accounted for, in order", async () => {
  const text = fixture("phpbb33-backup.sql");
  const r = await run(readPhpbb, text, { oldSiteUrl: "https://old.example/forum/" });
  assertAccounted(r, await postRowCount(text, "phpbb_posts"));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2", "3", "5", "4", "8", "11"]);
  const missingPosts = Object.fromEntries(r.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, m.reason]));
  assert.deepEqual(missingPosts, { 6: "unsupported", 7: "unsupported", 9: "unsupported", 10: "empty_message" });
});

test("phpBB 3.3: s9e markup, titles, pinned, old paths", async () => {
  const r = await run(readPhpbb, fixture("phpbb33-backup.sql"), { oldSiteUrl: "https://old.example/forum" });
  const first = byId(r, "1");
  assert.equal(first.body, [
    "**Welcome!**", "",
    "**Hello & welcome** to the [rules](https://example.org/rules) :)", "",
    "> **bob** wrote:", "> old words", "",
    "- one", "- two", "",
    "```", "if (a < b) { x(); }", "```",
  ].join("\n"));
  assert.equal(first.pinned, true);
  assert.equal(first.editedAt, 1700000500);
  assert.deepEqual(first.oldPaths, ["/viewtopic.php?t=1", "/viewtopic.php?f=2&t=1", "/viewtopic.php?p=1"]);
  const reply = byId(r, "2");
  assert.equal(reply.topicId, "1");
  assert.equal(reply.body, 'it\'s me, "bob" *again*\nlook: https://img.example.org/far.png');
  assert.deepEqual(reply.oldPaths, ["/viewtopic.php?p=2"]);
  assert.ok(r.missing.some((m) => m.kind === "image" && m.reason === "unsupported" && m.sourceId === "2"));
  assert.equal(byId(r, "5").body, "**Pics & more**\n\nPost your pictures ~~here~~ please");
});

test("phpBB 3.3: a reply older than its topic start waits for it", async () => {
  const r = await run(readPhpbb, fixture("phpbb33-backup.sql"), { oldSiteUrl: "https://old.example" });
  const ids = r.posts.map((p) => p.sourceId);
  assert.ok(ids.indexOf("5") < ids.indexOf("4"));
  assert.equal(byId(r, "4").topicId, "5");
  assert.equal(byId(r, "11").topicId, "5");
});

test("phpBB 3.3: members, guests, bots, places", async () => {
  const r = await run(readPhpbb, fixture("phpbb33-backup.sql"), { oldSiteUrl: "https://old.example" });
  const m = Object.fromEntries(r.members.map((x) => [x.sourceId, x]));
  assert.equal(m["2"]?.displayName, "Admin & Co");
  assert.equal(m["4"]?.isBot, true);
  assert.equal(m["guest:Drive-by Dave"]?.displayName, "Drive-by Dave");
  assert.equal(byId(r, "3").authorId, "guest:Drive-by Dave");
  assert.equal(m["1"], undefined, "the Anonymous account is not a member");
  assert.equal(m["5"], undefined, "members who never posted are not sent");
  assert.equal(new Set(r.members.map((x) => x.sourceId)).size, r.members.length);
  const places = Object.fromEntries(r.places.map((p) => [p.sourceId, p]));
  assert.deepEqual(places["2"], { sourceId: "2", name: "Announcements", kind: "announcements", category: "General Stuff" });
  assert.equal(places["3"]?.name, "Chit & chat");
  assert.equal(places["4"], undefined, "link forums are skipped");
  assert.equal(places["0"]?.name, "Global announcements");
  assert.equal(byId(r, "8").placeId, "0");
});

test("phpBB 3.3: attachments with and without the old site address", async () => {
  const withUrl = await run(readPhpbb, fixture("phpbb33-backup.sql"), { oldSiteUrl: "https://old.example/forum/" });
  assert.deepEqual(byId(withUrl, "5").images, [
    { sourceId: "1", url: "https://old.example/forum/download/file.php?id=1", filename: "sunset.png", size: 20480, contentType: "image/png" },
  ]);
  assert.equal(byId(withUrl, "4").images[0]?.filename, "cat & dog.jpg");
  assert.ok(withUrl.missing.some((m) => m.kind === "file" && m.reason === "file_not_image" && m.detail === "notes.zip"));
  assert.ok(withUrl.missing.some((m) => m.kind === "embed" && m.sourceId === "11"));
  assert.ok(!JSON.stringify(withUrl).includes("never-posted"), "orphan attachments are ignored");

  const without = await run(readPhpbb, fixture("phpbb33-backup.sql"));
  assert.deepEqual(byId(without, "5").images, []);
  const lost = without.missing.filter((m) => m.reason === "image_fetch_failed");
  assert.deepEqual(lost.map((m) => [m.sourceId, m.detail]).sort(), [["4", "old site address not given"], ["5", "old site address not given"]]);
});

test("phpBB: small batches still keep every invariant", async () => {
  const text = fixture("phpbb33-backup.sql");
  const r = await run(readPhpbb, text, { batchSize: 1 }, 13);
  assert.ok(r.batches.length >= 5);
  assertAccounted(r, await postRowCount(text, "phpbb_posts"));
  assertOrdered(r);
});

test("phpBB: members sign in with their old password", async () => {
  const add = (id, name, hash, convert) => `INSERT INTO phpbb_users (user_id, user_type, username, user_password, user_pass_convert) VALUES (${id}, 0, '${name}', '${hash}', ${convert});\n`;
  const member = async (name, hash, convert = 0) =>
    (await run(readPhpbb, fixture("phpbb33-backup.sql") + add(2, name, hash, convert))).members.find((m) => m.sourceId === "2");
  for (const hash of [bcrypt("pony &amp; co"), phpass("pony &amp; co"), hex("md5", "pony &amp; co")]) {
    const found = await member("Admin &amp; Co", hash);
    assert.equal(found.sourceUsername, "Admin & Co", "the name as it is typed");
    assert.equal(await signsIn(found, "pony & co"), true, found.passwordHash?.scheme);
    assert.equal(await signsIn(found, "pony"), false);
  }
  const old = await member("Admin", phpass(hex("md5", "pony")), 1);
  assert.equal(old.passwordHash.scheme, "phpbb2-phpass");
  assert.equal(await signsIn(old, "pony"), true);
  for (const hash of ["", "*", "$2"]) assert.equal((await member("Admin", hash)).passwordHash, undefined);
});

// ------------------------------------------------------------------ phpBB 3.0

test("phpBB 3.0 mysqldump: prefix found, column-less inserts, every post accounted for", async () => {
  const text = fixture("phpbb30-mysqldump.sql");
  const r = await run(readPhpbb, text);
  assertAccounted(r, await postRowCount(text, "oldbb_posts"));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2", "3"]);
  assert.deepEqual(r.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, m.detail]), [["4", "hidden on old forum"]]);
  assert.equal(byId(r, "3").authorId, "guest:Old Guest");
  assert.equal(r.members.find((m) => m.sourceId === "2")?.displayName, "Zoë");
});

test("phpBB 3.0: [b:uid] BBCode, smilies, magic links, escapes", async () => {
  const r = await run(readPhpbb, fixture("phpbb30-mysqldump.sql"));
  assert.equal(byId(r, "1").body, [
    "**First!**", "",
    "**Bold** and", "",
    "> **Bob** wrote:", "> quoted *it*", "",
    ":) see http://example.com/a?b=1&c=2 literal [b]not bold[/b]", "",
    "- a", "- b", "",
    "```", "x < y [b]", "```", "",
    "[link text](http://example.com/x) http://example.com/p.png",
  ].join("\n"));
  assert.equal(byId(r, "2").body, 'Tab\there, back\\\\slash, 100% "sure", it\'s fine');
  assert.equal(byId(r, "3").body, "**News & notes**\n\nred big under");
});

test("phpBB: an explicit prefix that is wrong fails clearly; none found fails too", async () => {
  await assert.rejects(run(readPhpbb, fixture("phpbb30-mysqldump.sql"), { prefix: "nope_" }), /nope_posts/);
  const r = await run(readPhpbb, fixture("phpbb30-mysqldump.sql"), { prefix: "oldbb_" });
  assert.equal(r.posts.length, 3);
  await assert.rejects(run(readPhpbb, fixture("xenforo2-phpmyadmin.sql")), /phpBB tables/);
});

// ------------------------------------------------------------------ XenForo 2

test("XenForo 2 phpMyAdmin export: every post accounted for, in order", async () => {
  const text = fixture("xenforo2-phpmyadmin.sql");
  const r = await run(readXenforo, text, { oldSiteUrl: "https://xf.example" });
  assertAccounted(r, await postRowCount(text, "xf_post"));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2", "3", "4", "7"]);
  assert.deepEqual(r.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, m.detail]), [
    ["5", "hidden on old forum"], ["6", "topic hidden on old forum"],
  ]);
});

test("XenForo: members sign in with their old password", async () => {
  const php = (fields) => `a:${Object.keys(fields).length}:{${Object.entries(fields).map(([k, v]) => `s:${k.length}:"${k}";s:${v.length}:"${v}";`).join("")}}`;
  const member = async (scheme, data) => (await run(readXenforo, `${fixture("xenforo2-phpmyadmin.sql")}
INSERT INTO \`xf_user_authenticate\` (\`user_id\`, \`scheme_class\`, \`data\`) VALUES (1, '${scheme.replaceAll("\\", "\\\\")}', 0x${Buffer.from(data).toString("hex")});`)).members.find((m) => m.sourceId === "1");
  const salted = (name) => hex(name, hex(name, "pony") + "salt");
  for (const [scheme, fields, known] of [
    ["XF:Core12", { hash: bcrypt("pony") }, "bcrypt"],
    ["XenForo_Authentication_Core12", { hash: bcrypt("pony", "2a") }, "bcrypt"],
    ["XenForo_Authentication_Core", { hash: salted("sha256"), salt: "salt", hashFunc: "sha256" }, "xenforo-sha256"],
    ["XF:Core", { hash: salted("sha1"), salt: "salt", hashFunc: "sha1" }, "xenforo-sha1"],
    // brought in from another forum before
    ["XF:vBulletin", { hash: salted("md5"), salt: "salt" }, "vbulletin"],
    ["XenForo_Authentication_vBulletin", { hash: salted("md5"), salt: "salt" }, "vbulletin"],
    ["XF:vBulletin5", { token: bcrypt(hex("md5", "pony")) }, "vbulletin-bcrypt"],
    ["XF:MyBb", { hash: hex("md5", hex("md5", "salt") + hex("md5", "pony")), salt: "salt" }, "mybb-md5"],
    ["XF:IpsForums3x", { hash: hex("md5", hex("md5", "salt") + hex("md5", "pony")), salt: "salt" }, "invision"],
    ["XF:IpsForums4x", { hash: bcrypt("pony") }, "bcrypt"],
    ["XF:PhpBb3", { hash: bcrypt("pony") }, "phpbb-bcrypt"],
    ["XF:SMF", { username: "ada", hash: hex("sha1", "adapony") }, "smf-sha1"],
  ]) {
    const found = await member(scheme, php(fields));
    assert.equal(found.sourceUsername, "Ada");
    assert.equal(found.passwordHash?.scheme, known);
    assert.equal(await signsIn(found, "pony"), true, known);
    assert.equal(await signsIn(found, "Pony"), false);
  }
  // vBulletin 5 hashes the md5 of a password: taken for a plain argon2, that md5 would be the password.
  const argon2 = "$argon2id$v=19$m=1024,t=2,p=1$SUxScXFuLmFIYmVnNUxqNA$QC4Hkg/ze1LoTBgtCmz0dkvP13PoBbDgphCv0eikgZ4";
  assert.deepEqual((await member("XF:vBulletin5", php({ token: argon2 }))).passwordHash, { scheme: "vbulletin-argon2", hash: argon2 });
  const hash = bcrypt("pony");
  for (const [scheme, data] of [
    ["XF:NoPassword", "a:0:{}"], ["Evil:vBulletin", php({ hash: hex("md5", "x"), salt: "abc" })], ["XF:constructor", php({ hash })], ["XF:Core12", ""], ["XF:Core12", "a:1:{"],
    ["XF:Core12", `a:1:{s:4:"hash";s:999:"${hash}";}`], ["XF:Core12", `a:1:{s:-9:"hash";s:60:"${hash}";}`], ["XF:Core12", `a:1:{i:0;s:60:"${hash}";}`],
  ]) assert.equal((await member(scheme, data)).passwordHash, undefined, data);
});

test("XenForo 2: BBCode, attachments, embeds, places, old paths", async () => {
  const r = await run(readXenforo, fixture("xenforo2-phpmyadmin.sql"), { oldSiteUrl: "https://xf.example/" });
  const first = byId(r, "1");
  assert.equal(first.body, "**My First Thread!**\n\n**Hi** *all*\n\n> **Bob** wrote:\n> earlier\n\n||twist|| [site](https://example.net)");
  assert.equal(first.pinned, true);
  assert.deepEqual(first.oldPaths, ["/threads/my-first-thread.1/", "/threads/1/", "/posts/1/"]);
  assert.deepEqual(first.images, [
    { sourceId: "1", url: "https://xf.example/attachments/1/", filename: "beach.JPG", size: 34567, contentType: "image/jpeg" },
  ]);
  assert.equal(byId(r, "2").body, "https://www.youtube.com/watch?v=dQw4w9WgXcQ\n\n1. x\n2. y");
  assert.ok(r.missing.some((m) => m.kind === "embed" && m.detail === "youtube:dQw4w9WgXcQ"));
  assert.ok(r.missing.some((m) => m.kind === "file" && m.detail === "rules.pdf"));
  assert.equal(byId(r, "3").body, '```php\n<?php echo "hi"; ?>\n```');
  assert.equal(byId(r, "3").authorId, "guest:Guesty");
  assert.equal(byId(r, "4").body, "**Launch day**\n\nBig day! https://example.net/p.jpg thanks @Bob");
  assert.equal(byId(r, "7").body, "unclosed [B]bold and *mixed* case");
  assert.deepEqual(r.places.map((p) => [p.sourceId, p.kind, p.category]), [["2", "forum", "Main"], ["3", "announcements", "Main"]]);
  assert.ok(r.missing.some((m) => m.kind === "place" && m.place === "About us"));
  assert.ok(!JSON.stringify(r).includes("secret.png"), "attachments of private conversations are not read");
});

// ------------------------------------------------------------------ markup units

test("markup: nesting, unsafe links, unclosed and stray tags", () => {
  assert.equal(convertXenforoText("[B][I]both[/I][/B]").text, "***both***");
  assert.equal(convertXenforoText("[URL=javascript:alert(1)]x[/URL]").text, "x");
  assert.equal(convertXenforoText("a [/B] b").text, "a [/B] b");
  assert.equal(convertXenforoText("a[B] spaced [/B]b").text, "a **spaced** b");
  assert.equal(convertXenforoText("[QUOTE][QUOTE=inner]deep[/QUOTE]outer[/QUOTE]").text, "> > **inner** wrote:\n> > deep\n>\n> outer");
  assert.equal(convertXenforoText("[CODE]keep [B]this[/B]\n\n\n\nspacing[/CODE]").text, "```\nkeep [B]this[/B]\n\n\n\nspacing\n```");
  assert.equal(convertXenforoText("[HEADING=2]Title[/HEADING]text").text, "## Title\ntext");
  assert.equal(convertPhpbbText("<t>a &amp;lt; b</t>", "").text, "a &lt; b");
  assert.equal(convertPhpbbText('<r><EMOJI seq="1f600"></EMOJI></r>', "").text, "\u{1f600}");
  assert.equal(convertPhpbbText("<t>line<br/>next</t>", "").text, "line\nnext");
});

test("xfSlug", () => {
  assert.equal(xfSlug("My First Thread!"), "my-first-thread");
  assert.equal(xfSlug("Café & Crème"), "cafe-creme");
  assert.equal(xfSlug("!!!"), "");
});

test("a post that is one long run of spaces converts quickly", () => {
  const body = "a" + " ".repeat(100_000) + "b  \nc";
  const started = performance.now();
  const { text } = renderTree(parseBbcode(body));
  assert.ok(text.endsWith("b\nc"), "spaces before a line end still go");
  assert.ok(convertDiscourseRaw(body).text.endsWith("b\nc"));
  assert.ok(performance.now() - started < 1500, "the slow version took seconds");
});

const holes = (r) => r.batches.flatMap((b) => b.holes ?? []);

test("phpBB and XenForo: an empty post keeps its place, a forum its word, and pages their length", async () => {
  assert.deepEqual(holes(await run(readPhpbb, fixture("phpbb33-backup.sql"))).map((h) => [h.topic, h.sourceId]), [["2", "10"]]);
  const options = "\nCREATE TABLE `xf_option` (`option_id` varchar(50), `option_value` mediumblob);\nINSERT INTO `xf_option` VALUES ('boardTitle','x'),('messagesPerPage','35');\n";
  const named = fixture("xenforo2-phpmyadmin.sql").replace("`description` text NOT NULL,", "`description` text NOT NULL, `node_name` varchar(50),")
    .replace("`title`, `description`, `node_type_id`", "`title`, `description`, `node_name`, `node_type_id`").replace("anything; really', ", "anything; really', 'chatter', ")
    .replace("(1, 'Main', '', ", "(1, 'Main', '', NULL, ").replace("'News & Updates', '', ", "'News & Updates', '', '', ").replace("'About us', '', ", "'About us', '', NULL, ").replace("'Our shop', '', ", "'Our shop', '', NULL, ");
  const r = await run(readXenforo, named + options);
  assert.equal(r.batches.find((b) => b.perPage)?.perPage, 35);
  assert.deepEqual(r.places.map((p) => [p.sourceId, p.slugs]), [["2", ["chatter"]], ["3", undefined]]);
});

// ------------------------------------------------------- who was shut out

test("phpBB: banned and inactive members don't sign in with their old password", async () => {
  const people = [
    ["ann", 0], ["banned", 0], ["banned for now", 0], ["ban ran out", 0], ["waiting", 1], ["excused", 0], ["excuse ran out", 0], ["founder", 3], ["bot", 2],
  ].map(([username, user_type], i) => ({ user_id: 50 + i, user_type, username, user_password: phpass("pony") }));
  const id = (name) => people.find((p) => p.username === name).user_id;
  const ban = (ban_userid, ban_end = 0, ban_exclude = 0) => ({ ban_userid, ban_ip: "", ban_email: "", ban_end, ban_exclude });
  const posts = people.map(({ user_id }) => ({ post_id: user_id, topic_id: 1, forum_id: 2, poster_id: user_id, post_time: 1, post_visibility: 1, post_username: "", post_text: "hi", bbcode_uid: "x" }));
  const forum = fixture("phpbb33-backup.sql") + insertRows("phpbb_users", people) + insertRows("phpbb_posts", posts);
  const bans = dumpTable("phpbb_banlist", [
    ban(id("banned")), ban(id("banned for now"), LATER), ban(id("ban ran out"), EARLIER), ban(id("founder")), ban(id("excused")), ban(id("excused"), 0, 1),
    ban(id("excuse ran out")), ban(id("excuse ran out"), EARLIER, 1), { ...ban(0), ban_ip: "192.0.2.1" },
  ]);
  const r = await run(readPhpbb, forum + bans, { now: NOW * 1000 });
  assert.deepEqual(canSignIn(r), ["ann", "ban ran out", "excused", "founder"]);
  assert.ok(people.every(({ user_id, username }) => byId(r, String(user_id)) && r.members.some((m) => m.displayName === username)), "posts and names still come");
  // phpBB 4 has another table, without exceptions (ban_table_p1.php).
  const newBan = (ban_mode, ban_userid, ban_item, ban_end = 0) => ({ ban_id: 1, ban_userid, ban_mode, ban_item, ban_end });
  const newBans = dumpTable("phpbb_bans", [
    ...[["banned"], ["banned for now", LATER], ["ban ran out", EARLIER], ["founder"]].map(([name, end]) => newBan("user", id(name), String(id(name)), end)),
    newBan("email", 0, "*@example.com"), newBan("ip", 0, "192.0.2.1"),
  ]);
  assert.deepEqual(canSignIn(await run(readPhpbb, forum + newBans, { now: NOW * 1000 })), ["ann", "ban ran out", "excuse ran out", "excused", "founder"]);
  assert.deepEqual(canSignIn(await run(readPhpbb, forum)), ["ann", "ban ran out", "banned", "banned for now", "excuse ran out", "excused", "founder"], "no ban table, nobody banned");
});

test("XenForo: banned members and those never let in don't sign in with their old password", async () => {
  const people = [
    ["ann"], ["new address", "email_confirm_edit"], ["bounced", "email_bounce"], ["banned", "valid", 1], ["ban without its row", "valid", 1], ["ban ran out", "valid", 1], ["only the row", "valid", 0],
    ["waiting", "email_confirm"], ["moderated", "moderated"], ["rejected", "rejected"], ["disabled", "disabled"],
  ].map(([username, user_state = "valid", is_banned = 0], i) => ({ user_id: 50 + i, username, register_date: 1, user_state, is_banned }));
  const id = (name) => people.find((p) => p.username === name).user_id;
  const hash = bcrypt("pony");
  const logins = people.map(({ user_id }) => ({ user_id, scheme_class: "XF:Core12", data: `a:1:{s:4:"hash";s:${hash.length}:"${hash}";}` }));
  const posts = people.map(({ user_id, username }) => ({ post_id: user_id, thread_id: 1, user_id, username, post_date: 1, message: "hi", message_state: "visible" }));
  const forum = fixture("xenforo2-phpmyadmin.sql") + insertRows("xf_user", people) + insertRows("xf_post", posts) + dumpTable("xf_user_authenticate", logins);
  const bans = dumpTable("xf_user_ban", [["banned", 0], ["ban ran out", EARLIER], ["only the row", LATER]].map(([name, end_date]) => ({ user_id: id(name), end_date })));
  const r = await run(readXenforo, forum + bans, { now: NOW * 1000 });
  assert.deepEqual(canSignIn(r), ["ann", "ban ran out", "bounced", "new address"]);
  assert.ok(people.every(({ user_id, username }) => byId(r, String(user_id)) && r.members.some((m) => m.displayName === username)));
  assert.deepEqual(canSignIn(await run(readXenforo, forum)), ["ann", "bounced", "new address", "only the row"]);
});
