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

// bbPress reader (public/js/import-readers/bbpress.js, bbpress1.js) on made-up
// WordPress dumps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseOldPath } from "../public/js/shared/old-paths.js";
import { needKnownAddons, UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { convertBbpressText } from "../public/js/import-readers/bbpress-markup.js";
import { readBbpress } from "../public/js/import-readers/bbpress.js";
import { CustomCodes } from "../public/js/import-readers/hidden-text.js";
import { wordpressPasswordHash } from "../public/js/import-readers/old-passwords.js";
import { convertVanillaText } from "../public/js/import-readers/vanilla-markup.js";
import { assertSound, collect, dump, missingPosts, post, streamed, without } from "./helpers/import-dumps.js";
import { call, makeEnv, seedPost, seedUser } from "./helpers/import.js";
import { canSignIn } from "./helpers/old-forum.js";

const BASE = "https://old.example";
const read = (tables, options = {}) => collect(readBbpress, dump(tables), options);
const when = (n) => `2015-03-01 10:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const wp = (ID, post_type, post_parent, more = {}) => ({
  ID, post_author: 2, post_date: when(ID), post_date_gmt: when(ID), post_content: `text ${ID}`, post_title: "", post_status: "publish", post_password: "", post_name: `name-${ID}`,
  post_modified_gmt: when(ID), post_parent, guid: `${BASE}/?p=${ID}`, post_type, post_mime_type: "", ...more,
});
const meta = (post_id, meta_key, meta_value) => ({ meta_id: 0, post_id, meta_key, meta_value });
const php = (list) => `a:${list.length}:{${list.map((v, i) => `i:${i};${typeof v === "number" ? `i:${v}` : `s:${Buffer.byteLength(v)}:"${v}"`};`).join("")}}`;
const option = (option_name, option_value) => ({ option_id: 0, option_name, option_value });
const PLUGINS = ["akismet/akismet.php", "bbpress/bbpress.php", "gd-bbpress-attachments/gd-bbpress-attachments.php"];
const OPTIONS = [option("home", BASE), option("permalink_structure", "/%postname%/"), option("active_plugins", php(PLUGINS)), option("blog_public", "1")];
const user = (ID, user_login, more = {}) => ({ ID, user_login, user_pass: "", user_nicename: user_login.replace(/[@.]/g, "-"), user_email: `${user_login}@mail.example`, user_registered: when(1), display_name: user_login, ...more });

const POSTS = [
  wp(1, "page", 0, { post_content: "about the shop" }), wp(2, "post", 0, { post_status: "private", post_content: "boss blog" }),
  wp(10, "forum", 0, { post_title: "House" }), wp(11, "forum", 10, { post_title: "Kitchen &amp; tea" }), wp(12, "forum", 0, { post_title: "Staff", post_status: "private" }),
  wp(13, "forum", 12, { post_title: "Under staff" }), wp(14, "forum", 0, { post_title: "Behind a word", post_password: "word" }), wp(15, "forum", 0, { post_title: "Hidden", post_status: "hidden" }),
  // A reply above its topic, as after an import of its own.
  wp(19, "reply", 20, { post_author: 3 }),
  wp(20, "topic", 11, { post_title: "Tea?", post_name: "tea-caf%c3%a9", post_status: "closed", post_modified_gmt: when(100) }),
  wp(21, "reply", 20, { post_author: 0 }), wp(22, "reply", 20, { post_author: 99 }), wp(23, "reply", 20, { post_status: "spam" }), wp(24, "reply", 20, { post_status: "trash" }),
  wp(25, "reply", 20, { post_status: "pending" }), wp(26, "reply", 20, { post_password: "word" }), wp(27, "reply", 20, { post_content: "" }), wp(28, "reply", 20, { post_modified_gmt: when(90) }),
  wp(30, "topic", 12), wp(31, "reply", 30), wp(32, "topic", 13), wp(33, "topic", 14), wp(34, "topic", 15), wp(35, "topic", 404),
  wp(40, "topic", 11, { post_status: "spam" }), wp(41, "reply", 40), wp(42, "topic", 11, { post_password: "word" }), wp(43, "topic", 0, { post_title: "Loose" }), wp(44, "reply", 0), wp(45, "reply", 0),
  wp(46, "topic", 11, { post_title: "Plain", post_name: "2026" }), wp(47, "topic", 11, { post_status: "private" }),
  wp(90, "attachment", 20, { guid: `${BASE}/wp-content/uploads/cup.png`, post_mime_type: "image/png", post_status: "inherit" }), wp(91, "revision", 20, { post_content: "an older draft", post_status: "inherit" }),
  wp(92, "attachment", 1, { guid: `${BASE}/wp-content/uploads/shop.png`, post_mime_type: "image/png" }), wp(93, "shop_order", 0, { post_content: "street and number" }),
];
const IDS = POSTS.filter((p) => ["topic", "reply"].includes(p.post_type)).map((p) => String(p.ID));

/** Alphabetical, as phpMyAdmin exports: postmeta before posts before users. */
const forum = (more = {}) => ({
  wp_options: OPTIONS,
  wp_postmeta: [
    meta(21, "_bbp_anonymous_name", "Passer-by"), meta(21, "_bbp_anonymous_email", "passer@mail.example"), meta(28, "_bbp_reply_to", "21"), meta(22, "_bbp_reply_to", "0"),
    meta(44, "_bbp_topic_id", "20"), meta(44, "_bbp_forum_id", "11"), meta(11, "_bbp_sticky_topics", php([20])), meta(20, "_bbp_reply_count_hidden", "4"), meta(10, "_bbp_forum_type", "category"),
    meta(20, "_bbp_subscription_notification_pending", "1"),
  ],
  wp_posts: POSTS,
  wp_usermeta: [{ user_id: 3, meta_key: "_bbp_password", meta_value: "from-elsewhere" }],
  wp_users: [user(2, "ada", { user_pass: "$P$Bfaketest.fake.test.fake.test.f", display_name: "Ada" }), user(3, "bo.b@mail.example", { user_pass: "$P$Bfaketest.fake.test.fake.test.f" }), user(4, "customer")],
  ...more,
});

test("bbPress: every topic and reply comes once or is listed, nothing else of the website does", async () => {
  const r = await read(forum());
  assertSound(r, IDS);
  assert.deepEqual(r.posts.map((p) => p.sourceId).sort(), ["19", "20", "21", "22", "28", "43", "44", "46"]);
  const hidden = "unsupported: hidden on old forum";
  const closed = "private_place: guests could not read this board";
  assert.deepEqual(missingPosts(r), {
    23: hidden, 24: hidden, 25: hidden, 26: hidden, 27: "empty_message: undefined", 30: closed, 31: closed, 32: closed, 33: closed, 34: closed, 35: closed,
    40: hidden, 41: "unsupported: topic hidden on old forum", 42: hidden, 45: "unsupported: topic missing from backup", 47: hidden,
  });
  assert.deepEqual(r.places.map((p) => [p.sourceId, p.name, p.category]), [["11", "Kitchen & tea", "House"], ["0", "General", undefined]]);
  assert.deepEqual(r.missing.filter((m) => m.kind === "place").map((m) => m.sourceId), ["12", "13", "14", "15"]);
  assert.ok(!/about the shop|boss blog|older draft|street and number|customer|shop\.png|mail\.example/.test(JSON.stringify(r)));
});

test("bbPress: starts, slugs, pins, threads, guests, members", async () => {
  const r = await read(forum());
  const start = post(r, "20");
  assert.deepEqual([start.body, start.pinned, start.locked, start.sourceTopicId], ["**Tea?**\n\ntext 20", true, true, "20"]);
  assert.deepEqual(start.sourceTopicAliases, ["path:forums/topic/tea-café", "path:?topic=tea-café"]);
  assert.equal(start.editedAt, undefined, "closing a topic is no edit");
  assert.equal(post(r, "28").editedAt - post(r, "28").createdAt, 62);
  assert.deepEqual([post(r, "28").replyToId, post(r, "22").replyToId], ["21", undefined]);
  assert.equal(post(r, "44").topicId, "20", "found by its meta");
  const members = Object.fromEntries(r.members.map((m) => [m.sourceId, m]));
  assert.deepEqual(Object.keys(members).sort(), ["2", "3", "99", "guest:Passer-by"], "customers stay out");
  assert.equal(members[3].displayName, "bo-b-mail-example", "an address isn't a name");
  assert.equal(members[2].passwordHash.scheme, "phpass");
  assert.equal(members[3].passwordHash, undefined, "its real password was the other forum's");
});

test("bbPress: other bases, no pretty addresses, super stickies, a closed forum", async () => {
  const more = [option("_bbp_root_slug", "community"), option("_bbp_topic_slug", "thread"), option("_bbp_super_sticky_topics", php([46]))];
  const r = await read(forum({ wp_options: [...OPTIONS, ...more], wp_postmeta: [meta(10, "_bbp_status", "closed")] }));
  assert.deepEqual(post(r, "46").sourceTopicAliases, ["path:community/thread/2026", "path:?topic=2026"]);
  assert.deepEqual([post(r, "46").pinned, post(r, "46").locked], [true, true], "closed by the forum above it");
  const bare = await read(forum({ wp_options: [...OPTIONS, option("_bbp_include_root", "0")] }));
  assert.deepEqual(post(bare, "46").sourceTopicAliases, ["path:topic/2026", "path:?topic=2026"]);
  const plain = await read(forum({ wp_options: OPTIONS.map((o) => (o.option_name === "permalink_structure" ? option(o.option_name, "") : o)) }));
  assert.deepEqual(post(plain, "46").sourceTopicAliases, ["path:?topic=2026"]);
});

test("bbPress: files only when the old forum showed them to visitors", async () => {
  const rule = (hide) => option("gd-bbpress-attachments", `a:1:{s:18:"hide_from_visitors";i:${hide};}`);
  const about = (r) => r.missing.filter((m) => m.kind === "file").map((m) => m.detail);
  const byDefault = await read(forum());
  assert.deepEqual([post(byDefault, "20").images, about(byDefault)], [[], ["cup.png (hidden on old forum)"]]);
  const open = await read(forum({ wp_options: [...OPTIONS, rule(0)] }));
  assert.deepEqual(post(open, "20").images.map((i) => i.url), [`${BASE}/wp-content/uploads/cup.png`]);
  const perForum = meta(11, "_gdbbatt_settings", 'a:2:{s:11:"to_override";i:1;s:18:"hide_from_visitors";i:1;}');
  const shut = await read(forum({ wp_options: [...OPTIONS, rule(0)], wp_postmeta: [perForum] }));
  assert.deepEqual(post(shut, "20").images, []);
});

test("bbPress: text as WordPress showed it", async () => {
  const content = [
    '<!-- wp:paragraph --><p>one\ntwo &eacute;</p><!-- /wp:paragraph -->\n\n<blockquote><strong>Bo</strong> wrote:\n<em>q</em></blockquote>', "a <code>b</code>\n<pre><code>x &lt; y\n  z</code></pre>\n<ul>\n<li>1</li>\n<li>2</li>\n</ul>",
    `see <a href="${BASE}/wp-content/uploads/a.jpg"><img src="${BASE}/wp-content/uploads/a-300x200.jpg" alt="a"></a> <img src="https://else.example/b.jpg"><!-- secret --><a href="/about">us</a> <img class="wp-smiley" alt=":)" src="/s.png">`,
    "[b]typed[/b] [hide]secret[/hide]",
  ];
  const tables = (options) => forum({ wp_options: options, wp_posts: [...POSTS.filter((p) => p.ID < 21), ...content.map((post_content, i) => wp(50 + i, "reply", 20, { post_content }))] });
  const r = await read(tables(OPTIONS));
  assert.equal(post(r, "50").body, "one\ntwo é\n\n> **Bo** wrote:\n> *q*");
  assert.equal(post(r, "51").body, "a `b`\n\n```\nx < y\n  z\n```\n\n- 1\n- 2");
  assert.equal(post(r, "52").body, "see  https://else.example/b.jpg[us](https://old.example/about) :)");
  assert.deepEqual(post(r, "52").images.map((i) => i.url), [`${BASE}/wp-content/uploads/a.jpg`]);
  assert.equal(post(r, "53").body, "[b]typed[/b]", "without a BBCode plugin it's what people saw");
  const plugins = option("active_plugins", php([...PLUGINS, "bbpress-bbcode/bbpress2-bbcode.php"]));
  const coded = await read(tables([...OPTIONS.filter((o) => o.option_name !== "active_plugins"), plugins]));
  assert.equal(post(coded, "53").body, "**typed**");
  assert.ok(!JSON.stringify([r, coded]).includes("secret"));
  assert.equal(r.missing.filter((m) => m.detail === "part of the post was hidden from visitors on old forum").length, 2);
});

test("bbPress: private websites, marks of other plugins, and what a backup leaves out", async () => {
  const members = await read(forum({ wp_options: [...OPTIONS.filter((o) => o.option_name !== "blog_public"), option("blog_public", "-1")] }));
  assert.equal(members.posts.length, 0);
  assertSound(members, IDS);
  const marked = await read(forum({ wp_postmeta: [meta(22, "_bbp_reply_is_private", "1"), meta(46, "_members_only", "yes"), meta(28, "_is_private", "0")], wp_hush: [{ reply_id: 19, hidden: 1 }] }));
  assert.deepEqual(marked.posts.map((p) => p.sourceId).sort(), ["20", "21", "28", "43"]);
  for (const table of ["wp_postmeta", "wp_options"]) {
    await assert.rejects(read(without(forum(), table)), /private boards can't be told/, table);
  }
  await assert.rejects(read(forum({ wp_posts: [wp(1, "page", 0)] })), /no bbPress forum/);
  await assert.rejects(read(forum({ wp_options: [{ option_name: "x", option_value: "y" }] })), /options table is empty/);
});

test("bbPress: which plugins ran, and who gets asked", async () => {
  const asked = async (tables) => {
    let list;
    await read(tables, { onAddons: (on) => { list = on; } });
    return list;
  };
  assert.deepEqual((await asked(forum())).map((p) => p.id), ["akismet", "bbpress", "gd-bbpress-attachments"]);
  assert.doesNotThrow(() => needKnownAddons("bbpress", [{ id: "bbpress", name: "bbpress" }, { id: "akismet", name: "akismet" }]));
  assert.throws(() => needKnownAddons("bbpress", [{ id: "members-only-replies", name: "members-only-replies" }]), UnknownAddonsError);
  const broken = OPTIONS.map((o) => (o.option_name === "active_plugins" ? option(o.option_name, 'a:2:{i:0;s:3:"cut') : o));
  assert.equal(await asked(forum({ wp_options: broken })), null, "a list that can't be read is no list");
  const wide = await asked(forum({ wp_sitemeta: [{ meta_id: 1, site_id: 1, meta_key: "active_sitewide_plugins", meta_value: 'a:1:{s:15:"wide/plugin.php";i:1425200000;}' }] }));
  assert.ok(wide.some((p) => p.id === "wide"));
});

test("bbPress: a network of sites, each with tables of its own", async () => {
  const second = Object.fromEntries(["options", "postmeta", "posts"].map((name) => [`wp_2_${name}`, forum()[`wp_${name}`]]));
  const main = forum({ wp_posts: [wp(5, "forum", 0, { post_title: "Small" }), wp(6, "topic", 5)], wp_2_hush: [{ post_id: 6, hidden: 1 }, { post_id: 46, hidden: 1 }] });
  const r = await read({ ...second, ...main });
  assertSound(r, IDS);
  assert.ok(!r.posts.some((p) => p.sourceId === "46"), "hidden by the second site's own table");
  assert.equal(r.members.find((m) => m.sourceId === "2").displayName, "Ada", "one list of users for all sites");
  assert.deepEqual(r.missing.filter((m) => m.sourceId.startsWith("site:")).map((m) => m.detail), ["another site's forum in this backup: 1 posts"]);
  const site = (blog_id, deleted) => ({ blog_id, deleted, archived: 0, spam: 0 });
  const shut = await read({ ...second, ...main, wp_blogs: [site(1, 0), site(2, 1)] });
  assert.equal(shut.posts.length, 0, "a site its network switched off");
  let plugins;
  await read({ ...second, ...main }, { onAddons: (on) => { plugins = on; } });
  assert.equal(plugins, null, "without the network's own list nobody knows them all");
  const chosen = await read({ ...second, ...main }, { prefix: "wp_" });
  assert.deepEqual(chosen.posts.map((p) => p.sourceId), ["6"], "the other site's marks don't count here");
});

test("bbPress: WordPress' own password formats, checked against their formulas", () => {
  // phpass (class-phpass.php, crypt_private), with its published test vector.
  const ITOA = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const md5 = (...parts) => createHash("md5").update(Buffer.concat(parts.map((p) => Buffer.from(p)))).digest();
  const phpass = (password, setting) => {
    let hash = md5(setting.slice(4, 12), password);
    for (let n = 2 ** ITOA.indexOf(setting[3]); n > 0; n -= 1) hash = md5(hash, password);
    let out = setting.slice(0, 12);
    for (let i = 0; i < 16; i += 3) {
      const value = hash[i] | ((hash[i + 1] ?? 0) << 8) | ((hash[i + 2] ?? 0) << 16);
      for (let k = 0; k < (i === 15 ? 2 : 4); k += 1) out += ITOA[(value >> (6 * k)) & 63];
    }
    return out;
  };
  const known = "$P$9IQRaTwmfeRo7ud9Fh4E2PdI0S3r.L0";
  assert.equal(phpass("test12345", known), known);
  assert.deepEqual(wordpressPasswordHash(known), { scheme: "phpass", hash: known });
  assert.deepEqual(wordpressPasswordHash("$wp$2y$10$fake-test-hash-two"), { scheme: "wp-bcrypt", hash: "$wp$2y$10$fake-test-hash-two" });
  assert.equal(createHmac("sha384", "wp-sha384").update("pw").digest("base64").length, 64, "fits bcrypt's 72 bytes");
  assert.equal(wordpressPasswordHash(md5("x").toString("hex")).scheme, "md5");
  assert.equal(wordpressPasswordHash(""), undefined);
});

const V1 = {
  bb_forums: [{ forum_id: 1, forum_name: "Kitchen", forum_slug: "kitchen", forum_parent: 0 }],
  bb_meta: [
    { object_type: "bb_option", object_id: 0, meta_key: "active_plugins", meta_value: php(["user#hello/hello.php"]) }, { object_type: "bb_option", object_id: 0, meta_key: "mod_rewrite", meta_value: "slugs" },
    { object_type: "bb_post", object_id: 4, meta_key: "post_author", meta_value: "Walk-in" },
  ],
  bb_posts: [
    { post_id: 4, topic_id: 7, forum_id: 1, poster_id: 0, post_text: "<p>hi</p>\n", post_time: when(4), post_status: 0, post_position: 2 },
    { post_id: 3, topic_id: 7, forum_id: 1, poster_id: 1, post_text: "<p>first</p>\n", post_time: when(3), post_status: 0, post_position: 1 },
    { post_id: 5, topic_id: 7, forum_id: 1, poster_id: 1, post_text: "bad", post_time: when(5), post_status: 1, post_position: 3 },
    { post_id: 6, topic_id: 8, forum_id: 1, poster_id: 1, post_text: "bad", post_time: when(6), post_status: 0, post_position: 1 },
  ],
  bb_topics: [
    { topic_id: 7, topic_title: "Tea", topic_slug: "tea", topic_poster: 1, forum_id: 1, topic_status: 0, topic_open: 0, topic_sticky: 2 },
    { topic_id: 8, topic_title: "Gone", topic_slug: "gone", topic_poster: 1, forum_id: 1, topic_status: 1, topic_open: 1, topic_sticky: 0 },
  ],
  bb_users: [user(1, "ada")],
};

test("bbPress 1.x, the forum program from before the plugin", async () => {
  let plugins;
  const r = await read(V1, { onAddons: (on) => { plugins = on; } });
  assertSound(r, ["3", "4", "5", "6"]);
  const start = post(r, "3");
  assert.deepEqual([start.body, start.pinned, start.locked, start.sourceTopicId, start.sourceTopicAliases], ["**Tea**\n\nfirst", true, true, "7", ["path:topic/tea"]]);
  assert.deepEqual([post(r, "4").body, post(r, "4").authorId], ["hi", "guest:Walk-in"]);
  assert.deepEqual(plugins, [{ id: "hello", name: "hello" }]);
  const { bb_users, ...shared } = V1;
  assert.ok((await read({ ...shared, wp_users: bb_users })).members.some((m) => m.displayName === "ada"), "members shared with WordPress");
});

test("bbPress: old addresses", () => {
  const hits = (path) => {
    const url = new URL(path, BASE);
    return parseOldPath(url.pathname, url.search).filter((hit) => hit.source === "bbpress").map((hit) => `${hit.kind}:${hit.id}`);
  };
  const cases = {
    "/forum/?post_type=topic&p=12": "post:12", "/index.php?post_type=reply&p=34": "post:34", "/forums/reply/34/": "post:34", "/blog/forums/reply/34/": "post:34",
    "/topic.php?id=7&page=2#post-9": "topic:7", "/topic/7/page/2": "topic:7",
  };
  for (const [path, want] of Object.entries(cases)) assert.deepEqual(hits(path), [want], path);
  for (const path of ["/forums/topic/tea/", "/shop/?p=x", "/forums/forum/12-things/"]) assert.deepEqual(hits(path), [], path);
});

test("bbPress: a topic opens at its old title, also on later pages", async () => {
  const shell = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const env = makeEnv({ CAPTCHA: "off", ASSETS: { fetch: async () => new Response(shell, { headers: { "Content-Type": "text/html; charset=utf-8" } }) } });
  const authorId = seedUser(env, { username: "slug", role: "admin" });
  const [topic, other] = ["one", "two"].map((body) => seedPost(env, { authorId, body }));
  const db = env.FORUM_DB.database;
  // The migration that lets import_jobs hold this source comes apart from this.
  db.exec("PRAGMA ignore_check_constraints = ON");
  const job = Number(db.prepare("INSERT INTO import_jobs (source, status, created_at, updated_at) VALUES ('bbpress', 'done', 0, 0) RETURNING id").get().id);
  const add = db.prepare("INSERT INTO import_topics (job_id, source_topic_id, root_post_id) VALUES (?, ?, ?)");
  for (const [id, root] of [["path:forums/topic/tea-café", topic], ["path:forums/topic/2026", topic], ["2026", other]]) add.run(job, id, root);
  for (const path of ["/forums/topic/tea-caf%C3%A9/", "/forums/topic/tea-caf%C3%A9/page/2/", "/blog/forums/topic/tea-caf%C3%A9/?view=all", "/forums/topic/tea-caf%C3%A9/feed/", "/forums/topic/2026/"]) {
    const response = await call(env, path);
    assert.deepEqual([response.status, response.headers.get("Location")], [301, `/posts/${topic}`], path);
  }
  assert.notEqual((await call(env, "/forums/topic/unknown/")).status, 301);
});

test("bbPress and Vanilla: a hostile post takes no longer than its length", { timeout: 120_000 }, () => {
  const codes = new CustomCodes();
  const n = 60_000;
  // Processor time, so other work on the machine doesn't count.
  const spent = (since) => Math.round(process.cpuUsage(since).user / 1000);
  for (const piece of ["<", "[b ", "[img", " ", "\n", " \n", "<!-- wp:", "<!--", "[hide]", "[/hide]", "<ul><li>", "</b>", "[quote=", "<a href='", "src=", '<div class="QuoteAuthor">', "[url]", "- "]) {
    for (const text of [piece.repeat(n / piece.length), `<blockquote><div class="QuoteAuthor">a${piece.repeat(n / piece.length)}b</div></blockquote>`]) {
      const from = process.cpuUsage();
      convertBbpressText(text, { base: BASE, codes, bbcode: true });
      convertVanillaText(text, "Html", { base: BASE, codes });
      convertVanillaText(text, "BBCode", { base: BASE, codes });
      convertVanillaText(JSON.stringify([{ insert: text }]), "Rich", { base: BASE, codes });
      assert.ok(spent(from) < 3000, `${JSON.stringify(piece)} took ${spent(from)} ms`);
    }
  }
});

test("bbPress: a 50 MB backup streams", { timeout: 120_000 }, async () => {
  const words = "tea and biscuits ".repeat(60);
  const TOPICS = 200;
  const REPLIES = 50_000;
  const { wp_posts, ...rest } = forum();
  const columns = Object.keys(wp_posts[0]);
  const small = dump(rest);
  const head = dump({ wp_posts: [wp(10, "forum", 0, { post_title: "House" }), ...Array.from({ length: TOPICS }, (_, i) => wp(100 + i, "topic", 10, { post_title: `T${i}` }))] });
  const line = (id) => `(${columns.map((name) => ({ ID: id, post_author: 2, post_parent: 100 + (id % TOPICS), post_content: `'${words}${id}'`, post_type: "'reply'", post_status: "'publish'", post_date_gmt: `'${when(1)}'` }[name] ?? "''")).join(",")})`;
  const chunks = function* () {
    yield small;
    yield head;
    for (let from = 1000; from < 1000 + REPLIES; from += 100) yield `INSERT INTO \`wp_posts\` VALUES ${Array.from({ length: 100 }, (_, i) => line(from + i)).join(",")};\n`;
  };
  const { posts, megabytes, bytes } = await streamed(readBbpress, chunks);
  assert.ok(bytes / 2 > 50e6, `${bytes / 2} bytes`);
  assert.equal(posts, TOPICS + REPLIES);
  assert.ok(megabytes < 30, `${megabytes} MB`);
});

