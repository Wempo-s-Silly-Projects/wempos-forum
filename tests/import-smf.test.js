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

// SMF reader (public/js/import-readers/smf.js) on made-up dumps of 1.1, 2.0
// and 2.1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseOldPath } from "../public/js/shared/old-paths.js";
import { needKnownAddons, UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { readSmf } from "../public/js/import-readers/smf.js";
import { LegacyText, utf8OrLegacy } from "../public/js/import-readers/legacy-text.js";
import { convertSmfText } from "../public/js/import-readers/smf-markup.js";
import { bytesToText } from "../public/js/import-readers/sql-dump.js";
import { runUpload } from "../public/js/import-readers/upload-run.js";
import { canSignIn, dumpTable, EARLIER, LATER, NOW, readAll, source } from "./helpers/old-forum.js";

const sha1 = (s) => createHash("sha1").update(s).digest("hex");
const FAKE_BCRYPT = "$2y$10$fake-test-hash-smf";

const settings = (more = {}) => Object.entries({ allow_guestAccess: "1", attachmentEnable: "1", pollMode: "1", recycle_enable: "0", recycle_board: "9", global_character_set: "UTF-8", ...more })
  .map(([variable, value]) => ({ variable, value }));
const board = (id, more = {}) => ({ id_board: id, id_cat: 1, id_parent: 0, member_groups: "-1,0,2", id_profile: 1, name: `Board ${id}`, redirect: "", deny_member_groups: "", ...more });
const topic = (id, first, more = {}) => ({ id_topic: id, is_sticky: 0, id_board: 1, id_first_msg: first, id_poll: 0, locked: 0, approved: 1, num_replies: 1, id_redirect_topic: 0, ...more });
const message = (id, topicId, more = {}) => ({
  id_msg: id, id_topic: topicId, id_board: 1, poster_time: 1200000000 + id, id_member: 2, subject: `Re: Topic ${topicId}`, poster_name: "sam", modified_time: 0, body: `text ${id}`, icon: "xx", approved: 1, ...more,
});
const file = (id, msg, more = {}) => ({ id_attach: id, id_thumb: 0, id_msg: msg, id_member: 0, attachment_type: 0, filename: `pic${id}.png`, size: 100, mime_type: "image/png", approved: 1, ...more });
const right = (permission, more = {}) => ({ id_group: -1, id_profile: 1, permission, add_deny: 1, ...more });

/** A 2.1 forum with every awkward case in it. */
const TABLES = {
  settings: settings(),
  categories: [{ id_cat: 1, name: "Games &amp; more" }],
  boards: [
    board(1, { name: "General &amp; chat" }), board(2, { member_groups: "0,2", name: "Staff" }), board(3, { redirect: "https://example.com" }), board(4, { deny_member_groups: "-1" }),
    board(5, { id_profile: 2, name: "No files" }), board(9, { name: "Recycle Bin" }),
  ],
  board_permissions: [right("view_attachments"), right("poll_view"), right("view_attachments", { id_group: 2, id_profile: 2 })],
  topics: [
    topic(1, 1, { is_sticky: 1, locked: 1, id_poll: 3 }), topic(2, 10, { id_board: 2 }), topic(3, 12, { approved: 0 }), topic(4, 13), topic(5, 16, { id_board: 9 }),
    topic(6, 17, { id_board: 4, id_poll: 4 }), topic(7, 18, { locked: 1, num_replies: 0, id_redirect_topic: 1 }), topic(8, 19, { locked: 1, num_replies: 0 }), topic(9, 20, { id_board: 5 }),
  ],
  // Replies first, as a dump may list them in any order.
  messages: [
    message(2, 1, { id_member: 0, poster_name: "Gwen", body: "[quote author=Two Words link=msg=1 date=1200000001]first[/quote]hi<br />there &amp; [b]you[/b]" }),
    message(3, 1, { modified_time: 1200009999, body: "[quote author=Gwen link=topic=1.msg2#msg2 date=1200000002]hi[/quote]yes" }),
    message(1, 1, { subject: "Hello &quot;all&quot;", body: "first" }),
    message(4, 1, { approved: 0 }), message(5, 1, { body: "" }),
    message(10, 2), message(11, 2), message(12, 3),
    message(13, 4, { approved: 0, subject: "Kept title" }), message(14, 4), message(15, 4, { id_member: 77, poster_name: "gone member" }),
    message(16, 5), message(17, 6),
    message(18, 7, { icon: "moved", subject: "MOVED: Hello", body: "This topic has been moved" }), message(19, 8, { icon: "moved" }), message(20, 9), message(99, 98),
  ],
  members: [
    { id_member: 1, member_name: "Admin&amp;Co", real_name: "The Admin", date_registered: 1100000000, passwd: sha1("admin&amp;copw"), password_salt: "ab12", lngfile: "" },
    { id_member: 2, member_name: "Sam", real_name: "Sammy", date_registered: 1100000001, passwd: FAKE_BCRYPT, password_salt: "x", lngfile: "" },
  ],
  attachments: [file(1, 1), file(2, 1, { attachment_type: 3 }), file(3, 0, { attachment_type: 1 }), file(4, 1, { approved: 0 }), file(5, 20), file(6, 1, { filename: "a.zip", mime_type: "application/zip" })],
  polls: [{ id_poll: 3, question: "Tea or coffee?" }, { id_poll: 4, question: "secret question" }],
  personal_messages: [{ id_pm: 1, body: "psst" }, { id_pm: 2, body: "psst" }],
  log_packages: [{ id_install: 1, package_id: "", name: "", install_state: 0 }],
  log_topics: [{ id_member: 1, id_topic: 1 }],
  user_drafts: [{ id_draft: 5, id_topic: 1, body: "not sent" }],
};
const dump = (more = {}, prefix = "smf_") => Object.entries({ ...TABLES, ...more }).filter(([, rows]) => rows).map(([name, rows]) => dumpTable(prefix + name, rows)).join("\n#\n");
const read = (more, options) => readAll(readSmf, source(dump(more)), options);

test("SMF 2: every message comes or is listed, with the reason", async () => {
  const r = await read();
  assert.deepEqual(r.ids.map(Number), TABLES.messages.map((m) => m.id_msg).sort((a, b) => a - b));
  assert.deepEqual(r.posts.map((p) => p.sourceId).sort((a, b) => a - b), ["1", "2", "3", "14", "15", "17", "20"]);
  assert.deepEqual(r.why("4"), ["unsupported", "hidden on old forum"]);
  assert.deepEqual(r.why("5"), ["empty_message", undefined]);
  assert.deepEqual(r.why("10"), ["private_place", "guests could not read this board"]);
  assert.deepEqual(r.why("12"), ["unsupported", "topic hidden on old forum"]);
  assert.deepEqual(r.why("16"), ["private_place", "the old forum's recycle bin"]);
  assert.deepEqual(r.why("18"), ["system_message", "link to a moved topic"]);
  assert.deepEqual(r.why("19"), ["system_message", "link to a moved topic"]);
  assert.deepEqual(r.why("99"), ["unsupported", "topic missing from backup"]);
  assert.equal(r.missing.find((m) => m.sourceId === "pm:*").detail, "private messages: 2");
  assert.deepEqual(r.places.map((p) => [p.name, p.category]), [["General & chat", "Games & more"], ["Board 4", "Games & more"], ["No files", "Games & more"]]);
  assert.deepEqual(r.missing.filter((m) => m.kind === "place").map((m) => m.place), ["Staff", "Recycle Bin"]);
});

test("SMF 2: topics, replies, names, dates and links", async () => {
  const r = await read();
  const first = r.post("1");
  assert.equal(first.body, '**Hello "all"**\n\nfirst');
  assert.equal(first.pinned, true);
  assert.equal(first.locked, true);
  assert.equal(first.sourceTopicId, "1");
  assert.deepEqual(first.sourceTopicAliases, ["7"]);
  assert.equal(first.createdAt, 1200000001);
  const guest = r.post("2");
  assert.equal(guest.authorId, "guest:Gwen");
  assert.equal(guest.body, "> **Two Words** wrote:\n> first\n\nhi\nthere & **you**");
  assert.equal(guest.replyToId, undefined, "answering the first post is just a reply");
  assert.equal(r.post("3").replyToId, "2");
  assert.equal(r.post("3").editedAt, 1200009999);
  // Its first post was waiting for approval: the next one starts the topic.
  assert.equal(r.post("14").body, "**Kept title**\n\ntext 14");
  assert.equal(r.post("15").topicId, "14");
  assert.equal(r.members.find((m) => m.sourceId === "77").displayName, "gone member");
  assert.equal(r.members.find((m) => m.sourceId === "2").displayName, "Sammy");
});

test("SMF 2: pictures only where visitors could load them", async () => {
  const r = await read();
  assert.deepEqual(r.post("1").images.map((i) => [i.sourceId, i.url]), [["1", "https://old.example/forum/index.php?action=dlattach;topic=1.0;attach=1;image"]]);
  assert.deepEqual(r.post("20").images, []);
  const files = r.missing.filter((m) => m.kind === "file").map((m) => [m.sourceId, m.reason, m.detail]);
  assert.deepEqual(files, [["1", "file_not_image", "a.zip"], ["1", "unsupported", "pic4.png (hidden on old forum)"], ["20", "unsupported", "pic5.png (hidden on old forum)"]]);
});

test("SMF 2: polls are listed, a private one without its question", async () => {
  const closed = await read({ settings: settings({ deny_boards_access: "1" }) });
  assert.deepEqual(closed.missing.filter((m) => m.detail === "Tea or coffee?" || m.detail === "poll").map((m) => [m.sourceId, m.reason, m.detail]), [["1", "poll", "Tea or coffee?"], ["17", "private_place", "poll"]]);
  assert.ok(!JSON.stringify(closed.missing).includes("secret question"));
});

test("SMF 2: who may read a board", async () => {
  // The deny list counts only when the owner switched it on.
  assert.ok((await read()).post("17"));
  assert.equal((await read({ settings: settings({ deny_boards_access: "1" }) })).why("17")[0], "private_place");
  // No visitors at all, or a backup that doesn't say.
  assert.equal((await read({ settings: settings({ allow_guestAccess: "0" }) })).posts.length, 0);
  assert.equal((await read({ settings: [{ variable: "x", value: "1" }] })).posts.length, 0);
  // 2.1 also has a table of its own for it.
  const view = [{ id_group: -1, id_board: 5, deny: 0 }, { id_group: 2, id_board: 1, deny: 0 }];
  assert.deepEqual((await read({ board_permissions_view: view })).posts.map((p) => p.sourceId), ["20"]);
  for (const gone of ["settings", "boards", "board_permissions"]) await assert.rejects(read({ [gone]: null }), /permission tables/);
});

test("SMF: mods stop the import until the owner has said something", async () => {
  assert.deepEqual((await read()).addons, []);
  const pack = (id, name) => ({ id_install: 1, package_id: id, name, install_state: 1 });
  const r = await read({ log_packages: [pack("smf:smf-2.0.15", "SMF 2.0.15 Update"), pack("smf:hide", "SMF hide tag"), pack("sam:hider", "Hide Things")] });
  assert.deepEqual(r.addons.map((a) => a.id), ["smf:hide", "sam:hider"]);
  assert.throws(() => needKnownAddons("smf", r.addons), UnknownAddonsError);
  const hooked = await read({ settings: settings({ integrate_pre_load: "sneaky_function" }) });
  assert.match(hooked.addons[0].name, /sneaky_function/);
  // 1.1 kept no list: that has to be asked too.
  assert.equal((await read({ log_packages: null })).addons, null);
});

test("SMF: a mod's own table that hides a topic or a post counts", async () => {
  const r = await read({ secret_topics: [{ id_topic: 9, is_hidden: 1 }], post_flags: [{ id_msg: 3, hidden: 1 }] });
  assert.equal(r.why("20")[0], "unsupported");
  assert.equal(r.why("3")[0], "unsupported");
});

test("SMF 1.1: the older column names, board rights and an old charset", async () => {
  const cyrillic = (s) => Buffer.from([...s].map((c) => (c >= "А" && c <= "я" ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0))));
  const text = [
    dumpTable("old_settings", settings({ global_character_set: "windows-1251" })),
    dumpTable("old_categories", [{ ID_CAT: 1, name: "Раздел" }]),
    dumpTable("old_boards", [
      { ID_BOARD: 1, ID_CAT: 1, ID_PARENT: 0, memberGroups: "-1,0", permission_mode: 0, name: "Привет" }, { ID_BOARD: 2, ID_CAT: 1, ID_PARENT: 0, memberGroups: "0", permission_mode: 0, name: "Тайна" },
    ]),
    dumpTable("old_board_permissions", [{ ID_GROUP: -1, ID_BOARD: 0, permission: "view_attachments", addDeny: 1 }]),
    dumpTable("old_topics", [{ ID_TOPIC: 1, isSticky: 1, ID_BOARD: 1, ID_FIRST_MSG: 1, ID_POLL: 0, locked: 0, numReplies: 1 }, { ID_TOPIC: 2, isSticky: 0, ID_BOARD: 2, ID_FIRST_MSG: 3, ID_POLL: 0, locked: 0, numReplies: 0 }]),
    dumpTable("old_messages", [
      { ID_MSG: 1, ID_TOPIC: 1, posterTime: 1100000000, ID_MEMBER: 1, subject: "Тема", posterName: "Иван", modifiedTime: 0, body: "Привет&nbsp;всем<br />[tt]код[/tt]", icon: "xx" },
      { ID_MSG: 2, ID_TOPIC: 1, posterTime: 1100000001, ID_MEMBER: 0, subject: "Re: Тема", posterName: "Гость", modifiedTime: 5, body: "Да", icon: "xx" },
      { ID_MSG: 3, ID_TOPIC: 2, posterTime: 1100000002, ID_MEMBER: 1, subject: "нет", posterName: "Иван", modifiedTime: 0, body: "нет", icon: "xx" },
    ]),
    dumpTable("old_members", [{ ID_MEMBER: 1, memberName: "Ivan", realName: "Иван", dateRegistered: 1000000000, passwd: sha1("ivanpw"), passwordSalt: "abcd", lngfile: "" }]),
    dumpTable("old_attachments", [{ ID_ATTACH: 4, ID_THUMB: 0, ID_MSG: 1, ID_MEMBER: 0, attachmentType: 0, filename: "a.jpg", size: 5 }]),
  ].join("");
  const bytes = cyrillic(text);
  const r = await readAll(readSmf, () => bytesToText((async function* () { for (let i = 0; i < bytes.length; i += 61) yield bytes.subarray(i, i + 61); })()));
  assert.deepEqual(r.places.map((p) => [p.name, p.category]), [["Привет", "Раздел"]]);
  assert.equal(r.post("1").body, "**Тема**\n\nПривет всем\n`код`");
  assert.equal(r.post("1").pinned, true);
  assert.equal(r.post("1").images.length, 1);
  assert.equal(r.post("2").authorId, "guest:Гость");
  assert.equal(r.why("3")[0], "private_place");
  assert.equal(r.members.find((m) => m.sourceId === "1").displayName, "Иван");
});

