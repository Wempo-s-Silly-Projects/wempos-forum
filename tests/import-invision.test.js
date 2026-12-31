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

// Invision reader (public/js/import-readers/invision.js) on made-up dumps of
// Invision Power Board 2.x and 3.x and Invision Community 4/5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseOldPath } from "../public/js/shared/old-paths.js";
import { needKnownAddons, UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { readInvision } from "../public/js/import-readers/invision.js";
import { convertInvisionText } from "../public/js/import-readers/invision-markup.js";
import { canSignIn, dumpTable, EARLIER, LATER, NOW, readAll, source } from "./helpers/old-forum.js";

const md5 = (s) => createHash("md5").update(s).digest("hex");
const FAKE_BCRYPT = "$2y$10$fake-test-hash-invision";
const read = (tables, options) => readAll(readInvision, source(Object.entries(tables).filter(([, rows]) => rows).map(([name, rows]) => dumpTable(name, rows)).join("\n")), options);
const oldPost = (pid, topic_id, more = {}) => ({
  pid, append_edit: 0, edit_time: 0, author_id: 5, author_name: "Sam", post_date: 1200000000 + pid, post: `<p>text ${pid}</p>`, queued: 0, topic_id, new_topic: 0, pdelete_time: 0, ...more,
});
const oldTopic = (tid, topic_firstpost, more = {}) => ({
  tid, title: `Topic ${tid}`, state: "open", poll_state: "0", moved_to: null, forum_id: 2, approved: 1, pinned: 0, topic_firstpost, title_seo: `topic-${tid}`, tdelete_time: 0, topic_archive_status: 0, ...more,
});
const forum = (id, more = {}) => ({ id, name: `Forum ${id}`, parent_id: 1, sub_can_post: 1, redirect_on: 0, password: null, password_override: "", can_view_others: 1, min_posts_view: 0, ...more });
const rights = (perm_type_id, more = {}) => ({ app: "forums", perm_type: "forum", perm_type_id, perm_view: "*", perm_2: "*", perm_3: ",3,", perm_4: ",3,", perm_5: ",3,", perm_6: "*", ...more });
const oldFile = (attach_id, attach_rel_id, more = {}) => ({ attach_id, attach_file: `pic${attach_id}.png`, attach_is_image: 1, attach_rel_module: "post", attach_rel_id, attach_filesize: 100, attach_thumb_location: "t.png", ...more });

const IPB3 = {
  ibf_groups: [{ g_id: 2, g_view_board: 1, g_perm_id: "2", g_other_topics: 1 }, { g_id: 3, g_view_board: 1, g_perm_id: "3", g_other_topics: 1 }],
  ibf_permission_index: [
    rights(1), rights(2), rights(3, { perm_2: ",3,4," }), rights(4, { perm_view: ",2,", perm_2: ",2,", perm_6: ",3," }), rights(5), rights(6), rights(8, { perm_view: ",3," }), rights(9), rights(10), rights(11),
    { ...rights(3), app: "gallery", perm_type: "cat" },
  ],
  ibf_forums: [
    forum(1, { parent_id: -1, sub_can_post: 0, name: "Main" }), forum(2, { name: "Talk &amp; tea" }), forum(3), forum(4), forum(5, { password: "sesame" }), forum(6, { redirect_on: 1 }), forum(7),
    forum(8, { parent_id: -1 }), forum(9, { parent_id: 8 }), forum(10, { can_view_others: 0 }), forum(11, { min_posts_view: 5 }),
  ],
  ibf_topics: [
    oldTopic(1, 1, { pinned: 1, state: "closed", title: "It&#39;s &amp; on" }), oldTopic(2, 10, { state: "link", moved_to: "1&2" }), oldTopic(3, 11, { approved: 0 }), oldTopic(4, 12, { approved: -1 }), oldTopic(5, 13),
    ...[3, 4, 5, 7, 9, 10, 11].map((f, i) => oldTopic(20 + i, 20 + i, { forum_id: f })), oldTopic(30, 40, { topic_archive_status: 2 }),
  ],
  ibf_posts: [
    oldPost(3, 1, { post: "<p>[quote name='O'Neil' date='10 March 2010 - 05:22 PM' timestamp='1268241734' post='2']<br />hi</p><p>there[/quote]</p>\n<p>yes [attachment=1:pic1.png]</p>", edit_time: 1200009999 }),
    oldPost(1, 1, { new_topic: 1, post: "<p>first <strong class='bbc'>post</strong></p>" }), oldPost(2, 1, { author_id: 0, author_name: "Gwen" }),
    oldPost(4, 1, { queued: 1 }), oldPost(5, 1, { queued: 2 }), oldPost(6, 1, { pdelete_time: 1200001000 }), oldPost(7, 1, { post: "<p></p>" }),
    oldPost(10, 2), oldPost(11, 3), oldPost(12, 4), oldPost(13, 5, { queued: 1 }), oldPost(14, 5, { author_id: 99, author_name: "gone member" }),
    ...[20, 21, 22, 23, 24, 25, 26].map((id) => oldPost(id, id)), oldPost(41, 30), oldPost(50, 98),
  ],
  // The backup was made while topic 30 moved: 41 is in both.
  ibf_forums_archive_posts: [40, 41].map((archive_id) => ({ archive_id, archive_topic_id: 30, archive_author_id: 5, archive_author_name: "Sam", archive_content: `<p>old ${archive_id}</p>`, archive_content_date: 1100000000 + archive_id, archive_queued: 0, archive_edit_time: 0 })),
  ibf_members: [
    { member_id: 5, name: "sam_login", members_display_name: "Sam &amp; co", joined: 1100000000, members_pass_hash: md5(md5("a'b1x") + md5("pw")), members_pass_salt: "a'b1x" },
    { member_id: 6, name: "other", members_display_name: "Other", joined: 1, members_pass_hash: "", members_pass_salt: "" },
  ],
  ibf_attachments: [oldFile(1, 3), oldFile(2, 21), oldFile(3, 7, { attach_rel_module: "msg" }), oldFile(4, 0)],
  ibf_polls: [{ pid: 1, tid: 1, poll_question: "Tea?" }, { pid: 2, tid: 20, poll_question: "secret question" }],
  ibf_message_topics: [{ mt_id: 1, topic_id: 1 }],
  ibf_message_posts: [{ msg_id: 1, msg_post: "psst" }, { msg_id: 2, msg_post: "psst" }],
  ibf_core_applications: [{ app_id: 1, app_directory: "core", app_title: "System", app_enabled: 1 }, { app_id: 2, app_directory: "forums", app_title: "Forums", app_enabled: 1 }],
  ibf_core_hooks: [{ hook_id: 1, hook_enabled: 0, hook_name: "Off", hook_key: "off" }],
  ibf_core_sys_conf_settings: [{ conf_key: "gb_char_set", conf_value: "", conf_default: "UTF-8" }],
};

test("IPB 3: every post comes or is listed, with the reason", async () => {
  const r = await read(IPB3);
  assert.deepEqual(r.ids.map(Number), [1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 20, 21, 22, 23, 24, 25, 26, 40, 41, 50]);
  assert.deepEqual(r.posts.map((p) => Number(p.sourceId)).sort((a, b) => a - b), [1, 2, 3, 14, 21, 40, 41]);
  for (const id of ["4", "5", "6", "13"]) assert.deepEqual(r.why(id), ["unsupported", "hidden on old forum"], id);
  for (const id of ["11", "12"]) assert.deepEqual(r.why(id), ["unsupported", "topic hidden on old forum"], id);
  // No right to read, a password, no rights in the backup, under a hidden
  // forum, only their own topics, only after some posts.
  for (const id of ["20", "22", "23", "24", "25", "26"]) assert.equal(r.why(id)[0], "private_place", id);
  assert.deepEqual(r.why("7"), ["empty_message", undefined]);
  assert.equal(r.why("10")[0], "system_message");
  assert.deepEqual(r.why("50"), ["unsupported", "topic missing from backup"]);
  assert.equal(r.missing.find((m) => m.sourceId === "pm:*").detail, "private messages: 2");
  assert.deepEqual(r.places.map((p) => [p.name, p.category]), [["Talk & tea", "Main"], ["Forum 4", "Main"]]);
});

test("IPB 3: topics, quotes, names, files and polls", async () => {
  const r = await read(IPB3);
  const first = r.post("1");
  assert.equal(first.body, "**It's & on**\n\nfirst **post**");
  assert.deepEqual([first.pinned, first.locked, first.sourceTopicId, first.sourceTopicAliases], [true, true, "1", ["2"]]);
  const reply = r.post("3");
  assert.equal(reply.body, "> **O'Neil** wrote:\n> hi\n>\n> there\n\nyes");
  assert.equal(reply.replyToId, "2");
  assert.equal(reply.editedAt, 1200009999);
  assert.deepEqual(reply.images.map((i) => i.url), ["https://old.example/forum/index.php?app=core&module=attach&section=attach&attach_rel_module=post&attach_id=1"]);
  assert.equal(r.post("2").authorId, "guest:Gwen");
  assert.equal(r.post("14").body, "**Topic 5**\n\ntext 14");
  assert.equal(r.members.find((m) => m.sourceId === "99").displayName, "gone member");
  // Visitors could read forum 4, but not load its files.
  assert.deepEqual(r.post("21").images, []);
  assert.deepEqual(r.missing.filter((m) => m.kind === "file").map((m) => [m.sourceId, m.detail]), [["21", "pic2.png (hidden on old forum)"]]);
  assert.deepEqual(r.missing.filter((m) => m.reason === "poll" || m.detail === "poll").map((m) => [m.sourceId, m.detail]), [["1", "Tea?"], ["20", "poll"]]);
  assert.ok(!JSON.stringify(r).includes("secret question"));
  assert.equal(r.post("40").body, "**Topic 30**\n\nold 40");
});

test("IPB 3: the login name isn't shown to anybody", async () => {
  const r = await read(IPB3);
  const sam = r.members.find((m) => m.sourceId === "5");
  assert.deepEqual([sam.displayName, sam.sourceUsername], ["Sam & co", "Sam & co"]);
  assert.deepEqual(sam.passwordHash, { scheme: "ipb-md5", hash: md5(md5("a'b1x") + md5("pw")), salt: "a'b1x" });
});

test("Invision: visitors shut out, or a backup that doesn't say", async () => {
  const none = async (more) => assert.equal((await read({ ...IPB3, ...more })).posts.length, 0, Object.keys(more)[0]);
  await none({ ibf_groups: [{ g_id: 2, g_view_board: 0, g_perm_id: "2", g_other_topics: 1 }] });
  await none({ ibf_groups: [{ g_id: 2, g_view_board: 1, g_perm_id: "2", g_other_topics: 0 }] });
  await none({ ibf_groups: [{ g_id: 3, g_view_board: 1, g_perm_id: "2", g_other_topics: 1 }] });
  await none({ ibf_core_sys_conf_settings: [{ conf_key: "force_login", conf_value: "1", conf_default: "0" }] });
  for (const gone of ["ibf_groups", "ibf_permission_index"]) await assert.rejects(read({ ...IPB3, [gone]: null }), /permission tables/);
});

test("Invision: add-ons stop the import until the owner has said something", async () => {
  needKnownAddons("invision", (await read(IPB3)).addons);
  const r = await read({ ...IPB3, ibf_core_hooks: [{ hook_id: 1, hook_enabled: 1, hook_name: "Hide links", hook_key: "hide_links" }] });
  assert.throws(() => needKnownAddons("invision", r.addons), UnknownAddonsError);
  assert.deepEqual(r.addons.at(-1), { id: "hook:hide_links", name: "Hide links" });
});

test("Invision: an add-on's own table and the forum's own hiding code count", async () => {
  const r = await read({
    ...IPB3, ibf_private_topics: [{ topic_id: 5, is_private: 1 }], ibf_custom_bbcode: [{ bbcode_tag: "staffnote", bbcode_replace: "<div style='display:none'>{content}</div>", bbcode_php_plugin: "", bbcode_active: 1 }],
    ibf_posts: [oldPost(1, 1, { post: "<p>open [staffnote]secret[/staffnote] [hide]more[/hide]</p>" }), oldPost(14, 5)],
  });
  assert.equal(r.why("14")[0], "unsupported");
  assert.ok(!JSON.stringify(r).includes("secret"));
  assert.ok(!r.post("1").body.includes("more"));
});

test("IPB 2: rights in the forum's row, converge passwords, marked quotes", async () => {
  const list = (read_perms, show_perms = "*", download_perms) => {
    const all = { start_perms: "3", read_perms, show_perms, ...(download_perms === undefined ? {} : { download_perms }) };
    return `a:${Object.keys(all).length}:{${Object.entries(all).map(([k, v]) => `s:${k.length}:"${k}";s:${v.length}:"${v}";`).join("")}}`;
  };
  const f = (id, permission_array, more = {}) => ({ id, name: `Forum ${id}`, parent_id: -1, sub_can_post: 1, redirect_on: 0, password: "", min_posts_view: 0, can_view_others: 1, permission_array, ...more });
  const quote = "<!--quoteo(post=2:date=Jan 1 2006, 10:00 AM:name=Gwen)--><div class='quotetop'>QUOTE(Gwen &#064; Jan 1 2006, 10:00 AM) <a href=\"index.php?act=findpost&pid=2\">x</a></div><div class='quotemain'><!--quotec-->hi<br />there<!--QuoteEnd--></div><!--QuoteEEnd-->";
  const r = await read({
    b_groups: [{ g_id: 2, g_view_board: 1, g_perm_id: "2,7", g_other_topics: 1 }],
    b_forums: [f(1, list("*")), f(2, list("3,4")), f(3, list("3,7", "7", "3")), f(4, ""), f(5, list("*"), { password: "x" })],
    b_topics: [1, 2, 3, 4, 5].map((id) => ({ tid: id, title: `Topic ${id}`, state: "open", moved_to: null, forum_id: id, approved: 1, pinned: 0, topic_firstpost: 0 })),
    b_posts: [
      { ...oldPost(1, 1), new_topic: 1, post: "one" }, { ...oldPost(2, 1), post: "two<!--emo&:)--><img src='style_emoticons/<#EMO_DIR#>/smile.gif' alt='smile.gif' /><!--endemo-->" }, { ...oldPost(3, 1), post: `${quote}yes` },
      ...[2, 3, 4, 5].map((id) => ({ ...oldPost(10 + id, id), new_topic: 1 })),
    ],
    b_members: [{ id: 5, name: "Sam", members_display_name: "", joined: 1 }],
    b_members_converge: [{ converge_id: 5, converge_pass_hash: "b".repeat(32), converge_pass_salt: "ab;cd" }],
    b_attachments: [{ attach_id: 1, attach_file: "a.gif", attach_filesize: 1, attach_rel_id: 13, attach_rel_module: "post", attach_approved: 1 }, { attach_id: 2, attach_file: "b.gif", attach_filesize: 1, attach_rel_id: 1, attach_rel_module: "post", attach_approved: 1 }],
    b_message_text: [{ msg_id: 1, msg_post: "psst" }],
  });
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2", "3", "13"]);
  assert.equal(r.post("2").body, "two:)");
  assert.equal(r.post("3").body, "> **Gwen** wrote:\n> hi\n> there\n\nyes");
  assert.equal(r.post("3").replyToId, "2");
  assert.deepEqual(r.post("1").images.map((i) => i.url), ["https://old.example/forum/index.php?act=attach&type=post&id=2"]);
  assert.deepEqual(r.post("13").images, []);
  assert.deepEqual(r.members[0].passwordHash, { scheme: "ipb-md5", hash: "b".repeat(32), salt: "ab;cd" });
  assert.equal(r.addons, null, "2.x kept no list of its mods");
  assert.equal(r.missing.find((m) => m.sourceId === "pm:*").detail, "private messages: 1");
});

const IPS4 = {
  core_groups: [{ g_id: 2, g_view_board: 1, g_other_topics: 1 }, { g_id: 3, g_view_board: 1, g_other_topics: 1 }],
  core_permission_index: [rights(1), rights(2, { perm_view: "2,3", perm_2: "2,3" }), rights(3, { perm_view: "*", perm_2: "3" }), rights(4, { perm_view: "ca", perm_2: "ca" })],
  forums_forums: [forum(1, { name: "", parent_id: -1, sub_can_post: 0 }), forum(2, { name: "" }), forum(3, { name: "" }), forum(4, { name: "" })],
  core_sys_lang: [{ lang_id: 1, lang_default: 0 }, { lang_id: 2, lang_default: 1 }],
  core_sys_lang_words: [
    { lang_id: 1, word_key: "forums_forum_2", word_default: "Allgemein", word_custom: null }, { lang_id: 2, word_key: "forums_forum_2", word_default: "General & <chat>", word_custom: null },
    { lang_id: 2, word_key: "forums_forum_1", word_default: "Main", word_custom: "Main place" }, { lang_id: 2, word_key: "forums_forum_2_desc", word_default: "x", word_custom: null },
  ],
  forums_topics: [oldTopic(1, 1, { title: "Fish & <chips>", poll_state: "9" }), oldTopic(2, null, { state: "merged", moved_to: "1&2" }), oldTopic(3, 5, { is_future_entry: 1 }), oldTopic(4, 6, { forum_id: 3 }), oldTopic(5, 7, { forum_id: 4 })].map((t) => ({ is_future_entry: 0, ...t })),
  forums_posts: [
    oldPost(1, 1, { post: "<p>\n\tfirst [b]not bold[/b] &lt;3\n</p>\n" }),
    oldPost(2, 1, { author_id: 0, author_name: "Gwen", post: "<p>pic <a class=\"ipsAttachLink ipsAttachLink_image\" href=\"<fileStore.core_Attachment>/monthly/a.png\" data-fileid=\"7\"><img class=\"ipsImage\" data-fileid=\"7\" src=\"<fileStore.core_Attachment>/monthly/a.thumb.png\" alt=\"a.png\"></a></p>" }),
    oldPost(3, 1, { post: "<blockquote class=\"ipsQuote\" data-ipsquote=\"\" data-ipsquote-contentapp=\"forums\" data-ipsquote-contentcommentid=\"2\" data-ipsquote-contentid=\"1\" data-ipsquote-contenttype=\"forums\" data-ipsquote-username=\"Gwen\"><div class=\"ipsQuote_citation\">1 hour ago, Gwen said:</div><div class=\"ipsQuote_contents ipsClearfix\"><p>pic</p></div></blockquote><p>nice</p>" }),
    oldPost(4, 1, { queued: -1 }), oldPost(5, 3), oldPost(6, 4), oldPost(7, 5),
  ],
  core_members: [{ member_id: 5, name: "Sam", joined: 1, members_pass_hash: FAKE_BCRYPT, members_pass_salt: null }],
  core_attachments: [{ attach_id: 7, attach_file: "a.png", attach_filesize: 10, attach_security_key: "k1" }, { attach_id: 8, attach_file: "pm.png", attach_filesize: 10, attach_security_key: "k2" }],
  core_attachments_map: [{ attachment_id: 7, location_key: "forums_Forums", id1: 1, id2: 2 }, { attachment_id: 8, location_key: "core_Messaging", id1: 1, id2: 2 }],
  core_polls: [{ pid: 9, poll_question: "Tea?" }],
  core_message_topics: [{ mt_id: 1, mt_title: "x" }],
  core_message_posts: [{ msg_id: 1, msg_post: "psst" }],
  core_modules: [{ sys_module_id: 40, sys_module_application: "forums", sys_module_key: "forums", sys_module_area: "front" }],
  core_applications: [{ app_id: 1, app_directory: "core", app_enabled: 1 }, { app_id: 2, app_directory: "forums", app_enabled: 1 }],
  core_plugins: [{ plugin_id: 1, plugin_name: "Off", plugin_enabled: 0 }],
};

test("Invision Community 4: a merged topic's number leads to the one it went into", async () => {
  const gone = { redirect_id: 1, redirect_class: "IPS\\forums\\Topic", redirect_item_id: 88, redirect_new_item_id: 1 };
  const r = await read({ ...IPS4, core_item_redirect: [gone, { ...gone, redirect_class: "IPS\\blog\\Entry", redirect_item_id: 89 }] });
  assert.deepEqual(r.post("1").sourceTopicAliases, ["2", "88"]);
});

test("Invision Community 4: groups without g_other_topics, only the forum says who sees others' topics", async () => {
  const more = { core_groups: IPS4.core_groups.map(({ g_id, g_view_board }) => ({ g_id, g_view_board })) };
  assert.deepEqual((await read({ ...IPS4, ...more })).posts.map((p) => p.sourceId), ["1", "2", "3"]);
  const shut = IPS4.forums_forums.map((row) => ({ ...row, can_view_others: 0 }));
  assert.equal((await read({ ...IPS4, ...more, forums_forums: shut })).posts.length, 0);
});

test("Invision Community 4: posts, names, files, quotes", async () => {
  const r = await read(IPS4);
  assert.deepEqual(r.ids, ["1", "2", "3", "4", "5", "6", "7"]);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2", "3"]);
  assert.deepEqual(r.why("4"), ["unsupported", "hidden on old forum"]);
  assert.deepEqual(r.why("5"), ["unsupported", "topic hidden on old forum"]);
  assert.equal(r.why("6")[0], "private_place");
  assert.equal(r.why("7")[0], "private_place");
  assert.deepEqual(r.places.map((p) => [p.name, p.category]), [["General & <chat>", "Main place"]]);
  assert.equal(r.post("1").body, "**Fish & <chips>**\n\nfirst [b]not bold[/b] <3");
  assert.deepEqual(r.post("1").sourceTopicAliases, ["2"]);
  assert.equal(r.post("2").body, "pic");
  assert.deepEqual(r.post("2").images.map((i) => i.url), ["https://old.example/forum/applications/core/interface/file/attachment.php?id=7&key=k1"]);
  assert.equal(r.post("3").body, "> **Gwen** wrote:\n> pic\n\nnice");
  assert.equal(r.post("3").replyToId, "2");
  assert.deepEqual(r.members[0].passwordHash, { scheme: "bcrypt", hash: FAKE_BCRYPT });
  assert.equal(r.missing.find((m) => m.reason === "poll").detail, "Tea?");
  assert.deepEqual(r.addons.map((a) => a.id), ["core", "forums"]);
});

test("Invision Community 4: the whole forums app can be closed to visitors", async () => {
  const module = (perm_view) => ({ ...rights(40), app: "core", perm_type: "module", perm_view });
  assert.equal((await read({ ...IPS4, core_permission_index: [...IPS4.core_permission_index, module("3,4")] })).posts.length, 0);
  assert.equal((await read({ ...IPS4, core_permission_index: [...IPS4.core_permission_index, module("*")] })).posts.length, 3);
});

test("Invision post text", () => {
  const now = [
    ["<p>a</p>\n\n<p>b<br>c</p>", "a\n\nb\nc"],
    ["<ul>\n\t<li>\n\t\ta\n\t</li>\n\t<li>b</li>\n</ul>", "- a\n- b"],
    ["<ol><li>a</li><li>b</li></ol>", "1. a\n2. b"],
    ["<pre class=\"ipsCode prettyprint\">\nif (a[0] &lt; 1) {\n  x\n}</pre>", "```\nif (a[0] < 1) {\n  x\n}\n```"],
    ["<div class=\"ipsSpoiler\" data-ipsspoiler=\"\"><div class=\"ipsSpoiler_header\"><span>Spoiler</span></div><div class=\"ipsSpoiler_contents\"><p>boo</p></div></div>", "||boo||"],
    ["<blockquote class=\"ipsStyle_spoiler\" data-ipsspoiler><p>boo</p></blockquote>", "||boo||"],
    ["<p>x <img alt=\":)\" data-emoticon=\"\" src=\"<fileStore.core_Emoticons>/emoticons/smile.png\" title=\":)\"> <span class=\"ipsEmoji\">\u{1F600}</span></p>", "x :) \u{1F600}"],
    ["<p><a href=\"https://a.example/x_y\" rel=\"external\">a</a> <a data-mentionid=\"5\" href=\"<___base_url___>/profile/5-sam/\">@Sam</a></p>", "[a](https://a.example/x_y) @Sam"],
    ["<p><a href=\"<___base_url___>/topic/3-x/\">that</a></p>", "[that](https://old.example/topic/3-x/)"],
    ["<iframe data-embedcontent src=\"https://old.example/index.php?app=core&amp;module=system&amp;controller=embed&amp;url=https%3A%2F%2Fvid.example%2F1\"></iframe>", "https://vid.example/1"],
    ["<div class=\"ipsEmbeddedVideo\"><div><iframe src=\"https://www.youtube.com/embed/abcdefghijk?feature=oembed\"></iframe></div></div>", "https://www.youtube.com/watch?v=abcdefghijk"],
    ["<h2>Head</h2><p>x</p>", "## Head\n\nx"],
    ["<p>[quote]typed[/quote] [hide]typed[/hide]</p>", "[quote]typed[/quote] [hide]typed[/hide]"],
  ];
  for (const [from, to] of now) assert.equal(convertInvisionText(from, { base: "https://old.example" }).text, to, from);
  const before = [
    ["<p>[quote=Bob,Jan 1 2005, 10:00 AM]x[/quote]</p>y", "> **Bob** wrote:\n> x\n\ny"],
    ["[quote name=&#39;Bob&#39; date=&#39;1 May&#39; post=&#39;3&#39;]x[/quote]", "> **Bob** wrote:\n> x"],
    ["one\ntwo", "one\ntwo"],
    ["<p>[topic='3']that[/topic] by [member='Bob'] [snapback]3[/snapback]</p>", "[that](https://old.example/index.php?showtopic=3) by Bob"],
    ["<p>[media]https://vid.example/1[/media]</p>", "https://vid.example/1"],
    ["<p>[code]a[0]<br />b[/code]</p>", "```\na[0]\nb\n```"],
    ["<!--c1--><div class='codetop'>CODE</div><div class='codemain'><!--ec1-->a&#91;0]<br />&nbsp;b<!--c2--></div><!--ec2-->after", "```\na[0]\n b\n```\n\nafter"],
    ["<!--sizeo:3--><span style=\"font-size:12pt;line-height:100%\"><!--/sizeo-->big<!--sizec--></span><!--/sizec-->", "big"],
    ["<!--QuoteBegin-Bob+Jan 1--><div class='quotetop'>QUOTE(Bob)</div><div class='quotemain'><!--QuoteEBegin-->x<!--QuoteEnd--></div><!--QuoteEEnd-->y", "> **Bob** wrote:\n> x\n\ny"],
  ];
  for (const [from, to] of before) assert.equal(convertInvisionText(from, { typed: true, base: "https://old.example" }).text, to, from);
});

test("Invision: what a post hid stays behind", () => {
  const r = convertInvisionText("<p>open</p><p style=\"display:none\">note <img data-fileid=\"7\" src=\"x\"></p><div class=\"ipsHide\">log in<div>inner</div><img data-fileid=\"8\"></div><!-- c -->");
  assert.equal(r.text, "open");
  assert.equal(r.hiddenParts, 2);
  assert.deepEqual([...r.hiddenFiles], ["8", "7"]);
  assert.equal(convertInvisionText("<!--quoteo(post=1:date=1:name=Bob)-->x<!--QuoteEEnd-->", { typed: true }).hiddenParts, 0);
});

test("Invision post text made to be slow isn't", () => {
  for (const wall of ["<p></x>", "<b><li>", "</b>", "<!--emo&:)-->", "[quote name='", "[quote", "<pre>", "<!--quoteo(post=1", "<blockquote>", "<!--quoteo-->", "<a <a "]) {
    for (const typed of [true, false]) {
      const start = performance.now();
      convertInvisionText(wall.repeat(20_000), { typed });
      assert.ok(performance.now() - start < 4000, `${wall} ${typed}`);
    }
  }
});

test("Invision's old addresses", () => {
  const cases = [
    ["/index.php?showtopic=12", "topic:12"], ["/index.php?showtopic=12&st=20", "topic:12"], ["/forum/index.php?showtopic=12&view=findpost&p=34", "post:34"], ["/forum/?showtopic=12&amp;st=20&amp;p=34", "post:34"],
    ["/index.php?act=ST&f=1&t=12", "topic:12"], ["/index.php?act=findpost&pid=34", "post:34"], ["/index.php?app=forums&module=forums&section=findpost&pid=34", "post:34"],
    ["/topic/12-some-title/", "topic:12"], ["/community/topic/12-some-title/page/2/", "topic:12"], ["/topic/12-some-title/?do=findComment&comment=34", "post:34"], ["/topic/12-some-title/page-2", "topic:12"],
    ["/index.php?/topic/12-some-title/", "topic:12"], ["/index.php?/topic/12-some-title/&do=findComment&comment=34", "post:34"], ["/index.php/topic/12-some-title/", "topic:12"],
    ["/topic/12-some-title/page__view__findpost__p__34", "post:34"], ["/topic/12-some-title/page__st__20", "topic:12"], ["/topic/12-some-title/?p=34", "post:34"], ["/lofiversion/index.php/t12.html", "topic:12"],
  ];
  const ours = (path) => { const url = new URL(path, "https://old.example"); return parseOldPath(url.pathname, url.search).filter((h) => h.source === "invision").map((h) => `${h.kind}:${h.id}`); };
  for (const [path, want] of cases) assert.deepEqual(ours(path), [want], path);
  for (const path of ["/index.php?showforum=2", "/forum/2-general/", "/index.php?showuser=5", "/profile/5-sam/", "/topic/x/"]) assert.deepEqual(ours(path), [], path);
});

test("Invision: 50 MB goes through without piling up", async () => {
  const TOPICS = 500;
  const body = `<p>\n\t<strong>some</strong> text &amp; more</p><p>${"word ".repeat(180)}</p>`;
  const total = Math.ceil(50_000_000 / 1100);
  const { forums_posts, ...rest } = IPS4;
  assert.ok(forums_posts.length > 0, "its own few posts make room for many");
  const head = Object.entries({ ...rest, forums_topics: Array.from({ length: TOPICS }, (_, i) => oldTopic(i + 1, i + 1)) }).map(([name, rows]) => dumpTable(name, rows)).join("");
  const reopen = async function* () {
    yield head + dumpTable("forums_posts", [], Object.keys(oldPost(1, 1)));
    for (let id = 1; id <= total; id += 100) {
      const rows = Array.from({ length: Math.min(100, total - id + 1) }, (_, i) => oldPost(id + i, ((id + i - 1) % TOPICS) + 1, { post: body }));
      yield dumpTable("forums_posts", rows).replace(/^CREATE[^;]*;\n/, "");
    }
  };
  let posts = 0;
  let peak = 0;
  const before = process.memoryUsage().heapUsed;
  for await (const b of readInvision(reopen, {})) {
    posts += b.posts.length;
    if (posts % 10_000 < 500) {
      globalThis.gc?.();
      peak = Math.max(peak, process.memoryUsage().heapUsed - before);
    }
  }
  assert.equal(posts, total);
  assert.ok(peak < 200_000_000, `heap grew by ${Math.round(peak / 1e6)} MB`);
});

test("Invision: the empty post keeps its place, and pages their length", async () => {
  const setting = (conf_key, conf_value, conf_default) => ({ conf_key, conf_value, conf_default });
  const r = await read({ ...IPB3, ibf_core_sys_conf_settings: [...IPB3.ibf_core_sys_conf_settings, setting("display_max_posts", "", "25")] });
  assert.deepEqual(r.holes, [{ topic: "1", sourceId: "7", createdAt: 1200000007 }]);
  assert.equal(r.perPage, 25);
});

test("Invision: banned and waiting members don't sign in with their old password", async () => {
  const cast = (people) => people.map(([name, more = {}], i) => ({ member_id: 50 + i, name, members_display_name: name, joined: 1, members_pass_hash: FAKE_BCRYPT, members_pass_salt: "", member_banned: 0, temp_ban: "0", member_group_id: 3, mgroup_others: "", ...more }));
  const start = (members) => [oldPost(1, 1, { new_topic: 1 }), ...members.map((m) => oldPost(m.member_id, 1, { author_id: m.member_id }))];
  const old = cast([
    ["ann"], ["banned", { member_banned: 1 }], ["suspended", { temp_ban: `${EARLIER - 99}:${LATER}:1:d` }], ["suspension ran out", { temp_ban: `1:${EARLIER}:1:d` }], ["waiting"], ["lost the password"],
    ["group that sees nothing", { member_group_id: 5 }], ["second group sees", { member_group_id: 5, mgroup_others: ",3," }],
  ]);
  const id = (members, name) => members.find((m) => m.name === name).member_id;
  const three = { ...IPB3, ibf_groups: [...IPB3.ibf_groups, { g_id: 5, g_view_board: 0, g_perm_id: "3", g_other_topics: 1 }], ibf_members: old, ibf_posts: start(old) };
  const validating = [{ vid: "a", member_id: id(old, "waiting"), new_reg: 1, lost_pass: 0 }, { vid: "b", member_id: id(old, "lost the password"), new_reg: 0, lost_pass: 1 }];
  const r = await read({ ...three, ibf_validating: validating }, { now: NOW * 1000 });
  assert.deepEqual(canSignIn(r), ["ann", "lost the password", "second group sees", "suspension ran out"]);
  assert.ok(old.every((m) => r.post(String(m.member_id)) && r.members.some((known) => known.displayName === m.name)));
  assert.ok(canSignIn(await read(three, { now: NOW * 1000 })).includes("waiting"), "no such table, nobody waiting");

  const now = cast([["ann"], ["for good", { temp_ban: -1 }], ["for now", { temp_ban: LATER }], ["ran out", { temp_ban: EARLIER }], ["waiting"], ["new address"]]);
  const four = await read({
    ...IPS4, core_members: now, forums_posts: start(now),
    core_validating: [{ vid: "a", member_id: id(now, "waiting"), new_reg: 1 }, { vid: "b", member_id: id(now, "new address"), new_reg: 0 }],
  }, { now: NOW * 1000 });
  assert.deepEqual(canSignIn(four), ["ann", "new address", "ran out"]);
});
