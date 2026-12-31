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

// vBulletin reader (public/js/import-readers/vbulletin.js) on made-up dumps:
// versions 3 and 4 (thread and post tables), 5 and 6 (node and text tables).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { parseOldPath } from "../public/js/shared/old-paths.js";
import { needKnownAddons } from "../public/js/import-readers/addons.js";
import { bytesToText } from "../public/js/import-readers/sql-dump.js";
import { convertVbulletinText, NodeTable, readVbulletin, vbulletinPasswordHash } from "../public/js/import-readers/vbulletin.js";
import { assertWhole, byId, collect, growthOf, leftOut, table } from "./helpers/old-dump.js";
import { canSignIn, EARLIER, LATER, NOW } from "./helpers/old-forum.js";

setFlagsFromString("--expose-gc");
globalThis.gc = runInNewContext("gc");

const READ = 1 | 2 | 4096 | 524288;
const OPEN = 1 | 2 | 4;
const HASH = "0123456789abcdef0123456789abcdef";
const SITE = { oldSiteUrl: "https://old.example/forum/" };

/** A version 3.8 forum. `change` gets the rows of each table by name. */
function vb3({ prefix = "vb_", change = {} } = {}) {
  const T = {
    language: ["languageid title charset", [{ languageid: 1, title: "English", charset: "ISO-8859-1" }]],
    setting: ["varname value", [{ varname: "languageid", value: "1" }, { varname: "globalignore", value: "" }]],
    usergroup: ["usergroupid title forumpermissions", [{ usergroupid: 1, title: "Guests", forumpermissions: READ }, { usergroupid: 2, title: "Members", forumpermissions: READ }]],
    forum: ["forumid title parentid options password link displayorder", [
      { forumid: 1, title: "Main &amp; more", parentid: -1, options: 1 },
      { forumid: 2, title: "General", parentid: 1, options: OPEN },
      { forumid: 3, title: "Staff room", parentid: 1, options: OPEN },
      { forumid: 4, title: "Under staff", parentid: 3, options: OPEN },
      { forumid: 5, title: "Open again", parentid: 3, options: OPEN },
      { forumid: 6, title: "Locked door", parentid: 1, options: OPEN, password: "hunter" },
      { forumid: 7, title: "Behind the door", parentid: 6, options: OPEN },
      { forumid: 8, title: "Own threads only", parentid: 1, options: OPEN },
      { forumid: 9, title: "Titles only", parentid: 1, options: OPEN },
      { forumid: 10, title: "Elsewhere", parentid: 1, options: OPEN, link: "https://example.org" },
      { forumid: 11, title: "Archive", parentid: 1, options: 1 | 4 },
    ]],
    forumpermission: ["forumpermissionid forumid usergroupid forumpermissions", [
      { forumpermissionid: 1, forumid: 3, usergroupid: 1, forumpermissions: 0 },
      { forumpermissionid: 2, forumid: 5, usergroupid: 1, forumpermissions: READ },
      { forumpermissionid: 3, forumid: 8, usergroupid: 1, forumpermissions: READ & ~2 },
      { forumpermissionid: 4, forumid: 9, usergroupid: 1, forumpermissions: 1 | 2 },
      { forumpermissionid: 5, forumid: 2, usergroupid: 2, forumpermissions: 0 },
    ]],
    thread: ["threadid title firstpostid forumid open pollid postusername postuserid sticky visible", [
      { threadid: 10, title: "Hello &quot;all&quot; &#1087;", firstpostid: 100, forumid: 2, open: 1, pollid: 5, sticky: 1, visible: 1 },
      { threadid: 11, title: "Closed one", firstpostid: 110, forumid: 2, open: 0, pollid: 0, visible: 1 },
      { threadid: 12, title: "Hello", firstpostid: 100, forumid: 2, open: 10, pollid: 10, visible: 1 },
      { threadid: 13, title: "Waiting", firstpostid: 130, forumid: 2, open: 1, pollid: 6, visible: 0 },
      { threadid: 14, title: "Deleted", firstpostid: 140, forumid: 2, open: 1, pollid: 0, visible: 2 },
      { threadid: 15, title: "Start gone", firstpostid: 150, forumid: 2, open: 1, pollid: 0, visible: 1 },
      { threadid: 16, title: "Old deletion", firstpostid: 160, forumid: 2, open: 1, pollid: 0, visible: 1 },
      ...[3, 4, 5, 6, 7, 8, 9, 11].map((f) => ({ threadid: 20 + f, title: `In ${f}`, firstpostid: 200 + f, forumid: f, open: 1, pollid: f === 3 ? 7 : 0, visible: 1 })),
    ]],
    post: ["postid threadid parentid username userid title dateline pagetext visible attach", [
      { postid: 101, threadid: 10, parentid: 100, username: "Bo", userid: 2, dateline: 1100000001, pagetext: "[QUOTE=Ann;100]hi[/QUOTE]first answer", visible: 1 },
      { postid: 100, threadid: 10, parentid: 0, username: "Ann &lt;3", userid: 1, dateline: 1100000000, pagetext: "[B]Welcome[/B] &#1087;&#1088; <b>as typed</b>\r\n[ATTACH]7[/ATTACH]", visible: 1 },
      { postid: 102, threadid: 10, parentid: 100, username: "Passer by", userid: 0, dateline: 1100000002, pagetext: "[QUOTE=Bo;101]first answer[/QUOTE]me too", visible: 1 },
      { postid: 103, threadid: 10, parentid: 101, username: "Gone member", userid: 77, dateline: 1100000003, pagetext: "[video=youtube;abc-12]http://www.youtube.com/watch?v=abc-12[/video]", visible: 1 },
      { postid: 104, threadid: 10, parentid: 100, username: "Bo", userid: 2, dateline: 1100000004, pagetext: "spam", visible: 0 },
      { postid: 105, threadid: 10, parentid: 100, username: "Bo", userid: 2, dateline: 1100000005, pagetext: "rude", visible: 2 },
      { postid: 106, threadid: 10, parentid: 100, username: "Bo", userid: 2, dateline: 1100000006, pagetext: "", visible: 1 },
      { postid: 107, threadid: 10, parentid: 100, username: "Bo", userid: 2, dateline: 1100000007, pagetext: "removed long ago", visible: 1 },
      { postid: 110, threadid: 11, username: "Bo", userid: 2, dateline: 1100000010, pagetext: "closed", visible: 1 },
      { postid: 130, threadid: 13, username: "Bo", userid: 2, dateline: 1100000013, pagetext: "waiting", visible: 1 },
      { postid: 140, threadid: 14, username: "Bo", userid: 2, dateline: 1100000014, pagetext: "deleted", visible: 1 },
      { postid: 150, threadid: 15, username: "Bo", userid: 2, dateline: 1100000015, pagetext: "start", visible: 2 },
      { postid: 151, threadid: 15, parentid: 150, username: "Ann", userid: 1, dateline: 1100000016, pagetext: "survivor", visible: 1 },
      { postid: 160, threadid: 16, username: "Bo", userid: 2, dateline: 1100000017, pagetext: "old deletion", visible: 1 },
      ...[3, 4, 5, 6, 7, 8, 9, 11].map((f) => ({ postid: 200 + f, threadid: 20 + f, username: "Bo", userid: 2, dateline: 1100000100, pagetext: `words in ${f}`, visible: 1 })),
      { postid: 999, threadid: 555, username: "Bo", userid: 2, dateline: 1100000200, pagetext: "orphan", visible: 1 },
    ]],
    user: ["userid username joindate password salt usergroupid", [
      { userid: 1, username: "Ann &lt;3", joindate: 1000000000, password: HASH, salt: "a'b", usergroupid: 6 },
      { userid: 2, username: "Bo", joindate: 1000000001, password: HASH, salt: "xyz", usergroupid: 2 },
    ]],
    deletionlog: ["primaryid type userid", [{ primaryid: 107, type: "post" }, { primaryid: 16, type: "thread" }]],
    editlog: ["postid userid dateline", [{ postid: 100, dateline: 1100000500 }, { postid: 100, dateline: 1100000900 }]],
    attachment: ["attachmentid userid postid filename filesize visible", [
      { attachmentid: 7, postid: 100, filename: "cat.jpg", filesize: 1234, visible: 1 },
      { attachmentid: 8, postid: 100, filename: "plan.pdf", filesize: 5, visible: 1 },
      { attachmentid: 9, postid: 100, filename: "queued.png", filesize: 5, visible: 0 },
    ]],
    poll: ["pollid question", [{ pollid: 5, question: "Tea &amp; cake?" }, { pollid: 6, question: "Secret question" }, { pollid: 7, question: "Staff question" }, { pollid: 8, question: "Lost question" }]],
    pmtext: ["pmtextid title message", [{ pmtextid: 1, title: "psst", message: "private words" }, { pmtextid: 2, title: "psst", message: "private words" }]],
    product: ["productid title active", [{ productid: "vbblog", title: "Blog", active: 1 }]],
    plugin: ["pluginid title product active", []],
    bbcode: ["bbcodeid bbcodetag bbcodereplacement twoparams", []],
  };
  for (const [name, edit] of Object.entries(change)) T[name] = edit === null ? null : edit(...T[name]);
  return Object.keys(T).sort().filter((name) => T[name]).map((name) => table(prefix + name, ...T[name])).join("\n");
}