test("a file in mixed encodings, cut anywhere, reads the same", () => {
  const bytes = Buffer.concat([Buffer.from("\ufeffa\u00e9\u20ac\u{1F600} "), Buffer.from([0xe9, 0x20, 0xe2, 0x82, 0x20]), Buffer.from("ok\u20ac"), Buffer.from([0xe2, 0x82])]);
  const want = "a\u00e9\u20ac\u{1F600} \u00e9 \u00e2\u201a ok\u20ac\u00e2\u201a";
  for (let size = 1; size <= bytes.length; size += 1) {
    const decoder = utf8OrLegacy();
    let out = "";
    for (let i = 0; i < bytes.length; i += size) out += decoder.push(bytes.subarray(i, i + size));
    assert.equal(out + decoder.end(), want, `pieces of ${size}`);
  }
  // UTF-8 that went through a latin1 table twice, and text that was fine.
  assert.equal(new LegacyText("").fix("caf\u00c3\u00a9"), "caf\u00e9");
  assert.equal(new LegacyText("").fix("caf\u00e9 \u20ac"), "caf\u00e9 \u20ac");
});

test("SMF: an upload knows the reader", async () => {
  let pieces = 0;
  const text = dump();
  const io = { json: async () => ({ jobId: 1 }), put: async () => { pieces += 1; return {}; } };
  await runUpload({ size: text.length, stream: () => new Blob([text]).stream() }, { source: "smf", communityName: "x", consent: { ownerOfForum: true, membersTold: true }, harmlessAddons: [] }, io);
  assert.ok(pieces > 0);
});

