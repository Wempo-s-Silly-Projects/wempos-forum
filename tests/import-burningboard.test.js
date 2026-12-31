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

// WoltLab reader (public/js/import-readers/burningboard.js) on made-up dumps:
// Burning Board 3 (board_to_group rights), 4 and later (ACL rights), and the
// HTML posts from WoltLab Suite 3 on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { parseOldPath } from "../public/js/shared/old-paths.js";
import { needKnownAddons } from "../public/js/import-readers/addons.js";
import { convertWoltlabText, readBurningboard, wcf1Scheme, woltlabPasswordHash } from "../public/js/import-readers/burningboard.js";
import { assertWhole, byId, collect, growthOf, leftOut, table } from "./helpers/old-dump.js";
import { canSignIn, EARLIER, LATER, NOW } from "./helpers/old-forum.js";

setFlagsFromString("--expose-gc");
globalThis.gc = runInNewContext("gc");

const SITE = { oldSiteUrl: "https://old.example/" };
const SHA = "0123456789abcdef0123456789abcdef01234567";
const SALT = "89abcdef0123456789abcdef0123456789abcdef";
const CLOSED = "guests could not read this board";
const HIDDEN = "hidden on old forum";
const TOPIC_HIDDEN = "topic hidden on old forum";

const RIGHTS = ["canViewBoard", "canEnterBoard", "canReadThread", "canDownloadAttachment"];
const BOARDS = [
  { boardID: 1, parentID: 0, title: "Main", boardType: 1 }, { boardID: 2, parentID: 1, title: "General", boardType: 0 }, { boardID: 3, parentID: 1, title: "Staff", boardType: 0 },
  { boardID: 4, parentID: 3, title: "Under staff", boardType: 0 }, { boardID: 5, parentID: 1, title: "Look, don't read", boardType: 0 }, { boardID: 6, parentID: 1, title: "Link", boardType: 2 },
  { boardID: 7, parentID: 1, title: "Unlisted", boardType: 0, isInvisible: 1 }, { boardID: 8, parentID: 1, title: "Closed archive", boardType: 0, isClosed: 1 },
  { boardID: 9, parentID: 1, title: "Mixed messages", boardType: 0 },
];
/** [board, right, group, value] */
const BOARD_RIGHTS = [[3, "canViewBoard", 1, 0], [4, "canReadThread", 2, 1], [5, "canReadThread", 2, 0], [2, "canViewBoard", 5, 0], [9, "canReadThread", 1, 1], [9, "canReadThread", 2, 0]];
const THREADS = [
  { threadID: 10, boardID: 2, topic: "Hello & <all>", firstPostID: 100, isSticky: 1 }, { threadID: 11, boardID: 2, topic: "Closed", firstPostID: 110, isClosed: 1 },
  { threadID: 12, boardID: 3, topic: "Hello", firstPostID: 100, movedThreadID: 10 }, { threadID: 13, boardID: 2, topic: "Off", firstPostID: 130, isDisabled: 1 },
  { threadID: 14, boardID: 2, topic: "Bin", firstPostID: 140, isDeleted: 1 }, { threadID: 15, boardID: 2, topic: "Start gone", firstPostID: 150 },
  { threadID: 16, boardID: 2, topic: "News", firstPostID: 160, isAnnouncement: 1 },
  ...[3, 4, 5, 7, 8, 9].map((b) => ({ threadID: 20 + b, boardID: b, topic: `In ${b}`, firstPostID: 200 + b })),
];
const post = (postID, threadID, message, more = {}) => ({ postID, threadID, userID: 1, username: "Ann", message, time: 1300000000 + postID, isDeleted: 0, isDisabled: 0, lastEditTime: 0, enableHtml: 0, ...more });
const POSTS = [
  post(101, 10, "[quote='Ann',index.php?page=Thread&postID=100#post100]hi[/quote]one", { userID: 2, username: "Bo", lastEditTime: 1300009999 }),
  post(100, 10, "[b]Welcome[/b] <i>typed</i>\r\n[attach]7[/attach][php]echo 1;[/php]"),
  post(102, 10, "[quote='Bo','https://old.example/thread/10-hello/?postID=101#post101']one[/quote]two", { userID: null, username: "Passer by" }),
  post(103, 10, "three", { userID: 77, username: "Gone member" }),
  post(104, 10, "off", { isDisabled: 1 }), post(105, 10, "bin", { isDeleted: 1 }), post(106, 10, ""),
  post(110, 11, "closed"), post(130, 13, "off"), post(140, 14, "bin"), post(150, 15, "start", { isDeleted: 1 }), post(151, 15, "survivor"), post(160, 16, "news"),
  ...[3, 4, 5, 7, 8, 9].map((b) => post(200 + b, 20 + b, `words in ${b}`)), post(999, 555, "orphan"),
];
const THREAD_COLS = "threadID boardID topic firstPostID isSticky isAnnouncement isClosed isDisabled isDeleted movedThreadID";
const POST_COLS = "postID threadID userID username message time isDeleted isDisabled lastEditTime enableHtml";
const BOARD_COLS = "boardID parentID title boardType isInvisible isClosed isPrivate";
const FILE_LIST = [["7", 100, "cat.jpg"], ["8", 100, "plan.pdf"], ["9", 0, "never sent.png"]];