test("bbPress: what old addresses need: board paths, member addresses, page length, the empty reply's place", async () => {
  const r = await read(forum({ wp_options: [...OPTIONS, option("_bbp_replies_per_page", "7")] }));
  assert.deepEqual(r.places.map((p) => p.slugs), [["forums/forum/name-10/name-11", "?forum=name-10/name-11", "?forum=name-11"], undefined]);
  assert.equal(r.members.find((m) => m.sourceId === "2").handle, "ada");
  assert.deepEqual(r.batches.flatMap((b) => b.holes ?? []), [{ topic: "20", sourceId: "27", createdAt: Date.parse(`${when(27).replace(" ", "T")}Z`) / 1000 }]);
  assert.equal(r.batches.find((b) => b.perPage)?.perPage, 7);
  const plain = await read(forum({ wp_options: OPTIONS.map((o) => (o.option_name === "permalink_structure" ? option(o.option_name, "") : o)) }));
  assert.deepEqual(plain.places[0].slugs, ["?forum=name-10/name-11", "?forum=name-11"]);
  const old = await read({ ...V1, bb_meta: [...V1.bb_meta, { object_type: "bb_option", object_id: 0, meta_key: "page_topics", meta_value: "12" }] });
  assert.deepEqual([old.members.find((m) => m.sourceId === "1").handle, old.batches.find((b) => b.perPage)?.perPage, old.places[0].slugs], ["ada", 12, ["forum/kitchen"]]);
});