test("SMF: the stored passwords, with the name they were mixed with", async () => {
  const people = [["1", "Admin&amp;Co", sha1("admin&amp;copw")], ["2", "Sam", FAKE_BCRYPT], ["3", "Old", "a".repeat(32), ""], ["4", "Odd", "something else"]]
    .map(([id_member, member_name, passwd, password_salt = "x"]) => ({ id_member, member_name, real_name: "", date_registered: 1, passwd, password_salt, lngfile: "" }));
  const r = await read({ members: people, messages: people.map((m) => message(Number(m.id_member), 1, { id_member: m.id_member })) });
  const hash = (id) => r.members.find((m) => m.sourceId === id).passwordHash;
  assert.equal(hash("1").scheme, "smf-sha1");
  assert.equal(sha1(`${hash("1").salt}pw`), hash("1").hash);
  assert.deepEqual(hash("2"), { scheme: "smf-bcrypt", hash: FAKE_BCRYPT, salt: "sam" });
  assert.deepEqual(hash("3"), { scheme: "smf-md5-hmac", hash: "a".repeat(32), salt: "old" });
  assert.equal(hash("4"), undefined);
});

test("SMF post text", () => {
  const cases = [
    ["[url=http://a.example/x]a[/url] [iurl]http://b.example[/iurl]", "[a](http://a.example/x) http://b.example"],
    ["[url=&quot;http://a.example/x&quot;]a[/url]", "[a](http://a.example/x)"],
    ["[code]a &lt; b<br />&#91;b]x[/code]", "```\na < b\n[b]x\n```"],
    ["[nobbc]&#91;b]x&#91;/b][/nobbc]", "[b]x[/b]"],
    ["&#91;b]no&#91;/b] &amp;lt;", "[b]no[/b] &lt;"],
    ["[list]<br />[li]a[/li]<br />[li]b[/li]<br />[/list]", "- a\n- b"],
    ["[me=Sam]waves[/me]", "* Sam waves"],
    ["[time]0[/time]", "1970-01-01 00:00"],
    ["[glow=red,2,300]hot[/glow] [color=red]c[/color]", "hot c"],
    ["a[hr]b", "a\nb"],
    ["[b]a[hr]b[/b]", "**a\nb**"],
    ["[spoiler]boo[/spoiler]", "||boo||"],
    ["thanks [member=12]Sam[/member]", "thanks Sam"],
    ["[html]&lt;b&gt;x&lt;/b&gt; y[/html]", "**x** y"],
    ["[quote]plain[/quote]", "> plain"],
    ["[unknown]stays[/unknown] [b]open", "[unknown]stays[/unknown] [b]open"],
    ["[youtube]https://www.youtube.com/watch?v=abc[/youtube]", "https://www.youtube.com/watch?v=abc"],
  ];
  for (const [from, to] of cases) assert.equal(convertSmfText(from).text, to, from);
  assert.deepEqual(convertSmfText("[img width=5]http://a.example/i.png[/img]").remoteImages, ["http://a.example/i.png"]);
  assert.deepEqual(convertSmfText("[quote author=A link=topic=3.msg9#msg9 date=1]x[/quote]").quoted, { post: "9", topic: "3" });
  assert.equal(convertSmfText("[b]x[/b]", { bbcode: false }).text, "[b]x[/b]");
});

