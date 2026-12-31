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

// Vanilla reader (public/js/import-readers/vanilla.js) on made-up dumps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseOldPath } from "../public/js/shared/old-paths.js";
import { UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { vanillaPasswordHash } from "../public/js/import-readers/old-passwords.js";
import { runUpload } from "../public/js/import-readers/upload-run.js";
import { readVanilla } from "../public/js/import-readers/vanilla.js";
import { assertSound, collect, dump, missingPosts, post, streamed, without } from "./helpers/import-dumps.js";
import { canSignIn } from "./helpers/old-forum.js";

const VIEW = "Vanilla.Discussions.View";
const BASE = "https://old.example";
const read = (tables, options = {}) => collect(readVanilla, dump(tables), { oldSiteUrl: `${BASE}/`, ...options });
const when = (n) => `2015-03-01 10:00:${String(n).padStart(2, "0")}`;
const discussion = (id, categoryId, more = {}) => ({
  DiscussionID: id, Type: null, CategoryID: categoryId, InsertUserID: 2, Name: `Topic ${id}`, Body: `start ${id}`, Format: "Html", Closed: 0, Announce: 0,
  DateInserted: when(id), DateUpdated: null, GroupID: null, ...more,
});
const comment = (id, discussionId, more = {}) => ({ CommentID: id, DiscussionID: discussionId, InsertUserID: 3, Body: `comment ${id}`, Format: "Html", DateInserted: when(id), DateUpdated: null, DateDeleted: null, ...more });
const right = (role, category, view) => ({ RoleID: role, JunctionTable: "Category", JunctionColumn: "PermissionCategoryID", JunctionID: category, [VIEW]: view });
const MD5 = createHash("md5").update("a test password").digest("hex");

/** Comments first, as in an alphabetical export. */
function forum(more = {}) {
  return {
    GDN_Comment: [
      comment(12, 12), comment(13, 12, { InsertUserID: 4 }), comment(14, 12, { InsertUserID: 0 }), comment(15, 12, { Body: "  " }),
      comment(16, 12, { DateDeleted: when(1) }), comment(17, 12, { Format: "Deleted" }), comment(18, 20), comment(19, 99), comment(20, 21, { InsertUserID: 77 }), comment(21, 25),
    ],
    GDN_Category: [
      { CategoryID: -1, ParentCategoryID: null, Name: "Root", PermissionCategoryID: -1 },
      { CategoryID: 1, ParentCategoryID: -1, Name: "Main &amp; more", PermissionCategoryID: -1, DisplayAs: "Heading" },
      { CategoryID: 2, ParentCategoryID: 1, Name: "Chat", PermissionCategoryID: -1 },
      { CategoryID: 3, ParentCategoryID: 1, Name: "Staff", PermissionCategoryID: 3 },
      { CategoryID: 4, ParentCategoryID: 3, Name: "Staff archive", PermissionCategoryID: 3 },
      { CategoryID: 5, ParentCategoryID: 3, Name: "Open door", PermissionCategoryID: 5 },
      { CategoryID: 6, ParentCategoryID: 1, Name: "Half switched", PermissionCategoryID: -1 },
      { CategoryID: 7, ParentCategoryID: 1, Name: "Nobody set this", PermissionCategoryID: 7 },
    ],
    GDN_Discussion: [
      discussion(12, 2, { Announce: 2, Closed: 1, DateUpdated: when(50) }), discussion(20, 3), discussion(21, 5), discussion(22, 4), discussion(23, 6), discussion(24, 2, { Type: "redirect", Body: 'This discussion has been <a href="https://old.example.com/discussion/12/topic-12">moved</a>.' }),
      discussion(25, 2, { GroupID: 9 }), discussion(26, 7), discussion(27, 404),
    ],
    GDN_Permission: [
      { RoleID: 2, JunctionTable: null, JunctionID: null, [VIEW]: 1 }, right(2, -1, 1), right(8, -1, 1), right(2, 3, 0), right(8, 3, 1), right(2, 5, 1), right(2, 6, 0),
    ],
    GDN_Role: [{ RoleID: 2, Name: "Guest", Type: "guest" }, { RoleID: 8, Name: "Member", Type: "member" }],
    GDN_User: [
      { UserID: 1, Name: "System", Password: "x", HashMethod: "random", Admin: 2, Deleted: 0, DateInserted: when(1) },
      { UserID: 2, Name: "Ada", Password: MD5, HashMethod: "Vanilla", Admin: 1, Deleted: 0, DateInserted: when(2) },
      { UserID: 3, Name: "Bo", Password: "$P$Bfaketest.fake.test.fake.test.f", HashMethod: "Vanilla", Admin: 0, Deleted: 0, DateInserted: when(3) },
      { UserID: 4, Name: "[Deleted User]", Password: "y", HashMethod: "Random", Admin: 0, Deleted: 1, DateInserted: when(4) },
      { UserID: 5, Name: "Never posted", Password: "", HashMethod: "", Admin: 0, Deleted: 0, DateInserted: when(5) },
    ],
    GDN_UserComment: [{ UserID: 3, CommentID: 12 }],
    GDN_UserDiscussion: [{ UserID: 3, DiscussionID: 12, Dismissed: 1 }],
    ...more,
  };
}
const ALL = ["12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "d-12", "d-20", "d-21", "d-22", "d-23", "d-24", "d-25", "d-26", "d-27"];

test("Vanilla: every discussion and comment comes once or is listed, and only what guests could read comes", async () => {
  const r = await read(forum());
  assertSound(r, ALL);
  assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ["12", "13", "14", "20", "d-12", "d-21"]);
  const closed = "private_place: guests could not read this board";
  assert.deepEqual(missingPosts(r), {
    15: "empty_message: undefined", 16: "unsupported: hidden on old forum", 17: "unsupported: hidden on old forum", 18: closed, 19: "unsupported: topic missing from backup", 21: closed,
    "d-20": closed, "d-22": closed, "d-23": closed, "d-24": "system_message: topic moved", "d-25": closed, "d-26": closed, "d-27": closed,
  });
  assert.deepEqual(r.places.map((p) => [p.sourceId, p.name, p.category]), [["2", "Chat", "Main & more"], ["5", "Open door", undefined]], "a private parent isn't named");
  assert.deepEqual(r.missing.filter((m) => m.kind === "place").map((m) => m.sourceId).sort(), ["3", "4", "6", "7"]);
});

test("Vanilla: ids, order, pins, edits, members", async () => {
  const r = await read(forum());
  const start = post(r, "d-12");
  assert.equal(start.sourceTopicId, "12", "old links to the discussion need it");
  assert.equal(start.body, "**Topic 12**\n\nstart 12");
  assert.deepEqual([start.pinned, start.locked, start.editedAt - start.createdAt], [true, true, 38]);
  assert.equal(start.createdAt, Date.UTC(2015, 2, 1, 10, 0, 12) / 1000);
  assert.equal(post(r, "12").topicId, "d-12", "comment 12 isn't discussion 12");
  const names = Object.fromEntries(r.members.map((m) => [m.sourceId, m.displayName]));
  assert.deepEqual(names, { 2: "Ada", 3: "Bo", 4: "former member", 77: "former member", guest: "Guest" });
  assert.deepEqual(r.members.find((m) => m.sourceId === "2").passwordHash, { scheme: "md5", hash: MD5 });
  assert.equal(r.members.find((m) => m.sourceId === "3").passwordHash.scheme, "phpass");
  assert.equal(r.members.find((m) => m.sourceId === "4").passwordHash, undefined);
});

test("Vanilla: a moved discussion's old number leads on, and an imported plain md5 password is known", async () => {
  const r = await read(forum());
  assert.deepEqual(r.posts.find((p) => p.sourceId === "d-12").sourceTopicAliases, ["24"]);
  assert.deepEqual(vanillaPasswordHash({ Password: MD5, HashMethod: "md5" }), { scheme: "md5", hash: MD5 });
});

test("Vanilla: without rights there is no import, and unknown roles open nothing", async () => {
  for (const table of ["GDN_Permission", "GDN_Role", "GDN_Category"]) {
    await assert.rejects(read(without(forum(), table)), /private boards can't be told/, table);
  }
  const nobody = await read(forum({ GDN_Role: [{ RoleID: 2, Name: "Guest", Type: "member" }] }));
  assert.equal(nobody.posts.length, 0, "no guest role: private");
  assertSound(nobody, ALL);
  const old = await read(forum({ GDN_Role: [{ RoleID: 2, Name: "Guest" }] }));
  assert.equal(old.posts.length, 6, "before 2.1 role 2 was the guests'");
  const role = { RoleID: 2, Name: "Guest", PersonalInfo: 0, CanSession: 0 };
  const posts = async (more) => (await read(forum(more))).posts.length;
  assert.equal(await posts({ GDN_Role: [role] }), 6, "2.2 has no types either");
  assert.equal(await posts({ GDN_Role: [{ ...role, CanSession: 1 }] }), 0, "a role that signs in is no visitor");
  await assert.rejects(read(forum({ GDN_Role: [{ RoleID: 2, Name: "Guest", PersonalInfo: 0 }] })), /CanSession/);
});

test("Vanilla: small-letter tables, another prefix, a wrong prefix", async () => {
  const renamed = (name) => Object.fromEntries(Object.entries(forum()).map(([table, rows]) => [name(table), rows]));
  assert.equal((await read(renamed((t) => t.toLowerCase()))).posts.length, 6);
  assert.equal((await read(renamed((t) => t.replace("GDN_", "f1_")))).posts.length, 6);
  assert.equal((await read(renamed((t) => t.replace("GDN_", "f1_")), { prefix: "F1_" })).posts.length, 6);
  await assert.rejects(read(forum(), { prefix: "no_" }), /Vanilla tables/);
});

test("Vanilla: a plugin's mark on a discussion or comment keeps it back", async () => {
  const r = await read(forum({ GDN_SecretTopic: [{ DiscussionID: 21, IsPrivate: 1 }], GDN_Hush: [{ CommentID: 12, Hidden: 1 }, { CommentID: 13, Hidden: 0 }] }));
  assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ["13", "14", "d-12"]);
  assertSound(r, ALL);
  const own = await read(forum({ GDN_Discussion: [discussion(12, 2, { IsHidden: 1 }), discussion(21, 5, { IsHidden: 0 })] }));
  assert.deepEqual(own.posts.map((p) => p.sourceId).sort(), ["20", "d-21"]);
});

test("Vanilla: files, polls, messages and the log", async () => {
  const media = (id, table, foreign, name, type, path, more = {}) => ({ MediaID: id, ForeignTable: table, ForeignID: foreign, Name: name, Type: type, Path: path, Size: 10, Active: 1, ...more });
  const r = await read(forum({
    GDN_Discussion: [
      discussion(12, 2, { Body: 'look <img src="/uploads/editor/a.png"> and <img src="https://other.example/uploads/b.png"> [hide]<img src="/uploads/secret.png">[/hide]' }), discussion(20, 3),
    ],
    GDN_Media: [
      media(1, "Discussion", 12, "a.png", "image/png", "/editor/a.png"), media(2, "comment", 12, "manual.pdf", "application/pdf", "2015/manual.pdf"),
      media(3, "comment", 13, "far.png", "image/png", "~cf/far.png"), media(4, "discussion", 12, "secret.png", "image/png", "secret.png"), media(5, "embed", 12, "c.png", "image/png", "c.png"),
      media(6, "comment", 13, "off.png", "image/png", "off.png", { Active: 0 }),
    ],
    GDN_Poll: [{ PollID: 1, Name: "Tea?", DiscussionID: 12 }, { PollID: 2, Name: "Fire them?", DiscussionID: 20 }],
    GDN_ConversationMessage: [{ MessageID: 1, Body: "psst" }, { MessageID: 2, Body: "psst" }],
    GDN_Log: [{ LogID: 1, Operation: "Delete", RecordType: "Comment", Data: "gone words" }, { LogID: 2, Operation: "Edit", RecordType: "Comment", Data: "old words" }],
  }));
  const start = post(r, "d-12");
  assert.deepEqual(start.images.map((i) => [i.sourceId, i.url]), [["1", `${BASE}/uploads/editor/a.png`]], "once, though the text names it too");
  assert.ok(start.body.includes("https://other.example/uploads/b.png"));
  const about = r.missing.filter((m) => !["post", "place"].includes(m.kind)).map((m) => `${m.sourceId} ${m.reason} ${m.detail}`);
  for (const line of ["d-12 unsupported secret.png (hidden on old forum)", "12 file_not_image manual.pdf", "13 image_fetch_failed old site address not given", "d-12 poll Tea?", "d-20 private_place poll",
    "pm:* private_place private messages: 2", "log:* unsupported deleted or never approved on old forum: 1", "d-12 unsupported part of the post was hidden from visitors on old forum"]) assert.ok(about.includes(line), line);
  assert.ok(!JSON.stringify(r).match(/Fire them|psst|gone words|old words|off\.png/));
});

test("Vanilla: each post in its own format", async () => {
  const quote = { embedType: "quote", recordType: "comment", recordID: 12, insertUser: { name: "Bo" }, format: "Rich", bodyRaw: [{ insert: "tea\n" }] };
  const bodies = {
    12: ["Html", 'a\nb <b>c</b> &eacute; <blockquote class="Quote" rel="Bo">q</blockquote>[spoiler]s[/spoiler]', "a\nb **c** é\n\n> **Bo** wrote:\n> q\n\n||s||"],
    13: ["BBCode", '[quote="Bo;c-12"]tea[/quote]no [i]milk[/i] [hide]secret[/hide]', "> **Bo** wrote:\n> tea\n\nno *milk*"],
    14: ["Markdown", "**m** [l](https://x.example)\n>! boo\n\n<!-- secret -->end", "**m** [l](https://x.example)\n||boo||\n\nend"],
    15: ["Text", "<b>typed</b> *so*", "<b>typed</b> *so*"],
    16: ["Rich", JSON.stringify([{ insert: "hi " }, { insert: "you", attributes: { bold: true } }, { insert: "\n" }, { insert: { "embed-external": { data: quote } } }, { insert: "x" }, { insert: "\n", attributes: { list: "bullet" } }]),
      "hi **you**\n\n> **Bo** wrote:\n> tea\n\n- x"],
    17: ["rich2", JSON.stringify([{ type: "h2", children: [{ text: "H" }] }, { type: "p", children: [{ text: "a", italic: true }, { type: "a", url: "https://x.example", children: [{ text: "l" }] }] }]), "## H\n*a*[l](https://x.example)"],
    18: ["Rich", '[{"insert":"cut o', null],
    19: ["Wysiwyg", "<p>one\ntwo</p><!-- secret --><p style=\"display:none\">secret</p><p>three</p>", "one two\n\nthree"],
  };
  const r = await read(forum({ GDN_Comment: Object.entries(bodies).map(([id, [format, body]]) => comment(Number(id), 12, { Format: format, Body: body })) }));
  for (const [id, [format, , want]] of Object.entries(bodies)) {
    if (want === null) assert.equal(missingPosts(r)[id], "empty_message: undefined");
    else assert.equal(post(r, id).body, want, format);
  }
  assert.deepEqual([post(r, "13").replyToId, post(r, "16").replyToId, post(r, "12").replyToId], ["12", "12", undefined]);
  assert.ok(!JSON.stringify(r).includes("secret"));
});

test("Vanilla: UTF-8 that was stored as latin1 is mended, a quoted mishap isn't", async () => {
  const doubled = (s) => Buffer.from(s, "utf8").toString("latin1");
  const users = (name) => [{ UserID: 2, Name: name, Password: "", HashMethod: "", Admin: 0, Deleted: 0, DateInserted: when(2) }];
  const broken = await read(forum({ GDN_User: users(doubled("Zoë")), GDN_Discussion: [discussion(12, 2, { Name: doubled("Café"), Body: doubled("thé ñ") })] }));
  assert.equal(post(broken, "d-12").body, "**Café**\n\nthé ñ");
  assert.equal(broken.members.find((m) => m.sourceId === "2").displayName, "Zoë");
  const fine = await read(forum({ GDN_User: users("Zoë"), GDN_Discussion: [discussion(12, 2, { Name: "Café", Body: `why does it say ${doubled("é")}?` })] }));
  assert.ok(post(fine, "d-12").body.includes(doubled("é")));
});

test("Vanilla: passwords from every forum it took over", () => {
  const hash = (HashMethod, Password) => vanillaPasswordHash({ HashMethod, Password });
  const sha = createHash("sha256").update("x").digest("hex");
  assert.deepEqual(hash("vanilla", "$2y$10$fake-test-hash-one"), { scheme: "bcrypt", hash: "$2y$10$fake-test-hash-one" });
  assert.deepEqual(hash("vbulletin", `${MD5}a$l`), { scheme: "vbulletin-md5", hash: MD5, salt: "a$l" });
  assert.deepEqual(hash("mybb", `${MD5}:salt`), { scheme: "mybb-as-vanilla", hash: MD5, salt: "salt" });
  assert.deepEqual(hash("smf", `${MD5}$Ada`), { scheme: "smf-sha1", hash: MD5, salt: "Ada" });
  assert.deepEqual(hash("xenforo", `a:3:{s:4:"hash";s:64:"${sha}";s:4:"salt";s:2:"zz";s:8:"hashFunc";s:6:"sha256";}`), { scheme: "xenforo-sha256", hash: sha, salt: "zz" });
  assert.equal(hash("Vanilla", "typed in plain letters"), undefined, "a password itself is never carried");
  assert.equal(hash("reset", MD5), undefined);
});

test("Vanilla: the owner is asked about plugins, as no backup lists them", async () => {
  const io = { json: async () => ({ jobId: 1 }), put: async () => ({}) };
  const request = { source: "vanilla", communityName: "x", consent: {} };
  await assert.rejects(runUpload(new Blob([dump(forum())]), request, io), UnknownAddonsError);
});

test("Vanilla: old addresses", () => {
  const hits = (path) => {
    const url = new URL(path, BASE);
    return parseOldPath(url.pathname, url.search).filter((hit) => hit.source === "vanilla").map((hit) => `${hit.kind}:${hit.id}`);
  };
  for (const path of ["/discussion/12/some-title", "/discussion/12/some-title/p3", "/discussion/12", "/forum/discussion/12/x#latest", "/index.php?p=/discussion/12/some-title", "/forum/?p=%2Fdiscussion%2F12%2Fx", "/comments.php?DiscussionID=12"]) {
    assert.deepEqual(hits(path), ["topic:12"], path);
  }
  for (const path of ["/discussion/comment/34#Comment_34", "/discussion/comment/34/", "/index.php?p=/discussion/comment/34"]) assert.deepEqual(hits(path), ["post:34"], path);
  for (const path of ["/discussions/p2", "/discussion/embed/12", "/categories/12"]) assert.deepEqual(hits(path), [], path);
});

test("Vanilla: a 50 MB backup streams, with the comments before their discussions", { timeout: 120_000 }, async () => {
  const { GDN_Comment, GDN_Discussion, ...rest } = forum();
  const TOPICS = 200;
  const COMMENTS = 50_000;
  const words = "tea and biscuits ".repeat(60);
  const small = dump(rest);
  const [head] = dump({ GDN_Comment: GDN_Comment.slice(0, 1) }).split("INSERT");
  const topics = dump({ GDN_Discussion: Array.from({ length: TOPICS }, (_, i) => ({ ...GDN_Discussion[2], CategoryID: 2, DiscussionID: i + 1, Name: `T${i}` })) });
  const chunks = function* () {
    yield head;
    for (let from = 1; from <= COMMENTS; from += 100) {
      yield `INSERT INTO \`GDN_Comment\` VALUES ${Array.from({ length: 100 }, (_, i) => `(${from + i},${((from + i) % TOPICS) + 1},3,'${words}${from + i}','Html','${when(1)}',NULL,NULL)`).join(",")};\n`;
    }
    yield small;
    yield topics;
  };
  const { posts, megabytes, bytes } = await streamed(readVanilla, chunks, { oldSiteUrl: BASE });
  assert.ok(bytes / 3 > 50e6, `${bytes / 3} bytes`);
  assert.equal(posts, TOPICS + COMMENTS);
  assert.ok(megabytes < 30, `${megabytes} MB`);
});

test("Vanilla: a category keeps the word in its address, and the empty comment its place", async () => {
  const tables = forum();
  const r = await read({ ...tables, GDN_Category: tables.GDN_Category.map((row) => ({ ...row, UrlCode: `code-${row.CategoryID}` })) });
  assert.deepEqual(r.places.find((p) => p.sourceId === "2").slugs, ["code-2"]);
  assert.deepEqual(r.batches.flatMap((b) => b.holes ?? []).map((h) => [h.topic, h.sourceId]), [["12", "15"]]);
});

test("Vanilla: banned members don't sign in with their old password, unconfirmed ones do as they did", async () => {
  const SIGN_IN = "Garden.SignIn.Allow";
  const people = [["ann", 0, 8], ["banned", 1, 8], ["banned by a rule", 2, 8], ["not confirmed", 0, 8, 0, 0], ["applicant", 0, 4], ["admin", 0, 4, 1], ["no role", 0]]
    .map(([Name, Banned, role, Confirmed = 1, Admin = 0], i) => ({ UserID: 50 + i, Name, Password: MD5, HashMethod: "Vanilla", Admin: Name === "admin" ? 1 : Admin, Deleted: 0, DateInserted: when(1), Banned, Confirmed, role }));
  const tables = (allowed) => forum({
    GDN_Comment: [...forum().GDN_Comment, ...people.map((p) => comment(p.UserID, 12, { InsertUserID: p.UserID }))],
    GDN_Permission: [...forum().GDN_Permission.map((row) => ({ JunctionColumn: null, ...row, [SIGN_IN]: 0 })), ...[4, 8].map((RoleID) => ({ RoleID, JunctionTable: null, JunctionColumn: null, JunctionID: null, [VIEW]: 1, [SIGN_IN]: allowed.includes(RoleID) ? 1 : 0 }))],
    GDN_User: people.map(({ role, ...p }) => ({ ...p, About: String(role) })),
    GDN_UserRole: people.filter((p) => p.role).map((p) => ({ UserID: p.UserID, RoleID: p.role })),
  });
  const r = await read(tables([8]));
  assert.deepEqual(canSignIn(r), ["admin", "ann", "no role", "not confirmed"], "2.0 let applicants do nothing");
  assert.ok(people.every((p) => post(r, String(p.UserID)) && r.members.some((m) => m.displayName === p.Name)));
  assert.deepEqual(canSignIn(await read(tables([4, 8]))), ["admin", "ann", "applicant", "no role", "not confirmed"]);
  assert.deepEqual(canSignIn(await read(tables([]))), ["admin", "ann", "applicant", "no role", "not confirmed"], "a right nobody has says nothing");
  const bare = { ...tables([8]), GDN_User: people.map(({ UserID, Name }) => ({ UserID, Name, Password: MD5, HashMethod: "Vanilla", DateInserted: when(1) })) };
  assert.ok(canSignIn(await read(bare)).includes("banned"), "no such column, nobody banned");
});