const read3 = (options, change) => collect(readVbulletin, vb3(options), { ...SITE, ...change });

test("vBulletin 3: every post is there once, in order, for any table prefix", async () => {
  for (const prefix of ["vb_", "", "our_old_vb3_"]) {
    const text = vb3({ prefix });
    const r = await collect(readVbulletin, text, { batchSize: 3 });
    await assertWhole(r, text, `${prefix}post`);
    assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ["100", "101", "102", "103", "110", "151", "205", "207", "211"]);
  }
  await assert.rejects(collect(readVbulletin, vb3(), { prefix: "other_" }), /vBulletin tables/);
  await assert.rejects(collect(readVbulletin, "CREATE TABLE `x` (`a` int);"), /vBulletin tables/);
});

test("vBulletin 3: what a visitor couldn't read stays behind, and says why", async () => {
  const r = await read3();
  const closed = "guests could not read this board";
  assert.deepEqual(leftOut(r), {
    104: "hidden on old forum", 105: "hidden on old forum", 106: "empty_message", 107: "hidden on old forum",
    130: "topic hidden on old forum", 140: "topic hidden on old forum", 150: "hidden on old forum", 160: "topic hidden on old forum",
    203: closed, 204: closed, 206: closed, 208: closed, 209: closed, 999: "topic missing from backup",
  });
  assert.deepEqual(r.places.map((p) => [p.name, p.category]), [["General", "Main & more"], ["Open again", undefined], ["Behind the door", undefined], ["Archive", "Main & more"]]);
  assert.deepEqual(r.missing.filter((m) => m.kind === "place").map((m) => m.place), ["Staff room", "Under staff", "Locked door", "Own threads only", "Titles only"]);
  assert.ok(!JSON.stringify(r).includes("private words"));
  assert.ok(!JSON.stringify(r).includes("hunter"));
});

test("vBulletin 3: without rights nothing comes", async () => {
  await assert.rejects(read3({ change: { forumpermission: () => null } }), /permission tables \(vb_forumpermission\)/);
  await assert.rejects(read3({ change: { usergroup: null } }), /permission tables/);
  const membersOnly = await read3({ change: { usergroup: (cols, [, members]) => [cols, [{ usergroupid: 1, forumpermissions: 0 }, members]] } });
  assert.equal(membersOnly.posts.length, 0, "a board's own yes doesn't open a members-only site");
  const noGuests = await read3({ change: { usergroup: (cols, [, members]) => [cols, [members]] } });
  assert.equal(noGuests.posts.length, 0);
});