test("SMF: text a mod kept from visitors stays behind", () => {
  const r = convertSmfText("open [hide]the password[/hide] [html]&lt;span style=&quot;display:none&quot;&gt;note&lt;/span&gt;[/html]");
  assert.equal(r.text, "open");
  assert.equal(r.hiddenParts, 2);
});

test("SMF post text made to be slow isn't", () => {
  for (const wall of ["[quote author=", "[code]", "[quote author=a link=topic=", "[html]", "[list][li]", "<br />", "[quote author=   "]) {
    const start = performance.now();
    convertSmfText(wall.repeat(20_000));
    assert.ok(performance.now() - start < 3000, wall);
  }
});

test("SMF's old addresses", () => {
  const cases = [
    ["/index.php?topic=12.0", "topic:12"], ["/index.php?topic=12", "topic:12"], ["/index.php/topic,12.0.html", "topic:12"], ["/index.php/topic,12.msg34.html", "post:34"],
    ["/index.php?topic=12.msg34#msg34", "post:34"], ["/forum/index.php?topic=12.msg34;topicseen#new", "post:34"], ["/forum/?topic=12.15", "topic:12"],
    ["/index.php?PHPSESSID=ab12&topic=12.0", "topic:12"], ["/index.php?action=printpage;topic=12.0", "topic:12"], ["/index.php?topic=12.new;boardseen#new", "topic:12"],
    ["/index.php?msg=34", "post:34"], ["/topic,12.0.html", "topic:12"], ["/general/hello-all/msg34/", "post:34"],
  ];
  for (const [path, want] of cases) {
    const url = new URL(path, "https://old.example");
    assert.deepEqual(parseOldPath(url.pathname, url.search).filter((h) => h.source === "smf").map((h) => `${h.kind}:${h.id}`), [want], path);
  }
  for (const path of ["/index.php?board=2.0", "/index.php?action=profile;u=5", "/index.php?topic=x", "/viewtopic.php?topic=12.0"]) {
    const url = new URL(path, "https://old.example");
    assert.deepEqual(parseOldPath(url.pathname, url.search).filter((h) => h.source === "smf"), [], path);
  }
});