const HASH = "$P$Bfaketest.fake.test.fake.test.f";
const roles = (user_id, key, ...names) => ({ user_id, meta_key: key, meta_value: `a:${names.length}:{${names.map((name) => `s:${name.length}:"${name}";b:1;`).join("")}}` });

test("bbPress: blocked members and spammers don't sign in with their old password", async () => {
  const people = [["ann"], ["blocked"], ["blocked elsewhere"], ["spammer", { spam: 1 }], ["deleted", { deleted: 1 }], ["status spam", { user_status: 1 }], ["waiting", { user_status: 2 }]]
    .map(([name, more], i) => user(50 + i, name, { user_pass: HASH, user_status: 0, spam: 0, deleted: 0, ...more }));
  const usermeta = [roles(50, "wp_capabilities", "subscriber", "bbp_participant"), roles(51, "wp_capabilities", "subscriber", "bbp_blocked"), roles(52, "wp_2_capabilities", "bbp_blocked")];
  const tables = (plugins, more = {}) => forum({
    wp_options: OPTIONS.map((o) => (o.option_name === "active_plugins" ? option("active_plugins", php(plugins)) : o)),
    wp_posts: [...POSTS, ...people.map((p) => wp(p.ID + 100, "reply", 20, { post_author: p.ID }))], wp_users: people, wp_usermeta: usermeta, ...more,
  });
  const r = await read(tables(PLUGINS));
  assert.deepEqual(canSignIn(r), ["ann", "blocked elsewhere", "status spam", "waiting"], "WordPress alone never looks at user_status");
  assert.ok(people.every((p) => post(r, String(p.ID + 100)) && r.members.some((m) => m.displayName === p.display_name)));
  for (const plugin of ["buddypress/bp-loader.php", "buddyboss-platform/bp-loader.php"]) assert.deepEqual(canSignIn(await read(tables([...PLUGINS, plugin]))), ["ann", "blocked elsewhere"]);
  const bare = await read(tables(PLUGINS, { wp_usermeta: [], wp_users: people.map(({ ID, user_login, user_pass, user_nicename, display_name }) => ({ ID, user_login, user_pass, user_nicename, display_name })) }));
  assert.equal(canSignIn(bare).length, people.length, "nothing about bans, nobody banned");
});

test("bbPress 1.x: blocked members don't sign in with their old password", async () => {
  const people = ["ann", "blocked", "inactive", "broken password"].map((name, i) => user(50 + i, name, { user_pass: i === 3 ? `${HASH}---` : HASH, user_status: 1 }));
  const [reply] = V1.bb_posts.filter((p) => p.post_position !== 1);
  const tables = {
    ...V1, bb_posts: [...V1.bb_posts, ...people.map((p) => ({ ...reply, post_id: 500 + p.ID, poster_id: p.ID, post_status: 0, post_text: "hi", topic_id: 7 }))], bb_users: people,
    bb_usermeta: [roles(50, "bb_capabilities", "member"), roles(51, "bb_capabilities", "blocked"), roles(52, "bb_capabilities", "inactive")],
  };
  const r = await read(tables);
  assert.deepEqual(canSignIn(r), ["ann", "inactive"]);
  assert.ok(people.every((p) => post(r, String(500 + p.ID)) && r.members.some((m) => m.displayName === p.display_name)));
  const { bb_usermeta, ...rest } = tables;
  assert.deepEqual([canSignIn(await read(rest)), bb_usermeta.length], [["ann", "blocked", "inactive"], 3], "no such table, nobody blocked");
});