test("vBulletin 3: a forum older than the 'thread content' right goes by the others", async () => {
  const old = (n) => n & ~524288;
  const drop = (cols, list) => [cols, list.map((row) => ({ ...row, forumpermissions: old(row.forumpermissions) }))];
  const r = await read3({ change: { usergroup: drop, forumpermission: drop } });
  assert.ok(byId(r, "100"));
  assert.ok(byId(r, "209"));
  assert.ok(!r.posts.some((p) => p.sourceId === "203"));
});

test("vBulletin 3: titles, text, quotes, moved threads, polls, files, edits", async () => {
  const r = await read3();
  const first = byId(r, "100");
  assert.equal(first.body, '**Hello "all" \u043f**\n\n**Welcome** \u043f\u0440 <b>as typed</b>');
  assert.equal(first.pinned, true);
  assert.equal(first.locked, undefined);
  assert.equal(first.editedAt, 1100000900);
  assert.equal(first.sourceTopicId, "10");
  assert.deepEqual(first.sourceTopicAliases, ["12"], "the moved-to stub's number leads here too");
  assert.deepEqual(first.oldPaths, ["/showthread.php?t=10", "/showthread.php?p=100"]);
  assert.deepEqual(first.images, [{ sourceId: "7", url: "https://old.example/forum/attachment.php?attachmentid=7", filename: "cat.jpg", size: 1234, contentType: "image/jpeg" }]);
  assert.deepEqual(r.missing.filter((m) => m.kind === "file").map((m) => m.detail), ["plan.pdf", "queued.png (hidden on old forum)"]);
  assert.equal(byId(r, "101").replyToId, undefined, "answering the first post is just a reply");
  assert.equal(byId(r, "101").body, "> **Ann** wrote:\n> hi\n\nfirst answer");
  assert.equal(byId(r, "102").replyToId, "101", "the quote's number");
  assert.equal(byId(r, "103").replyToId, "101", "the parent, without a quote");
  assert.equal(byId(r, "103").body, "http://www.youtube.com/watch?v=abc-12");
  assert.equal(byId(r, "110").locked, true);
  assert.equal(byId(r, "151").body, "**Start gone**\n\nsurvivor");
  assert.equal(byId(r, "151").topicId, null);
  assert.equal(byId(r, "211").locked, true, "a board that takes no posts");
  const polls = r.missing.filter((m) => m.kind === "other" && m.sourceId !== "pm:*");
  assert.deepEqual(polls.map((m) => [m.sourceId, m.reason, m.detail]), [["100", "poll", "Tea & cake?"], ["130", "poll", "poll"], ["203", "private_place", "poll"], ["poll:8", "poll", "poll"]]);
  assert.equal(r.missing.find((m) => m.sourceId === "pm:*").detail, "private messages: 2");
});

test("vBulletin 3: members, guests, deleted members, old passwords", async () => {
  const r = await read3();
  assert.deepEqual(r.members, [
    { sourceId: "2", displayName: "Bo", sourceUsername: "Bo", joinedAt: 1000000001, passwordHash: { scheme: "vbulletin-md5", hash: HASH, salt: "xyz" } },
    { sourceId: "1", displayName: "Ann <3", sourceUsername: "Ann <3", joinedAt: 1000000000, passwordHash: { scheme: "vbulletin-md5", hash: HASH, salt: "a'b" } },
    { sourceId: "guest:Passer by", displayName: "Passer by", sourceUsername: "Passer by" },
    { sourceId: "77", displayName: "Gone member", sourceUsername: "Gone member" },
  ].sort((a, b) => r.members.findIndex((m) => m.sourceId === a.sourceId) - r.members.findIndex((m) => m.sourceId === b.sourceId)));
});

test("vBulletin: every password scheme gets its name", () => {
  const legacy = { token: `${HASH} s:alt x`, scheme: "legacy", password: "", salt: "" };
  assert.deepEqual(vbulletinPasswordHash(legacy), { scheme: "vbulletin-md5", hash: HASH, salt: "s:alt x" });
  assert.deepEqual(vbulletinPasswordHash({ token: "$2y$10$fake-test-hash-one", scheme: "blowfish:10" }), { scheme: "vbulletin-bcrypt", hash: "$2y$10$fake-test-hash-one" });
  assert.deepEqual(vbulletinPasswordHash({ token: "$argon2id$fake", scheme: "argon2id" }), { scheme: "vbulletin-argon2", hash: "$argon2id$fake" });
  assert.equal(vbulletinPasswordHash({ token: "x", scheme: "homemade" }), undefined);
  assert.equal(vbulletinPasswordHash({ password: "", salt: "" }), undefined);
});

test("vBulletin: products and hand-typed plugins stop the import until the owner answers", async () => {
  const change = {
    product: (cols, list) => [cols, [...list, { productid: "hide_hack", title: "Hide Hack", active: 1 }, { productid: "off", title: "Off", active: 0 }]],
    plugin: (cols) => [cols, [{ pluginid: 1, title: "Censor", product: "vbulletin", active: 1 }, { pluginid: 2, title: "Part of it", product: "hide_hack", active: 1 }]],
  };
  const ask = (harmless) => read3({ change }, { onAddons: (on) => needKnownAddons("vbulletin", on, harmless) });
  await assert.rejects(ask([]), (error) => error.addons.map((a) => a.name).join() === "Hide Hack,Censor");
  assert.ok((await ask(["hide_hack", "plugin:Censor"])).posts.length > 0);
  assert.ok((await read3({}, { onAddons: (on) => needKnownAddons("vbulletin", on, []) })).posts.length > 0);
  await assert.rejects(read3({ change: { product: null } }, { onAddons: (on) => needKnownAddons("vbulletin", on, []) }), (error) => error.addons[0].id === "*");
});