test("SMF: the Pretty URLs add-on's addresses are kept", async () => {
  const r = await read({ pretty_topic_urls: [{ id_topic: 1, pretty_url: "hello-all" }] });
  assert.deepEqual(r.post("1").sourceTopicAliases, ["7", "path:hello-all"]);
});

test("SMF: 50 MB goes through without piling up", async () => {
  const TOPICS = 500;
  const body = `[b]some[/b] text &amp; more<br />${"word ".repeat(180)}`;
  const total = Math.ceil(50_000_000 / 1100);
  const head = dump({ topics: Array.from({ length: TOPICS }, (_, i) => topic(i + 1, i + 1)), messages: null, attachments: [file(1, 0)] });
  const reopen = async function* () {
    yield head;
    const columns = Object.keys(message(1, 1));
    yield dumpTable("smf_messages", [], columns);
    for (let id = 1; id <= total; id += 100) {
      const rows = Array.from({ length: Math.min(100, total - id + 1) }, (_, i) => message(id + i, ((id + i - 1) % TOPICS) + 1, { body }));
      yield dumpTable("smf_messages", rows).replace(/^CREATE[^;]*;\n/, "");
    }
  };
  let posts = 0;
  let peak = 0;
  globalThis.gc?.();
  const before = process.memoryUsage().heapUsed;
  for await (const b of readSmf(reopen, {})) {
    posts += b.posts.length;
    if (posts % 10_000 < 500) {
      globalThis.gc?.();
      peak = Math.max(peak, process.memoryUsage().heapUsed - before);
    }
  }
  assert.equal(posts, total);
  assert.ok(peak < 200_000_000, `heap grew by ${Math.round(peak / 1e6)} MB`);
});