const dump = (tables, change) => {
  const all = { ...tables };
  for (const [name, edit] of Object.entries(change)) all[name] = edit === null || !all[name] ? null : edit(...all[name]);
  return Object.keys(all).sort().filter((name) => all[name]).map((name) => table(name, ...all[name])).join("\n");
};

function wbb3({ n = 1, instance = 1, lead = "", change = {} } = {}) {
  const wbb = `${lead}wbb${n}_${instance}_`;
  const wcf = `${lead}wcf${n}_`;
  const byBoard = new Map();
  for (const [board, right, group, value] of BOARD_RIGHTS) byBoard.set(`${board}:${group}`, { ...Object.fromEntries(RIGHTS.map((r) => [r, -1])), ...byBoard.get(`${board}:${group}`), boardID: board, groupID: group, [right]: value });
  const T = {
    [`${wbb}board`]: [BOARD_COLS, BOARDS],
    [`${wbb}board_to_group`]: [`boardID groupID ${RIGHTS.join(" ")}`, [...byBoard.values()]],
    [`${wbb}thread`]: [THREAD_COLS, THREADS],
    [`${wbb}post`]: [POST_COLS, POSTS],
    [`${wcf}group_option`]: ["optionID optionName", RIGHTS.map((r, i) => ({ optionID: i + 1, optionName: `user.board.${r}` }))],
    [`${wcf}group_option_value`]: ["groupID optionID optionValue", RIGHTS.flatMap((_r, i) => [{ groupID: 1, optionID: i + 1, optionValue: "1" }, { groupID: 2, optionID: i + 1, optionValue: "0" }])],
    [`${wcf}attachment`]: ["attachmentID containerID containerType attachmentName attachmentSize fileType", [
      ...FILE_LIST.map(([attachmentID, containerID, attachmentName]) => ({ attachmentID, containerID, containerType: "post", attachmentName, attachmentSize: 12, fileType: "" })),
      { attachmentID: 20, containerID: 100, containerType: "pm", attachmentName: "private.png" },
    ]],
    [`${wcf}poll`]: ["pollID messageID messageType question", [{ pollID: 1, messageID: 100, messageType: "post", question: "Tea?" }, { pollID: 2, messageID: 203, messageType: "post", question: "Secret?" }, { pollID: 3, messageID: 105, messageType: "post", question: "Binned?" }]],
    [`${wcf}user`]: ["userID username password salt registrationDate", [{ userID: 1, username: "Ann", password: SHA, salt: SALT, registrationDate: 1200000000 }, { userID: 2, username: "Bo", password: SHA, salt: SALT }]],
    [`${wcf}option`]: ["optionID optionName optionValue", [{ optionID: 1, optionName: "encryption_method", optionValue: "sha1" }]],
    [`${wcf}package`]: ["packageID package packageName packageVersion", [{ packageID: 1, package: "com.woltlab.wcf", packageName: "WCF", packageVersion: "1.1.9 pl 1" }]],
    [`${wcf}language`]: ["languageID languageEncoding isDefault", [{ languageID: 1, languageEncoding: "UTF-8", isDefault: 1 }]],
    [`${wcf}pm`]: ["pmID subject message", [{ pmID: 1, subject: "psst", message: "private words" }]],
    [`${wcf}bbcode`]: ["bbcodeID bbcodeTag htmlOpen htmlClose className disabled", []],
  };
  return dump(T, change);
}