/** The ids a reader's list of add-ons would have the owner asked about. */
const asked = async (text, harmless = []) => {
  let ids = [];
  const r = await collect(readVbulletin, text, { ...SITE, onAddons: (on) => { try { needKnownAddons("vbulletin", on, harmless); } catch (error) { ids = error.addons.map((a) => a.id); } } });
  return { ids, r };
};
const settings = (value) => (cols) => [cols, [{ varname: "globalignore", value }]];

test("vBulletin: what members on the forum-wide ignore list wrote stays behind", async () => {
  const change = {
    setting: settings("44 2  68"), thread: (cols, list) => [cols, list.map((t) => ({ ...t, postuserid: t.threadid === 11 ? 2 : 1 }))],
    post: (cols, list) => [cols, [...list, { postid: 111, threadid: 11, username: "Ann", userid: 1, dateline: 1100000011, pagetext: "under an ignored start", visible: 1 }, { postid: 112, threadid: 10, username: "Nobody", userid: null, dateline: 1100000012, pagetext: "by whom?", visible: 1 }]],
  };
  const three = await read3({ change });
  assert.deepEqual(three.posts.map((p) => p.sourceId).sort(), ["100", "102", "103", "151"]);
  assert.deepEqual([101, 110, 111, 112].map((id) => leftOut(three)[id]), ["hidden on old forum", "topic hidden on old forum", "topic hidden on old forum", "hidden on old forum"]);
  await assertWhole(three, vb3({ change }), "vb_post");
  const everyone = { change: { setting: settings("") } };
  assert.ok(byId(await collect(readVbulletin, vb5(everyone), SITE), "21"));
  const five = await collect(readVbulletin, vb5({ change: { setting: settings("2") } }), SITE);
  assert.equal(leftOut(five)[21], "hidden on old forum");
  assert.ok(byId(five, "20"));
  await assert.rejects(read3({ change: { setting: settings(null) } }), /setting\.value/);
});

test("vBulletin: no ignore list or no board with rights of its own: the owner looks first", async () => {
  assert.deepEqual((await asked(vb3())).ids, []);
  assert.deepEqual((await asked(vb5())).ids, []);
  const empty = (cols) => [cols, []];
  for (const text of [
    vb3({ change: { forumpermission: empty } }), vb3({ change: { setting: null } }), vb3({ change: { setting: (cols) => [cols, [{ varname: "languageid", value: "1" }]] } }), vb5({ change: { permission: empty } }), vb5({ change: { setting: empty } }),
  ]) {
    assert.deepEqual((await asked(text)).ids, ["*"]);
    assert.deepEqual((await asked(text, ["*"])).ids, []);
  }
});

test("vBulletin: custom codes that hide text, and an add-on's table that marks posts", async () => {
  const change = {
    bbcode: (cols) => [cols, [
      { bbcodeid: 1, bbcodetag: "staffnote", bbcodereplacement: '<div style="display:none">%1$s</div>' },
      { bbcodeid: 2, bbcodetag: "box", bbcodereplacement: '<div class="box">%1$s</div>' },
    ]],
    post: (cols, list) => [cols, list.map((p) => (p.postid === 101 ? { ...p, pagetext: "seen [staffnote]unseen [attach]7[/attach][/staffnote][box]boxed[/box] [hide]members[/hide]" } : p))],
    pm_private: null,
  };
  const text = vb3({ change: { bbcode: change.bbcode, post: change.post } }) + table("vb_addon_notes", "id postid is_private", [{ id: 1, postid: 102, is_private: 1 }, { id: 2, postid: 103, is_private: 0 }]);
  const r = await collect(readVbulletin, text, SITE);
  assert.equal(byId(r, "101").body, "seen boxed");
  assert.equal(leftOut(r)[102], "hidden on old forum");
  assert.ok(byId(r, "103"));
});

test("vBulletin 4: attachments by type, HTML only where the board allows it", async () => {
  const text = vb3({
    prefix: "",
    change: {
      forum: (cols, list) => [cols, list.map((f) => (f.forumid === 11 ? { ...f, options: OPEN | 256 } : f))],
      attachment: () => ["attachmentid contenttypeid contentid state filename filedataid", [
        { attachmentid: 1, contenttypeid: 1, contentid: 211, state: "visible", filename: "dog.png", filedataid: 1 },
        { attachmentid: 2, contenttypeid: 1, contentid: 211, state: "moderation", filename: "wait.png", filedataid: 2 },
        { attachmentid: 3, contenttypeid: 9, contentid: 211, state: "visible", filename: "album.png", filedataid: 3 },
      ]],
      post: (cols, list) => [`${cols} htmlState`, list.map((p) => ({ ...p, htmlState: p.postid === 110 ? "on_nl2br" : "off", ...(p.postid === 211 ? { htmlState: "on_nl2br", pagetext: '<b>bold</b><!-- staff --> <span style="display:none">secret</span>&amp; [code]a <b> c[/code]' } : {}) }))],
    },
  }) + table("contenttype", "contenttypeid class", [{ contenttypeid: 1, class: "Post" }, { contenttypeid: 9, class: "Album" }]);
  const r = await collect(readVbulletin, text, SITE);
  assert.equal(byId(r, "211").body, "**In 11**\n\n**bold** &\n\n```\na <b> c\n```");
  assert.deepEqual(byId(r, "211").images.map((i) => i.filename), ["dog.png"]);
  assert.equal(byId(r, "100").body.includes("<b>as typed</b>"), true);
  assert.ok(!JSON.stringify(r).includes("secret"));
});