test("SMF: posts keep the order of their ids, as the old forum showed them", async () => {
  const r = await read();
  assert.deepEqual(["1", "2", "14"].map((id) => r.post(id).order), [1, 2, 14]);
  assert.deepEqual(r.holes, [{ topic: "1", sourceId: "5", createdAt: 5 }]);
});

test("SMF: banned and waiting members don't sign in with their old password", async () => {
  const people = [
    ["ann", 1], ["waiting", 0], ["asked to go", 4], ["banned", 11], ["ban ran out", 11], ["may not post", 11], ["may not log in", 11], ["by address", 1], ["by host", 1], ["admin", 1, 1], ["both", 13],
  ].map(([member_name, is_activated, id_group = 0], i) => ({
    id_member: 50 + i, member_name, real_name: member_name, date_registered: 1, passwd: FAKE_BCRYPT, password_salt: "x", is_activated, id_group, additional_groups: "", email_address: `p${i}@${member_name.replace(/ /g, "")}.example`,
  }));
  const messages = [message(1, 1), ...people.map((p) => message(p.id_member, 1, { id_member: p.id_member }))];
  const groups = [[1, null, 1, 0, 0], [2, EARLIER, 1, 0, 0], [3, null, 0, 1, 0], [4, LATER, 0, 0, 1]]
    .map(([id_ban_group, expire_time, cannot_access, cannot_post, cannot_login]) => ({ id_ban_group, expire_time, cannot_access, cannot_post, cannot_login }));
  const items = [["banned", 1], ["ban ran out", 2], ["may not post", 3], ["may not log in", 4], ["admin", 1]].map(([name, id_ban_group]) => ({
    id_ban_group, id_member: people.find((p) => p.member_name === name).id_member, email_address: "",
  }));
  items.push({ id_ban_group: 1, id_member: 0, email_address: "P7@byaddress.example" }, { id_ban_group: 1, id_member: 0, email_address: "%@byh%.example" }, { id_ban_group: 1, id_member: 0, email_address: "" });
  const r = await read({ messages, members: people, ban_groups: groups, ban_items: items }, { now: NOW * 1000 });
  assert.deepEqual(canSignIn(r), ["admin", "ann", "ban ran out", "may not post"]);
  assert.ok(people.every((p) => r.post(String(p.id_member)) && r.members.some((m) => m.displayName === p.member_name)));
  assert.deepEqual(canSignIn(await read({ messages, members: people })), ["admin", "ann", "by address", "by host"], "without the ban tables the mark on the member counts");
  const bare = people.map((p) => Object.fromEntries(Object.entries(p).filter(([column]) => column !== "is_activated")));
  assert.equal(canSignIn(await read({ messages, members: bare })).length, people.length, "no such column, nobody shut out");
  // 1.1 writes ID_MEMBER, but keeps the ban groups' other names small.
  const old = people.map(({ id_member, is_activated, id_group, additional_groups, email_address, ...p }) => ({
    ...p, ID_MEMBER: id_member, memberName: p.member_name, realName: p.member_name, is_activated, ID_GROUP: id_group, additionalGroups: additional_groups, emailAddress: email_address,
  }));
  const before = await read({
    messages, members: old, ban_groups: groups.map(({ id_ban_group, ...g }) => ({ ID_BAN_GROUP: id_ban_group, ...g })),
    ban_items: items.map((b) => ({ ID_BAN_GROUP: b.id_ban_group, ID_MEMBER: b.id_member, email_address: b.email_address })),
  }, { now: NOW * 1000 });
  assert.deepEqual(canSignIn(before), ["admin", "ann", "ban ran out", "may not post"]);
});