function wbb4({ version = "2.1.9", posts = POSTS, change = {} } = {}) {
  const aclRows = BOARD_RIGHTS.map(([objectID, right, groupID, optionValue]) => ({ optionID: RIGHTS.indexOf(right) + 1, objectID, groupID, optionValue }));
  const T = {
    wbb1_board: [BOARD_COLS, BOARDS.map((b) => ({ ...b, title: b.boardID === 2 ? "wbb.board.board2" : b.title, parentID: b.parentID || null }))],
    wbb1_thread: [THREAD_COLS, THREADS.map((t) => ({ ...t, movedThreadID: t.movedThreadID ?? null }))],
    wbb1_post: [POST_COLS, posts],
    wcf1_acl_option: ["optionID objectTypeID optionName", [...RIGHTS.map((optionName, i) => ({ optionID: i + 1, objectTypeID: 50, optionName })), { optionID: 30, objectTypeID: 51, optionName: "canReadThread" }]],
    wcf1_acl_option_to_group: ["optionID objectID groupID optionValue", [...aclRows, { optionID: 30, objectID: 3, groupID: 1, optionValue: 1 }, { optionID: 30, objectID: 2, groupID: 1, optionValue: 0 }]],
    wcf1_object_type: ["objectTypeID definitionID objectType", [{ objectTypeID: 50, objectType: "com.woltlab.wbb.board" }, { objectTypeID: 51, objectType: "com.woltlab.blog.category" }, { objectTypeID: 60, objectType: "com.woltlab.wbb.post" }, { objectTypeID: 61, objectType: "com.woltlab.wcf.conversation.message" }]],
    wcf1_user_group_option: ["optionID optionName", RIGHTS.map((r, i) => ({ optionID: i + 1, optionName: `user.board.${r}` }))],
    wcf1_user_group_option_value: ["groupID optionID optionValue", RIGHTS.map((_r, i) => ({ groupID: 1, optionID: i + 1, optionValue: "1" }))],
    wcf1_attachment: ["attachmentID objectTypeID objectID filename filesize fileType fileID", [
      ...FILE_LIST.map(([attachmentID, objectID, filename]) => ({ attachmentID, objectTypeID: 60, objectID: objectID || null, filename, filesize: 12, fileType: "" })),
      { attachmentID: 20, objectTypeID: 61, objectID: 100, filename: "private.png" }, { attachmentID: 21, objectTypeID: 60, objectID: 100, fileID: 5 },
    ]],
    wcf1_file: ["fileID filename fileSize mimeType", [{ fileID: 5, filename: "new.webp", fileSize: 44, mimeType: "image/webp" }]],
    wcf1_poll: ["pollID objectTypeID objectID question", [{ pollID: 1, objectTypeID: 60, objectID: 100, question: "Tea?" }]],
    wcf1_user: ["userID username password registrationDate", [{ userID: 1, username: "Ann", password: "$2a$08$fake-test-hash-one" }, { userID: 2, username: "Bo", password: "Bcrypt:$2y$10$fake-test-hash-two" }]],
    wcf1_package: ["packageID package packageName packageVersion", [{ packageID: 1, package: "com.woltlab.wcf", packageName: "WCF", packageVersion: version }]],
    wcf1_language: ["languageID isDefault", [{ languageID: 1, isDefault: 0 }, { languageID: 2, isDefault: 1 }]],
    wcf1_language_item: ["languageItemID languageID languageItem languageItemValue languageCustomItemValue languageUseCustomValue", [
      { languageID: 1, languageItem: "wbb.board.board2", languageItemValue: "Allgemein" }, { languageID: 2, languageItem: "wbb.board.board2", languageItemValue: "General" }, { languageID: 2, languageItem: "wcf.x", languageItemValue: "y" },
    ]],
    wcf1_conversation_message: ["messageID message", [{ messageID: 1, message: "private words" }, { messageID: 2, message: "private words" }]],
    wcf1_bbcode: ["bbcodeID bbcodeTag htmlOpen htmlClose className originIsSystem", []],
  };
  return dump(T, change);
}

const LEFT = {
  104: HIDDEN, 105: HIDDEN, 106: "empty_message", 130: TOPIC_HIDDEN, 140: TOPIC_HIDDEN, 150: HIDDEN, 203: CLOSED, 204: CLOSED, 205: CLOSED, 207: CLOSED, 209: CLOSED, 999: "topic missing from backup",
};