test("vBulletin: pictures visitors couldn't open are listed, not fetched", async () => {
  const change = { usergroup: (cols, list) => [cols, list.map((g) => (g.usergroupid === 1 ? { ...g, forumpermissions: READ & ~4096 } : g))] };
  const r = await read3({ change });
  assert.deepEqual(byId(r, "100").images, []);
  assert.ok(r.missing.some((m) => m.kind === "file" && m.detail === "cat.jpg (guests could not open attachments)"));
});

// ------------------------------------------------------------ character sets

const CYRILLIC = "\u041f\u0440\u0438\u0432\u0435\u0442, \u0436\u0438\u0437\u043d\u044c";
const cp1251 = (s) => Uint8Array.from(s, (c) => (c.charCodeAt(0) < 0x80 ? c.charCodeAt(0) : c.charCodeAt(0) - 0x350));
const asLatin1 = (bytes) => new TextDecoder("windows-1252").decode(bytes);
const russian = (title) => vb3({
  change: {
    language: (cols) => [cols, [{ languageid: 1, charset: "ISO-8859-1" }, { languageid: 2, charset: "windows-1251" }]],
    setting: (cols) => [cols, [{ varname: "languageid", value: "2" }, { varname: "globalignore", value: "" }]],
    thread: (cols, list) => [cols, list.map((t) => (t.threadid === 10 ? { ...t, title } : t))],
    post: (cols, list) => [cols, list.map((p) => (p.postid === 100 ? { ...p, pagetext: title } : p))],
  },
});

test("vBulletin: text in the forum's own character set comes out right, however it was dumped", async () => {
  const want = `**${CYRILLIC}**\n\n${CYRILLIC}`;
  // mysqldump turned the "latin1" column into UTF-8.
  assert.equal(byId(await collect(readVbulletin, russian(asLatin1(cp1251(CYRILLIC)))), "100").body, want);
  // The database was already right.
  assert.equal(byId(await collect(readVbulletin, russian(CYRILLIC)), "100").body, want);
  // The dump holds the raw bytes and says which set they are.
  const raw = cp1251(`/*!40101 SET NAMES cp1251 */;\n${russian(CYRILLIC)}`);
  const reopen = () => bytesToText((async function* () { for (let i = 0; i < raw.length; i += 1000) yield raw.slice(i, i + 1000); })());
  assert.equal(byId(await collect(readVbulletin, reopen), "100").body, want);
  // It says latin1 and holds UTF-8, as many do.
  const utf8 = new TextEncoder().encode(`SET NAMES latin1;\n${russian(CYRILLIC)}`);
  assert.equal(byId(await collect(readVbulletin, () => bytesToText((async function* () { yield utf8; })())), "100").body, want);
});

// ------------------------------------------------------------ versions 5 and 6

const TYPES = { Channel: 1, Text: 2, Poll: 3, Attach: 4, PrivateMessage: 5, Thread: 6, Photo: 7, Link: 8, Redirect: 9, Post: 10 };
const NODE = "nodeid contenttypeid publishdate unpublishdate userid authorname title parentid starter created open showopen sticky approved showapproved showpublished deleteuserid viewperms protected oldid oldcontenttypeid";

function vb5({ prefix = "", nodes = [], change = {} } = {}) {
  const node = (nodeid, type, parentid, more = {}) => ({
    nodeid, contenttypeid: TYPES[type], publishdate: 1500000000 + nodeid, unpublishdate: 0, userid: 1, authorname: "Ann", parentid, starter: 0, created: 1500000000 + nodeid,
    open: 1, showopen: 1, sticky: 0, approved: 1, showapproved: 1, showpublished: 1, deleteuserid: null, viewperms: 2, protected: 0, oldid: 0, oldcontenttypeid: 0, ...more,
  });
  const topic = (id, board, more) => node(id, "Text", board, { starter: id, title: `Topic ${id}`, ...more });
  const list = [
    node(1, "Channel", 0, { title: "Root" }), node(2, "Channel", 1, { title: "Forum" }), node(3, "Channel", 1, { title: "Private Messages", protected: 1 }), node(4, "Channel", 1, { title: "Blogs" }),
    node(10, "Channel", 2, { title: "Main" }), node(11, "Channel", 10, { title: "General &amp; co" }), node(12, "Channel", 10, { title: "Staff" }), node(13, "Channel", 12, { title: "Deeper" }),
    node(14, "Channel", 13, { title: "Open under staff" }),
    topic(20, 11, { sticky: 1, oldid: 5, oldcontenttypeid: TYPES.Thread }), node(21, "Text", 20, { starter: 20, userid: 2, authorname: "Bo", oldid: 77, oldcontenttypeid: TYPES.Post }), node(22, "Text", 21, { starter: 20, userid: 0, authorname: "Guest G" }),
    node(23, "Text", 20, { starter: 20, approved: 0 }), node(24, "Text", 20, { starter: 20, showpublished: 0, deleteuserid: 1 }), node(25, "Text", 24, { starter: 20 }),
    topic(30, 11, { showapproved: 0 }), node(31, "Text", 30, { starter: 30 }), topic(32, 12), topic(33, 13), topic(34, 14), topic(35, 4), topic(36, 3, { contenttypeid: TYPES.PrivateMessage }),
    topic(37, 11, { contenttypeid: TYPES.Poll, title: "Best &amp; worst?", open: 0 }), topic(38, 11, { contenttypeid: TYPES.Link }), topic(39, 11, { viewperms: 1 }), topic(40, 11, { unpublishdate: 1500000100 }),
    node(41, "Redirect", 11, { starter: 41, title: "Topic 20" }), node(42, "Attach", 21, { starter: 20 }), node(43, "Attach", 21, { starter: 20 }), node(44, "Photo", 21, { starter: 20 }),
    node(45, "Text", 20, { starter: 20, userid: 88, authorname: "Left us" }),
    ...nodes,
  ];
  const texts = list.filter((n) => ![TYPES.Channel, TYPES.Attach, TYPES.Photo].includes(n.contenttypeid)).map((n) => ({ nodeid: n.nodeid, rawtext: `words ${n.nodeid}`, htmlstate: "off" }));
  const say = (id, rawtext) => { texts.find((t) => t.nodeid === id).rawtext = rawtext; };
  say(21, "[QUOTE=Ann;n20]words 20[/QUOTE]yes [ATTACH=CONFIG]n42[/ATTACH]");
  say(22, "[QUOTE=Bo;21]an old number[/QUOTE]comment");
  say(45, '[QUOTE=Bo;n21]yes[/QUOTE][IMG2=JSON]{"alt":"","src":"https:\\/\\/pics.example\\/a.png"}[/IMG2]');
  const T = {
    attach: ["nodeid filedataid visible filename filesize", [{ nodeid: 42, filename: "cat.jpg", filesize: 10, visible: 1 }, { nodeid: 43, filename: "no.jpg", filesize: 10, visible: 0 }]],
    channel: ["nodeid guid category options", [
      { nodeid: 1, guid: "root", options: 1 }, { nodeid: 2, guid: "vbulletin-4ecbdf567f2c35.70389590", options: 1, category: 1 }, { nodeid: 3, guid: "pm", options: OPEN }, { nodeid: 4, guid: "blog", options: OPEN },
      { nodeid: 10, options: OPEN, category: 1 }, ...[11, 12, 13, 14].map((nodeid) => ({ nodeid, options: OPEN, category: 0 })),
    ]],
    closure: ["parent child depth", []],
    contenttype: ["contenttypeid class", Object.entries(TYPES).map(([name, contenttypeid]) => ({ contenttypeid, class: name }))],
    editlog: ["nodeid dateline", [{ nodeid: 21, dateline: 1500009999 }]],
    language: ["languageid charset", [{ languageid: 1, charset: "UTF-8" }]],
    link: ["nodeid url", [{ nodeid: 38, url: "https://news.example/story" }]],
    node: [NODE, list],
    permission: ["permissionid nodeid groupid forumpermissions", [
      { permissionid: 1, nodeid: 1, groupid: 1, forumpermissions: READ }, { permissionid: 2, nodeid: 12, groupid: 1, forumpermissions: 0 },
      { permissionid: 3, nodeid: 14, groupid: 1, forumpermissions: READ }, { permissionid: 4, nodeid: 11, groupid: 2, forumpermissions: 0 },
    ]],
    photo: ["photoid nodeid", [{ photoid: 1, nodeid: 44 }]],
    post: ["postid threadid pagetext", []],
    product: ["productid title active", []],
    redirect: ["nodeid tonodeid", [{ nodeid: 41, tonodeid: 20 }]],
    setting: ["varname value", [{ varname: "globalignore", value: "" }]],
    sentto: ["nodeid userid deleted", [{ nodeid: 21, userid: 1, deleted: 1 }]],
    text: ["nodeid rawtext htmlstate", texts],
    user: ["userid username joindate token scheme", [{ userid: 1, username: "Ann", joindate: 1400000000, token: "$argon2id$fake", scheme: "argon2id" }, { userid: 2, username: "Bo", token: `${HASH} salt`, scheme: "legacy" }]],
    usergroup: ["usergroupid forumpermissions", [{ usergroupid: 1, forumpermissions: 0 }]],
  };
  for (const [name, edit] of Object.entries(change)) T[name] = edit === null ? null : edit(...T[name]);
  return Object.keys(T).sort().filter((name) => T[name]).map((name) => table(prefix + name, ...T[name])).join("\n");
}

test("vBulletin 5: topics, replies and comments out of the node tree", async () => {
  for (const prefix of ["", "v5_"]) {
    const text = vb5({ prefix });
    const r = await collect(readVbulletin, text, { ...SITE, batchSize: 2 });
    await assertWhole(r, text, `${prefix}text`, 2); // the private message and the redirect
    assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ["20", "21", "22", "37", "38", "45"]);
  }
  const r = await collect(readVbulletin, vb5(), SITE);
  const closed = "guests could not read this board";
  const outside = "blog, group, article or profile message, not a forum topic";
  assert.deepEqual(leftOut(r), {
    23: "hidden on old forum", 24: "hidden on old forum", 25: "hidden on old forum", 30: "topic hidden on old forum", 31: "topic hidden on old forum",
    32: closed, 33: closed, 34: closed, 35: outside, 39: "topic hidden on old forum", 40: "topic hidden on old forum",
  });
  assert.deepEqual(r.places, [{ sourceId: "11", name: "General & co", kind: "forum", category: "Main" }]);
  const first = byId(r, "20");
  assert.equal(first.body, "**Topic 20**\n\nwords 20");
  assert.equal(first.pinned, true);
  assert.deepEqual([...first.sourceTopicAliases].sort(), ["41", "old:5"]);
  assert.equal(byId(r, "21").topicId, "20");
  assert.equal(byId(r, "21").replyToId, undefined);
  assert.equal(byId(r, "21").editedAt, 1500009999);
  assert.deepEqual(byId(r, "21").images.map((i) => i.url), ["https://old.example/forum/filedata/fetch?id=42"]);
  assert.equal(byId(r, "22").replyToId, "21", "a comment answers its reply");
  assert.equal(byId(r, "22").authorId, "guest:Guest G");
  assert.equal(byId(r, "45").replyToId, "21");
  assert.equal(byId(r, "45").authorId, "88");
  assert.ok(byId(r, "45").body.endsWith("https://pics.example/a.png"));
  assert.equal(byId(r, "37").locked, true);
  assert.equal(byId(r, "38").body, "**Topic 38**\n\nwords 38\nhttps://news.example/story");
  assert.ok(r.missing.some((m) => m.reason === "poll" && m.sourceId === "37" && m.detail === "Best & worst?"));
  assert.ok(r.missing.some((m) => m.detail === "private messages: 1"));
  assert.ok(r.missing.some((m) => m.detail === "gallery photo 44"));
  assert.ok(r.missing.some((m) => m.detail === "no.jpg (hidden on old forum)"));
  assert.deepEqual(r.members.find((m) => m.sourceId === "2").passwordHash, { scheme: "vbulletin-md5", hash: HASH, salt: "salt" });
});