test("Burning Board 3 and 4: every post is there once, and only what a visitor could read comes", async () => {
  const cases = [[wbb3(), "wbb1_1_post"], [wbb3({ n: 2, instance: 3, lead: "db_" }), "db_wbb2_3_post"], [wbb4(), "wbb1_post"]];
  for (const [text, postTable] of cases) {
    const r = await collect(readBurningboard, text, { ...SITE, batchSize: 3 });
    await assertWhole(r, text, postTable);
    assert.deepEqual(leftOut(r), LEFT, postTable);
    assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ["100", "101", "102", "103", "110", "151", "160", "208"]);
    assert.deepEqual(r.places.map((p) => [p.name, p.category]), [["General", "Main"], ["Closed archive", "Main"]]);
    assert.deepEqual(r.missing.filter((m) => m.kind === "place").map((m) => m.place), ["Staff", "Under staff", "Look, don't read", "Unlisted", "Mixed messages"]);
    assert.ok(!JSON.stringify(r).includes("private words"));
    assert.ok(!JSON.stringify(r).includes("private.png"));
  }
});

test("Burning Board: no rights in the backup, no import", async () => {
  await assert.rejects(collect(readBurningboard, wbb3({ change: { wbb1_1_board_to_group: null } })), /permission tables \(wbb1_1_board_to_group\)/);
  await assert.rejects(collect(readBurningboard, wbb3({ change: { wcf1_group_option_value: null } })), /permission tables/);
  for (const name of ["wcf1_acl_option", "wcf1_acl_option_to_group", "wcf1_object_type", "wcf1_user_group_option_value"]) await assert.rejects(collect(readBurningboard, wbb4({ change: { [name]: null } })), new RegExp(name));
  await assert.rejects(collect(readBurningboard, "CREATE TABLE `wbb1_post` (`postID` int);"), /WoltLab Burning Board tables/);
  await assert.rejects(collect(readBurningboard, wbb4(), { prefix: "wbb2_" }), /WoltLab Burning Board tables/);
});

test("Burning Board: 'never' and missing rights keep the whole forum shut", async () => {
  const never = (cols, list) => [cols, [...list, { groupID: 2, optionID: 3, optionValue: "-1" }]];
  assert.equal((await collect(readBurningboard, wbb4({ change: { wcf1_user_group_option_value: never } }))).posts.length, 0);
  const unset = (cols, list) => [cols, list.filter((row) => row.optionID !== 1)];
  assert.equal((await collect(readBurningboard, wbb4({ change: { wcf1_user_group_option_value: unset } }))).posts.length, 0);
  const priv = (cols, list) => [cols, list.map((b) => (b.boardID === 2 ? { ...b, isPrivate: 1 } : b))];
  assert.ok(!(await collect(readBurningboard, wbb4({ change: { wbb1_board: priv } }))).posts.some((p) => p.placeId === "2"));
});

test("Burning Board: a board's setting that can't be read in full shuts that board", async () => {
  const onBoard2 = async (text) => (await collect(readBurningboard, text)).posts.some((p) => p.placeId === "2");
  const acl = (row) => ({ wcf1_acl_option_to_group: (cols, list) => [cols, [...list, { optionID: 1, objectID: 2, groupID: 7, optionValue: 1, ...row }]] });
  assert.ok(await onBoard2(wbb4({ change: acl({}) })), "somebody else's right");
  assert.ok(!(await onBoard2(wbb4({ change: acl({ optionID: 99 }) }))), "an option nobody knows");
  assert.ok(!(await onBoard2(wbb4({ change: acl({ groupID: null }) }))), "nobody knows whose");
  const typeless = { wcf1_acl_option: (cols, list) => [cols, [...list, { optionID: 98, objectTypeID: 77, optionName: "canViewBoard" }]] };
  assert.ok(!(await onBoard2(wbb4({ change: { ...typeless, ...acl({ optionID: 98 }) } }))), "a type nobody knows");
  const three = (row) => wbb3({ change: { wbb1_1_board_to_group: (cols, list) => [cols, [...list, { boardID: 2, groupID: 7, canViewBoard: -1, canEnterBoard: -1, canReadThread: -1, canDownloadAttachment: -1, ...row }]] } });
  assert.ok(await onBoard2(three({})));
  for (const row of [{ groupID: null }, { canViewBoard: null }, { canEnterBoard: null }, { groupID: 2, canReadThread: null }]) assert.ok(!(await onBoard2(three(row))), JSON.stringify(row));
});