test("vBulletin 5: no rights, or no forum root, no import", async () => {
  await assert.rejects(collect(readVbulletin, vb5({ change: { permission: null } })), /permission tables \(permission\)/);
  await assert.rejects(collect(readVbulletin, vb5({ change: { channel: (cols, list) => [cols, list.map((c) => ({ ...c, guid: "x" }))] } })), /"Forum" root/);
});

test("vBulletin 5: nodes in any order, and a loop of parents", async () => {
  const text = vb5({ change: { node: (cols, list) => [cols, [...list].reverse()] }, nodes: [] });
  assert.deepEqual((await collect(readVbulletin, text)).posts.map((p) => p.sourceId).sort(), ["20", "21", "22", "37", "38", "45"]);
  const nodes = new NodeTable();
  for (const id of [5, 3, 9]) nodes.add({ id, parent: id * 2, user: 0, time: 0, type: 0, flags: 0 });
  nodes.finish();
  assert.deepEqual([3, 5, 9, 4].map((id) => nodes.find(id)), [0, 1, 2, -1]);
  const loop = vb5({ change: { node: (cols, list) => [cols, list.map((n) => (n.nodeid === 21 ? { ...n, parentid: 22 } : n))] } });
  const r = await collect(readVbulletin, loop);
  assert.equal(leftOut(r)[22], "topic missing from backup");
});

// ---------------------------------------------------------------- hostile and big

test("vBulletin: text made to be slow isn't", () => {
  const start = performance.now();
  for (const evil of ["[attach=", "[quote=;", "[video=", "<!--", "<a ", "[code]", "[quote=a;1]", "&#", "; "]) convertVbulletinText(evil.repeat(40_000), { html: true });
  assert.ok(performance.now() - start < 8000, `${Math.round(performance.now() - start)} ms`);
});

/** About 50 MB of posts, written while they are read. */
const MB = 1024 * 1024;
const BIG_POSTS = 50_000;
function bigDump(version5) {
  const words = "a line of an old post that nobody has read for years, with [b]some[/b] markup. ".repeat(13);
  return async function* () {
    if (version5) {
      yield vb5({ change: { node: (cols) => [cols, vb5Nodes()], text: (cols) => [cols, []] } });
      for (let at = 0; at < BIG_POSTS; at += 100) {
        yield `INSERT INTO \`node\` (nodeid,contenttypeid,parentid,starter,userid,authorname,title,publishdate,approved,showapproved,showpublished,viewperms,protected,unpublishdate,deleteuserid) VALUES ${
          Array.from({ length: 100 }, (_, i) => { const id = 100 + at + i; const first = 100 + at; return `(${id},2,${i === 0 ? 11 : first},${first},1,'Ann','${i === 0 ? "t" : ""}',1500000000,1,1,1,2,0,0,NULL)`; }).join(",")};\n`;
      }
    } else yield vb3({ prefix: "", change: { post: (cols) => [cols, []] } });
    for (let at = 0; at < BIG_POSTS; at += 100) {
      const values = Array.from({ length: 100 }, (_, i) => (version5 ? `(${100 + at + i},'${at + i} ${words}')` : `(${1000 + at + i},10,'Ann',1,${1100000000 + at},'${at + i} ${words}',1)`));
      yield version5 ? `INSERT INTO \`text\` (nodeid,rawtext) VALUES ${values.join(",")};\n` : `INSERT INTO \`post\` (postid,threadid,username,userid,dateline,pagetext,visible) VALUES ${values.join(",")};\n`;
    }
  };
}
function vb5Nodes() {
  const base = { contenttypeid: 1, approved: 1, showapproved: 1, showpublished: 1, viewperms: 2, starter: 0, deleteuserid: null };
  return [[1, 0], [2, 1], [10, 2], [11, 10]].map(([nodeid, parentid]) => ({ ...base, nodeid, parentid, title: `c${nodeid}` }));
}

test("vBulletin: 50 MB of posts stream through with flat memory", async (t) => {
  for (const version5 of [false, true]) {
    let size = 0;
    for await (const part of bigDump(version5)()) size += part.length;
    assert.ok(size > 50 * MB, `${size}`);
    const start = performance.now();
    // Version 3's posts here have no first post, which makes them wait: start the topic.
    const reopen = version5 ? bigDump(true) : async function* () { yield* withStart(bigDump(false)()); };
    const { posts, grown } = await growthOf(readVbulletin, reopen, {});
    t.diagnostic(`version ${version5 ? 5 : 3}: ${posts} posts, ${Math.round(size / MB)} MB in ${Math.round(performance.now() - start)} ms, ${(grown / MB).toFixed(1)} MB more held at the end`);
    assert.ok(posts >= BIG_POSTS);
    assert.ok(grown < 12 * MB, `${Math.round(grown / MB)} MB more`);
  }
});
async function* withStart(chunks) {
  let sent = false;
  for await (const part of chunks) {
    if (!sent && part.startsWith("INSERT INTO `post`")) {
      sent = true;
      yield "INSERT INTO `post` (postid,threadid,username,userid,dateline,pagetext,visible) VALUES (100,10,'Ann',1,1,'start',1);\n";
    }
    yield part;
  }
}

// ------------------------------------------------------------------ old links

const hits = (path) => {
  const url = new URL(path, "https://old.example");
  return parseOldPath(url.pathname, url.search).filter((h) => h.source === "vbulletin").map((h) => `${h.kind}:${h.id}`);
};

test("vBulletin 5: a reply from before the upgrade keeps its old number", async () => {
  const r = await collect(readVbulletin, vb5(), SITE);
  assert.deepEqual([byId(r, "21").sourceAliases, byId(r, "22").sourceAliases], [["old:77"], undefined]);
});

test("vBulletin: old addresses of every version lead to the topic or the post", () => {
  const topics = [
    "/showthread.php?t=12", "/forum/showthread.php?t=12&page=3", "/showthread.php?threadid=12", "/printthread.php?t=12&pp=40", "/showthread.php?s=abc&amp;t=12",
    "/showthread.php?12-some-title", "/showthread.php?12-some-title/page2", "/showthread.php?12", "/vb/showthread.php/12-some-title", "/showthread.php/12-some-title/page4", "/showthread.php/?t=12",
    "/threads/12-some-title", "/forums/threads/12-some-title/page2", "/threads/12", "/archive/index.php/t-12.html", "/forum/archive/index.php/t-12-p-3.html",
    "/general/12-some-title.html", "/general/12-2010-was-good-2.html", "/general/some-title-12.html", "/general/some-title-12-3.html", "/windows/windows-7-12.html", "/general/some-title-12-print.html",
    "/f5/some-title-12/", "/forum/general-f5/some-title-12/index2.html", "/thread12.html", "/t12-some-title.html",
  ];
  for (const path of topics) assert.deepEqual(hits(path), ["topic:old:12", "topic:12"], path);
  for (const path of ["/forum/main/general/12-some-title", "/forum/a/b/c/d/12-some-title/page2", "/forum/general/12-some-title?view=stream"]) assert.deepEqual(hits(path), ["topic:12"], path);
  const posts = [
    "/showthread.php?p=99", "/showthread.php?p=99&postcount=4", "/showthread.php?t=12&p=99", "/showthread.php?postid=99", "/showpost.php?p=99&postcount=1", "/showthread.php?12-some-title&p=99",
    "/showthread.php?12-some-title/page2&p=99", "/threads/12-some-title?p=99", "/threads/12-some-title/page2?p=99", "/showthread.php/12-some-title?p=99", "/forum/general/12-some-title/page2?p=99", "/node/99",
    "/general/12-some-title-post99.html", "/post99.html",
  ];
  for (const path of posts) assert.deepEqual(hits(path), /-post99|\/post99|\/node|general\/12-some-title\/page2/.test(path) ? ["post:99", ...(path === "/node/99" ? ["topic:99"] : [])] : ["post:old:99", "post:99"], path);
  for (const path of ["/members/12-ann", "/members/12-ann/", "/forums/12-general", "/blogs/12-ann", "/showthread.php", "/forumdisplay.php?f=12", "/about", "/member.php?u=12", "/forum/members/12-ann", "/calendar/12-party"]) assert.deepEqual(hits(path), [], path);
});

test("vBulletin: the empty post keeps its place, and pages their length", async () => {
  const r = await read3({ change: { setting: (cols, list) => [cols, [...list, { varname: "maxposts", value: "40" }]] } });
  assert.deepEqual(r.batches.flatMap((b) => b.holes ?? []), [{ topic: "10", sourceId: "106", createdAt: 1100000006 }]);
  assert.equal(r.batches.find((b) => b.perPage)?.perPage, 40);
});

test("vBulletin: banned and waiting members don't sign in with their old password", async () => {
  const people = [
    ["ann", 2], ["mail not confirmed", 3], ["waiting", 4], ["banned", 8], ["banned for now", 8], ["ban ran out", 8], ["ran out, but waiting before", 8], ["banned group", 8], ["row only", 2],
  ].map(([username, usergroupid], i) => ({ userid: 50 + i, username, joindate: 1, password: HASH, salt: "xyz", usergroupid }));
  const ban = (name, liftdate, usergroupid = 2) => ({ userid: people.find((p) => p.username === name).userid, usergroupid, bandate: 1, liftdate });
  const bans = table("vb_userban", "userid usergroupid bandate liftdate", [
    ban("banned", 0), ban("banned for now", LATER), ban("ban ran out", EARLIER), ban("ran out, but waiting before", EARLIER, 3), ban("row only", 0),
  ]);
  const NOT_BANNED = 32;
  const groups = (normal, banned) => (cols) => [`${cols} genericoptions`, [[1, 0], [2, normal], [3, normal], [4, normal], [8, banned]].map(([usergroupid, genericoptions]) => ({ usergroupid, forumpermissions: READ, genericoptions }))];
  const forum = (usergroup) => vb3({
    change: {
      user: (cols) => [cols, people], ...(usergroup ? { usergroup } : {}),
      post: (cols, rows) => [cols, [...rows, ...people.map(({ userid, username }) => ({ postid: userid, threadid: 10, parentid: 100, username, userid, dateline: 1100000050, pagetext: "hi", visible: 1 }))]],
    },
  });
  const of = async (text) => canSignIn(await collect(readVbulletin, text, { ...SITE, now: NOW * 1000 }));
  const r = await collect(readVbulletin, forum(groups(NOT_BANNED, 0)) + bans, { ...SITE, now: NOW * 1000 });
  assert.deepEqual(canSignIn(r), ["ann", "ban ran out"]);
  assert.ok(people.every(({ userid, username }) => byId(r, String(userid)) && r.members.some((m) => m.displayName === username)));
  assert.deepEqual(await of(forum(groups(0, NOT_BANNED)) + bans), ["ann", "ban ran out"], "up to 3.5 the option said the opposite");
  assert.deepEqual(await of(forum()), people.map((p) => p.username).filter((name) => !/^(?:mail not|waiting)/.test(name)).sort(), "nothing about bans, nobody banned");
});