test("Burning Board: rights nobody can name stop the import", async () => {
  const empty = (cols) => [cols, []];
  const without = (name) => (cols, list) => [cols, list.filter((row) => !row.optionName.endsWith(name))];
  const refused = (text) => assert.rejects(collect(readBurningboard, text), /^Error: This backup doesn't say what the WoltLab Burning Board rights/);
  for (const name of ["wcf1_acl_option", "wcf1_object_type", "wcf1_user_group_option"]) await refused(wbb4({ change: { [name]: empty } }));
  for (const right of ["canViewBoard", "canEnterBoard", "canReadThread"]) {
    await refused(wbb4({ change: { wcf1_acl_option: without(right) } }));
    await refused(wbb4({ change: { wcf1_user_group_option: without(right) } }));
    await refused(wbb3({ change: { wcf1_group_option: without(right) } }));
  }
  const plain = await collect(readBurningboard, wbb4({ change: { wcf1_acl_option: empty, wcf1_acl_option_to_group: empty } }));
  assert.ok(plain.posts.length > 0, "no board has settings of its own");
});

test("Burning Board: titles, text, quotes, moved threads, polls, files, edits", async () => {
  for (const [text, isV3] of [[wbb3(), true], [wbb4(), false]]) {
    const r = await collect(readBurningboard, text, SITE);
    const first = byId(r, "100");
    assert.equal(first.body, "**Hello & <all>**\n\n**Welcome** <i>typed</i>\n\n```php\necho 1;\n```");
    assert.equal(first.pinned, true);
    assert.deepEqual(first.sourceTopicAliases, ["12"]);
    assert.equal(first.images[0].url, isV3 ? "https://old.example/index.php?page=Attachment&attachmentID=7" : "https://old.example/index.php?attachment/7/");
    assert.deepEqual(first.images.map((i) => i.filename), isV3 ? ["cat.jpg"] : ["cat.jpg", "new.webp"]);
    assert.equal(first.oldPaths[0], isV3 ? "/index.php?page=Thread&threadID=10" : "/index.php?thread/10/");
    assert.equal(byId(r, "160").pinned, true);
    assert.equal(byId(r, "110").locked, true);
    assert.equal(byId(r, "208").locked, true);
    assert.equal(byId(r, "101").replyToId, undefined);
    assert.equal(byId(r, "101").editedAt, 1300009999);
    assert.equal(byId(r, "101").body, "> **Ann** wrote:\n> hi\n\none");
    assert.equal(byId(r, "102").replyToId, "101");
    assert.equal(byId(r, "102").authorId, "guest:Passer by");
    assert.equal(byId(r, "103").authorId, "77");
    assert.ok(r.members.some((m) => m.sourceId === "77" && m.displayName === "Gone member"));
    assert.equal(byId(r, "151").topicId, null);
    assert.ok(r.missing.some((m) => m.reason === "poll" && m.sourceId === "100" && m.detail === "Tea?"));
    assert.ok(!JSON.stringify(r).includes("Secret?") && !JSON.stringify(r).includes("Binned?"));
    assert.equal(r.missing.find((m) => m.sourceId === "pm:*").detail, `private messages: ${isV3 ? 1 : 2}`);
  }
});

test("Burning Board: every password scheme gets its name", async () => {
  const r = await collect(readBurningboard, wbb3());
  assert.deepEqual(r.members.find((m) => m.sourceId === "1"), { sourceId: "1", displayName: "Ann", sourceUsername: "Ann", joinedAt: 1200000000, passwordHash: { scheme: "wcf1", hash: SHA, salt: SALT } });
  const r4 = await collect(readBurningboard, wbb4());
  assert.deepEqual(r4.members.find((m) => m.sourceId === "1").passwordHash, { scheme: "wcf2", hash: "$2a$08$fake-test-hash-one" });
  assert.deepEqual(r4.members.find((m) => m.sourceId === "2").passwordHash, { scheme: "bcrypt", hash: "$2y$10$fake-test-hash-two" });
  assert.equal(wcf1Scheme(new Map([["encryption_method", "md5"], ["encryption_enable_salting", "0"], ["encryption_salt_position", "after"], ["encryption_encrypt_before_salting", "0"]])), "wcf1em0a0");
  assert.equal(wcf1Scheme(new Map([["encryption_method", "rot13"]])), undefined);
  const of = (password) => woltlabPasswordHash({ password });
  assert.deepEqual(of("vb3:abc:s:alt"), { scheme: "vbulletin-md5", hash: "abc", salt: "s:alt" });
  assert.deepEqual(of("DoubleBcrypt:$2a$08$fake"), { scheme: "wcf2", hash: "$2a$08$fake" });
  assert.deepEqual(of("wcf1em1a0:abc:xyz"), { scheme: "wcf1em1a0", hash: "abc", salt: "xyz" });
  assert.deepEqual(of("Wbb2:abc"), { scheme: "wcf-wbb2", hash: "abc" });
  assert.deepEqual(of("phpass:$P$Bfake"), { scheme: "wcf-phpass", hash: "$P$Bfake" });
  for (const none of ["", "invalid:", "Invalid:x", "homemade:x", "plain"]) assert.equal(of(none), undefined, none);
});

test("Burning Board: other makers' packages stop the import until the owner answers", async () => {
  const add = (cols, list) => [cols, [...list, { packageID: 2, package: "com.woltlab.wcf.conversation", packageName: "Conversations" }, { packageID: 3, package: "org.example.hide", packageName: "Hide it" }]];
  const ask = (harmless) => collect(readBurningboard, wbb4({ change: { wcf1_package: add } }), { onAddons: (on) => needKnownAddons("burningboard", on, harmless) });
  await assert.rejects(ask([]), (error) => error.addons.map((a) => a.id).join() === "org.example.hide");
  assert.ok((await ask(["org.example.hide"])).posts.length > 0);
  await assert.rejects(collect(readBurningboard, wbb4({ change: { wcf1_package: null } }), { onAddons: (on) => needKnownAddons("burningboard", on, []) }), (error) => error.addons[0].id === "*");
});

test("Burning Board: what a plugin's column or table marks as hidden, and codes that hide", async () => {
  const change = {
    wbb1_post: (cols, list) => [`${cols} isHidden`, list.map((p) => ({ ...p, isHidden: p.postID === 103 ? 1 : 0, ...(p.postID === 101 ? { message: "seen [note]unseen[/note][prog]unseen too[/prog][box]boxed[/box] [hide]members[/hide]" } : {}) }))],
    wcf1_bbcode: (cols) => [cols, [
      { bbcodeID: 1, bbcodeTag: "note", htmlOpen: 'div style="display:none"', htmlClose: "div" }, { bbcodeID: 2, bbcodeTag: "box", htmlOpen: 'div class="box"', htmlClose: "div" },
      { bbcodeID: 3, bbcodeTag: "prog", className: "org\\example\\Prog" }, { bbcodeID: 4, bbcodeTag: "quote", className: "wcf\\system\\bbcode\\QuoteBBCode", originIsSystem: 1 },
    ]],
  };
  const text = wbb4({ change }) + table("wbb1_thread_vault", "threadID isPrivate", [{ threadID: 11, isPrivate: 1 }]) + table("wcf1_post_shelf", "postID isPrivate", [{ postID: 102, isPrivate: 1 }]);
  const r = await collect(readBurningboard, text);
  assert.equal(byId(r, "101").body, "seen boxed");
  assert.equal(leftOut(r)[103], HIDDEN);
  assert.equal(leftOut(r)[102], HIDDEN);
  assert.equal(leftOut(r)[110], TOPIC_HIDDEN);
});

test("Burning Board: pictures visitors couldn't open are listed, not fetched", async () => {
  const r = await collect(readBurningboard, wbb4({ change: { wcf1_user_group_option_value: (cols, list) => [cols, list.filter((row) => row.optionID !== 4)] } }), SITE);
  assert.deepEqual(byId(r, "100").images, []);
  assert.ok(r.missing.some((m) => m.detail === "cat.jpg (guests could not open attachments)"));
});

test("Burning Board: UTF-8 that MySQL took for latin1 is put right", async () => {
  const broken = new TextDecoder("windows-1252").decode(new TextEncoder().encode("Gr\u00fc\u00dfe \u0444"));
  const r = await collect(readBurningboard, wbb3({ change: { wbb1_1_post: (cols, list) => [cols, list.map((p) => (p.postID === 103 ? { ...p, message: broken } : p.postID === 110 ? { ...p, message: "schon gut: \u00fc" } : p))] } }));
  assert.equal(byId(r, "103").body, "Gr\u00fc\u00dfe \u0444");
  assert.equal(byId(r, "110").body, "**Closed**\n\nschon gut: \u00fc");
});

const meta = (name, attributes, inner) => `<woltlab-metacode data-name="${name}" data-attributes="${Buffer.from(JSON.stringify(attributes)).toString("base64")}">${inner}</woltlab-metacode>`;

test("WoltLab Suite: its HTML posts become forum markup", async () => {
  const html = (s) => convertWoltlabText(s, { html: true, isSuite: true });
  const cases = [
    ["<p>One <strong>bold</strong> &amp; <em>slanted</em><br>line</p><p>Two &lt;b&gt;</p>", "One **bold** & *slanted*\nline\n\nTwo <b>"],
    ['<woltlab-quote data-author="Bo" data-link="https://old.example/thread/10-hello/?postID=101#post101"><p>one</p></woltlab-quote><p>two</p>', "> **Bo** wrote:\n> one\n\ntwo"],
    ["<ul><li>a</li>\n<li>b</li></ul>", "- a\n- b"],
    ["<ol><li>a</li><li>b</li></ol>", "1. a\n2. b"],
    ['<pre data-file="" data-highlighter="php" data-line="1">if (a &lt; b) {\n  x();\n}</pre>', "```php\nif (a < b) {\n  x();\n}\n```"],
    ['<woltlab-spoiler data-label="end"><p>they win</p></woltlab-spoiler>', "||they win||"],
    ['<p><img src="https://old.example/smile.png" class="smiley" alt=":)"> hi <kbd>ctrl</kbd></p>', ":) hi `ctrl`"],
    ["<h2>Title</h2><p>text</p>", "## Title\ntext"],
    ["<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>", "a | b"],
    ['<p><a href="https://example.org/a">site</a></p>', "[site](https://example.org/a)"],
    [`<p>${meta("user", [5], "Ann")} and ${meta("attach", [7, "none", true], "7")}</p>`, "Ann and"],
    [`<p>${meta("media", [], "https://www.youtube.com/watch?v=abc")}</p>`, "https://www.youtube.com/watch?v=abc"],
  ];
  for (const [from, want] of cases) assert.equal(html(from).text, want, from);
  const quoted = html(cases[1][0]);
  assert.equal(quoted.quoted, "101");
  const secret = html(`<p>seen</p>${meta("hide", [], `unseen ${meta("attach", [7], "")}`)}<p style="display:none">gone <img data-attachment-id="8"></p>`);
  assert.equal(secret.text, "seen");
  assert.deepEqual([...secret.hiddenFiles].sort(), ["7", "8"]);
  assert.equal(secret.hiddenParts, 2);
  assert.ok(!html(`${"<div>".repeat(150)}${meta("hide", [], "unseen")}`).text.includes("unseen"));
});

test("WoltLab Suite 6: a forum with old BBCode posts and new HTML ones", async () => {
  const posts = POSTS.map((p) => (p.postID === 101 ? { ...p, enableHtml: 1, message: "<p>new <strong>kind</strong></p>" } : p));
  const r = await collect(readBurningboard, wbb4({ version: "6.1.3", posts }));
  assert.equal(byId(r, "101").body, "new **kind**");
  assert.ok(byId(r, "100").body.includes("**Welcome** <i>typed</i>"));
  // The same row in version 4 is BBCode whose writer was allowed HTML.
  const old = await collect(readBurningboard, wbb4({ posts: POSTS.map((p) => (p.postID === 101 ? { ...p, enableHtml: 1, message: "<b>a</b> [i]b[/i]<!-- no --> [code]<b>[/code]" } : p)) }));
  assert.equal(byId(old, "101").body, "**a** *b*\n\n```\n<b>\n```");
});

test("Burning Board: text made to be slow isn't", () => {
  const start = performance.now();
  for (const evil of ["[attach=", "[quote='a',", "<woltlab-quote ", "<p>", "<!--", "</p", "[code]", "<b><i>", "\n ", "'"]) {
    convertWoltlabText(evil.repeat(40_000), { html: true, isSuite: true });
    convertWoltlabText(evil.repeat(40_000), { html: true });
  }
  assert.ok(performance.now() - start < 12_000, `${Math.round(performance.now() - start)} ms`);
});

const MB = 1024 * 1024;
const BIG_POSTS = 50_000;

test("Burning Board: 50 MB of posts stream through with flat memory", async (t) => {
  const words = "a line of an old post that nobody has read for years, with [b]some[/b] markup. ".repeat(13);
  const reopen = async function* () {
    yield wbb4({ posts: [POSTS[1]] });
    for (let at = 0; at < BIG_POSTS; at += 100) {
      yield `INSERT INTO \`wbb1_post\` (postID,threadID,userID,username,message,time,isDeleted,isDisabled) VALUES ${Array.from({ length: 100 }, (_, i) => `(${1000 + at + i},10,1,'Ann','${at + i} ${words}',${1300000000 + at},0,0)`).join(",")};\n`;
    }
  };
  let size = 0;
  for await (const part of reopen()) size += part.length;
  assert.ok(size > 50 * MB);
  const start = performance.now();
  const { posts, grown } = await growthOf(readBurningboard, reopen, {});
  t.diagnostic(`${posts} posts, ${Math.round(size / MB)} MB in ${Math.round(performance.now() - start)} ms, ${(grown / MB).toFixed(1)} MB more held at the end`);
  assert.equal(posts, BIG_POSTS + 1);
  assert.ok(grown < 12 * MB, `${Math.round(grown / MB)} MB more`);
});

const hits = (path) => {
  const url = new URL(path, "https://old.example");
  return parseOldPath(url.pathname, url.search).filter((h) => h.source === "burningboard").map((h) => `${h.kind}:${h.id}`);
};

test("Burning Board: old addresses of every version lead to the topic or the post", () => {
  const topics = [
    "/index.php?page=Thread&threadID=12", "/forum/index.php?page=Thread&threadID=12&pageNo=3", "/index.php?page=Thread&amp;threadID=12", "/index.php?thread/12-some-title/", "/forum/index.php?thread/12-some-title/&pageNo=2",
    "/index.php?thread/12/", "/thread/12-some-title/", "/forum/thread/12-some-title/?pageNo=2", "/index.php/Thread/12-Some-Title/", "/forum/index.php/Thread/12-Some-Title/?pageNo=2",
    "/board1-main/board3-news/12-some-title/", "/board3-news/12-some-title/index2.html", "/board3/12-some-title/last-post.html", "/12-some-title.html",
  ];
  for (const path of topics) assert.deepEqual(hits(path), ["topic:12"], path);
  const posts = [
    "/index.php?page=Thread&postID=99", "/index.php?thread/12-some-title/&postID=99", "/index.php?thread/12-some-title/?postID=99", "/index.php?thread/&postID=99", "/thread/12-some-title/?postID=99", "/thread/?postID=99",
    "/forum/index.php/Thread/12-Some-Title/?postID=99", "/index.php/Thread/?postID=99", "/board1-main/board3-news/p99-some-title/", "/p99-some-title.html",
  ];
  for (const path of posts) assert.deepEqual(hits(path), ["post:99"], path);
  for (const path of ["/user/12-ann/", "/index.php?user/12-ann/", "/index.php/User/12-Ann/", "/board/12-news/", "/index.php?board/12-news/", "/index.php?page=Board&boardID=12", "/index.php?attachment/12/", "/index.php", "/forum/user/12-ann/", "/news/12-a-cms-page/"]) assert.deepEqual(hits(path), [], path);
});

test("Burning Board: the empty post keeps its place, and pages their length", async () => {
  const option = (cols, list) => [cols, [...list, { optionID: 9, optionName: "thread_posts_per_page", optionValue: "30" }]];
  const r = await collect(readBurningboard, wbb3({ change: { wcf1_option: option } }));
  assert.deepEqual(r.batches.flatMap((b) => b.holes ?? []), [{ topic: "10", sourceId: "106", createdAt: 1300000106 }]);
  assert.equal(r.batches.find((b) => b.perPage)?.perPage, 30);
});

test("Burning Board: banned and waiting members don't sign in with their old password", async () => {
  const people = [["ann"], ["banned", 1, null], ["banned for now", 1, LATER], ["ban ran out", 1, EARLIER], ["waiting", 0, null, 12345]]
    .map(([username, banned = 0, banExpires = null, activationCode = 0], i) => ({ userID: 50 + i, username, password: "$2a$08$fake-test-hash-one", registrationDate: 1, banned, banExpires, activationCode }));
  const posts = [...POSTS, ...people.map(({ userID, username }) => post(userID, 10, "hi", { userID, username, time: 1300000200 }))];
  const user = () => ["userID username password registrationDate banned banExpires activationCode", people];
  const r = await collect(readBurningboard, wbb4({ posts, change: { wcf1_user: user } }), { ...SITE, now: NOW * 1000 });
  assert.deepEqual(canSignIn(r), ["ann", "ban ran out"]);
  assert.ok(people.every(({ userID, username }) => byId(r, String(userID)) && r.members.some((m) => m.displayName === username)));
  // Version 3 knew no end to a ban.
  const old = () => ["userID username password salt registrationDate banned activationCode", people.map(({ userID, username, banned, activationCode }) => ({ userID, username, password: SHA, salt: SALT, banned, activationCode }))];
  const v3 = await collect(readBurningboard, wbb3({ change: { wcf1_user: old, wbb1_1_post: (cols) => [cols, posts] } }), { ...SITE, now: NOW * 1000 });
  assert.deepEqual(canSignIn(v3), ["ann"]);
  const bare = () => ["userID username password registrationDate", people.map(({ userID, username, password }) => ({ userID, username, password }))];
  assert.equal(canSignIn(await collect(readBurningboard, wbb4({ posts, change: { wcf1_user: bare } }), SITE)).length, people.length, "no such columns, nobody shut out");
});
