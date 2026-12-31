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

// bbPress 2.x (a WordPress plugin) database export -> bundle batches. Same
// two-pass shape as mybb.js:
//   pass 1: users, options, meta, and what every forum, topic and file is
//   pass 2: wp_posts again, topics and replies streamed
// A WordPress backup holds a whole website. Only rows of type "forum",
// "topic" and "reply" are read as such; pages, articles, orders, drafts and
// members who never wrote on the forum don't come, and aren't listed either.
//
// What maps where:
//   forum -> ImportPlace, the forum above it as `category`
//   topic -> the start of a topic, reply -> a reply; ids are the WordPress
//     post ids, which topics and replies share
//   post_status: a topic comes when it is "publish" or "closed", a reply when
//     it is "publish"; private, hidden, pending, spam, trash -> listed
//   post_password -> listed; a forum's own hides all that is in it
//   _bbp_reply_to -> replyToId; _bbp_anonymous_name -> a guest
//   sticky posts: _bbp_super_sticky_topics, and _bbp_sticky_topics per forum
//   files of "GD bbPress Attachments" by that plugin's own visitor rule;
//     no other plugin's files showed under a post -> listed
//   user_pass -> passwordHash (old-passwords.js), but not for a member with the
//     role bbp_blocked on this site (WordPress let them in, bbPress not), with
//     spam 1 or deleted 1 (a network), or with user_status 1 (spammer) or 2 (not
//     activated) where BuddyPress or BuddyBoss ran, or nobody knows what ran.
//     WordPress itself never looks at user_status, so there they keep it.
//   post_name -> the old address, forums/topic/<slug>
// A multisite network has a set of tables per site (wp_2_posts): the site
// with the biggest forum is read, the others are listed.
// Without bbPress 2.x tables the standalone 1.x is tried (bbpress1.js).
//
// Source: https://github.com/bbpress/bbPress (2.7 alpha, a2628ad) src/includes/
// forums/functions.php, topics/functions.php, replies/functions.php, core/
// options.php; https://github.com/WordPress/WordPress; GD bbPress Attachments
// 4 code/class.php and front.php from wordpress.org. All read 2026-12-31. Who may
// sign in, same day:
//   https://github.com/bbpress/bbPress/blob/master/src/includes/core/capabilities.php
//   https://github.com/WordPress/WordPress/blob/master/wp-includes/user.php (wp_authenticate_spam_check)
//   https://github.com/buddypress/buddypress/blob/master/src/bp-members/bp-members-functions.php
import { AddonMarks, fieldHides } from "./addon-marks.js";
import { convertBbpressText } from "./bbpress-markup.js";
import { hasRole, isBbpress1, readBbpress1 } from "./bbpress1.js";
import { attachmentParts, Batcher, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, markupMissing, MemberBook, num, shutOut, siteBase, splitTable, str, TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer } from "./common.js";
import { Encoding } from "./double-encoding.js";
import { flarumTime as utcTime } from "./flarum-markup.js";
import { CustomCodes } from "./hidden-text.js";
import { htmlText } from "./html-tree.js";
import { wordpressPasswordHash } from "./old-passwords.js";
import { unserialize } from "./php-value.js";
import {
  closedBoardItem, ClosedBoards, closedPostItem, listPrivateMessages, needColumns, needPermissionTables, SeenColumns,
} from "./privacy.js";
import { rows } from "./sql-dump.js";

const PASS1 = ["bp_messages_messages", "postmeta", "usermeta", "sitemeta", "options", "blogs", "posts", "users"];
/** A plugin's own table, or a line of postmeta, may keep any post back. */
const ADDONS = { topic: [], post: ["post_id", "reply_id", "topic_id"], known: new Set(["bp_messages_messages", "options", "posts", "users", "usermeta", "sitemeta", "blogs"]) };
/** bbPress' own counters, not a mark on the post itself. */
const OWN_META = /^_bbp_(?:subscription_notification_pending|(?:total_)?(?:topic|reply)_count_hidden)$/;
/** Who may read what stands in these, in every WordPress
 *  (wp-admin/includes/schema.php, https://github.com/WordPress/WordPress, read
 *  2026-12-31). Only a meta_key or meta_value may be NULL there. */
const COLUMNS = {
  have: { postmeta: ["meta_key", "meta_value"] },
  filled: { posts: ["ID", "post_type", "post_status", "post_parent", "post_password"], postmeta: ["post_id"], options: ["option_name", "option_value"] },
};
const NETWORK_COLUMNS = { filled: { blogs: ["blog_id", "deleted", "archived", "spam"] } };
const TOPIC_SHOWS = new Set(["publish", "closed"]);
const NO_FORUM = "0";
const NEWS_NAME = /announce|news|updates/i;
const FILES_PLUGIN = "gd-bbpress-attachments";
/** These sign nobody in whose user_status isn't 0. */
const STATUS_PLUGINS = new Set(["buddypress", "buddyboss-platform"]);
const BLOCKED_ROLE = "bbp_blocked";
const BBCODE_PLUGINS = new Set(["bbpress-bbcode", "bbpress2-bbcode"]);
const OPTIONS = new Set(["active_plugins", "blog_public", "home", "siteurl", "permalink_structure", "gd-bbpress-attachments", "_bbp_super_sticky_topics", "_bbp_root_slug", "_bbp_include_root", "_bbp_topic_slug", "_bbp_forum_slug", "_bbp_replies_per_page"]);

function emptySite() {
  return {
    forums: new Map(), topics: new Map(), replies: 0, orphans: new Set(), files: new Map(), polls: [], options: new Map(), guests: new Map(), replyTo: new Map(),
    closedForums: new Set(), categories: new Set(), sticky: new Set(), fileRules: new Map(), revised: new Set(), unclear: new Set(), forumOf: new Map(), topicOf: new Map(), encoding: new Encoding(),
  };
}

const people = () => ({ users: new Map(), converted: new Set(), blocked: new Set(), spammers: new Set(), marked: new Set(), networkPlugins: null, isNetwork: false, shutSites: new Set(), messages: 0 });

function listIds(value) {
  const list = unserialize(str(value));
  return list instanceof Map ? [...list.values()].map(str) : [];
}

function collectPost(site, row) {
  const type = str(row.post_type);
  const id = str(row.ID);
  const parentId = str(row.post_parent);
  if (type === "forum") {
    site.encoding.see(str(row.post_title));
    site.forums.set(id, { id, name: str(row.post_title), slug: str(row.post_name), parentId, open: str(row.post_status) === "publish" && str(row.post_password) === "" });
  } else if (type === "topic") {
    site.encoding.see(str(row.post_title));
    if (parentId === "0" || parentId === "") site.orphans.add(id);
    const status = str(row.post_status);
    site.topics.set(id, { id, title: str(row.post_title), forumId: parentId, slug: str(row.post_name), locked: status === "closed", hidden: !TOPIC_SHOWS.has(status) || str(row.post_password) !== "" });
  } else if (type === "reply") {
    site.replies += 1;
    if (parentId === "0" || parentId === "") site.orphans.add(id);
  } else if (type === "attachment" && parentId !== "0" && parentId !== "") {
    const url = str(row.guid);
    site.files.set(parentId, [...(site.files.get(parentId) ?? []), { id, filename: fileName(url) || str(row.post_title), size: 0, mime: str(row.post_mime_type), url }]);
  } else if (/poll/i.test(type) && str(row.post_status) === "publish") site.polls.push({ topicId: parentId, question: str(row.post_title) });
}

const fileName = (url) => url.split(/[?#]/)[0].split("/").pop();

function collectMeta(site, row) {
  const id = str(row.post_id);
  const value = str(row.meta_value);
  // A line without its name, or "private" without a yes or no.
  if (row.meta_key === null || (row.meta_value === null && fieldHides(str(row.meta_key), "1"))) site.unclear.add(id);
  switch (str(row.meta_key)) {
    case "_bbp_anonymous_name": return void site.guests.set(id, value);
    case "_bbp_reply_to": if (/^[1-9]\d*$/.test(value)) site.replyTo.set(id, value); return;
    case "_bbp_status": if (value === "closed") site.closedForums.add(id); return;
    case "_bbp_forum_type": if (value === "category") site.categories.add(id); return;
    case "_bbp_sticky_topics": return void listIds(value).forEach((topic) => site.sticky.add(topic));
    case "_gdbbatt_settings": return void site.fileRules.set(id, unserialize(value));
    case "_bbp_revision_log": return void site.revised.add(id);
    default:
  }
}

function collectUser(book, suffix, row) {
  if (suffix === "usermeta") {
    // Brought over from yet another forum, and never signed in since: what
    // stands in user_pass is nobody's password.
    if (str(row.meta_key) === "_bbp_password" && str(row.meta_value) !== "") book.converted.add(str(row.user_id));
    if (str(row.meta_key).endsWith("capabilities") && hasRole(row.meta_value, BLOCKED_ROLE)) book.blocked.add(`${str(row.meta_key)}:${str(row.user_id)}`);
    return;
  }
  if (row.user_login === undefined) return;
  const login = str(row.user_login);
  const nice = str(row.user_nicename);
  // Shops make people's e-mail address their name. That stays private.
  const [name, username] = [str(row.display_name) || login, login].map((n) => (n.includes("@") && n.includes(".") ? nice || "member" : n));
  const joinedAt = utcTime(str(row.user_registered));
  const passwordHash = wordpressPasswordHash(row.user_pass);
  if (num(row.spam) === 1 || num(row.deleted) === 1) book.spammers.add(str(row.ID));
  if ([1, 2].includes(num(row.user_status))) book.marked.add(str(row.ID));
  book.users.set(str(row.ID), { sourceId: str(row.ID), displayName: name, sourceUsername: username, ...(nice ? { handle: nice } : {}), ...(joinedAt > 0 ? { joinedAt } : {}), ...(passwordHash ? { passwordHash } : {}) });
}

/** "wp_2_" of "wp_2_posts" or a plugin's "wp_2_likes"; "" for the main site. */
const subsite = (table) => /^.*?_\d+_/.exec(table)?.[0] ?? "";

async function firstPass(reopen) {
  const tables = new Map();
  const sites = new Map();
  const seen = new SeenColumns();
  const books = new Map();
  const nets = new Map();
  const at = (map, key, make) => {
    if (!map.has(key)) map.set(key, make());
    return map.get(key);
  };
  const net = (table) => at(nets, subsite(table), () => new AddonMarks(ADDONS));
  const whereIs = (table) => splitTable(table, PASS1);
  const want = (t) => whereIs(t) !== null || net(t).wants(t);
  const onCreateTable = (t, columns) => {
    tables.set(t, columns);
    net(t).create(t, columns);
  };
  for await (const { table, row } of rows(reopen(), want, { onCreateTable, onColumns: seen.hear })) {
    if (!tables.has(table)) tables.set(table, Object.keys(row));
    if (!OWN_META.test(str(row.meta_key))) net(table).add(table, row);
    const where = whereIs(table);
    if (!where) continue;
    const { prefix, suffix } = where;
    if (suffix === "posts") {
      if (row.post_type !== undefined) collectPost(at(sites, prefix, emptySite), row);
    } else if (suffix === "postmeta") collectMeta(at(sites, prefix, emptySite), row);
    else if (suffix === "options") {
      if (OPTIONS.has(str(row.option_name))) at(sites, prefix, emptySite).options.set(str(row.option_name), str(row.option_value));
    } else if (suffix === "sitemeta") {
      if (str(row.meta_key) === "active_sitewide_plugins") at(books, prefix, people).networkPlugins = str(row.meta_value);
    } else if (suffix === "blogs") {
      const network = at(books, prefix, people);
      network.isNetwork = true;
      if ([row.deleted, row.archived, row.spam].some((flag) => num(flag) !== 0)) network.shutSites.add(str(row.blog_id));
    } else if (suffix === "bp_messages_messages") at(books, prefix, people).messages += 1;
    else collectUser(at(books, prefix, people), suffix, row);
  }
  return { tables, sites, books, nets, seen };
}

const sizeOf = (site) => site.topics.size + site.replies;

/** The site to read: the owner's choice, else the one with the most posts. */
function pickSite({ tables, sites, seen }, given) {
  const forums = [...sites].filter(([, site]) => site.forums.size + sizeOf(site) > 0).sort((a, b) => sizeOf(b[1]) - sizeOf(a[1]) || (a[0] < b[0] ? -1 : 1));
  const prefix = given ?? forums[0]?.[0];
  if (prefix === undefined || !tables.has(`${prefix}posts`)) {
    throw new Error("This backup has no bbPress forum in it: no WordPress posts of the types forum, topic or reply. Is it the right file?");
  }
  needPermissionTables(new Set(tables.keys()), prefix, ["postmeta", "options"], "WordPress");
  needColumns(seen, prefix, COLUMNS, "WordPress");
  needColumns(seen, prefix.replace(/\d+_$/, ""), NETWORK_COLUMNS, "WordPress");
  return { prefix, others: forums.filter(([name]) => name !== prefix) };
}

/** Which plugins were on, or null when the backup doesn't say: a network
 *  keeps the ones for all its sites in another table. */
export function wordpressPlugins(active, network, isNetwork = false) {
  if (isNetwork && network === null) return null;
  const own = unserialize(active ?? "");
  const wide = network === null || network === "" ? new Map() : unserialize(network);
  if (!(own instanceof Map) || !(wide instanceof Map)) return null;
  const files = [...own.values(), ...wide.keys()].map(str).filter(Boolean);
  return [...new Set(files.map((file) => file.split("/")[0].toLowerCase()))].map((id) => ({ id, name: id }));
}

class Places {
  sent = new Map();
  site;
  closed;
  constructor(site, wholeSiteClosed, marked) {
    this.site = site;
    // A forum in a private forum is private too, whatever it says itself.
    this.closed = new ClosedBoards(site.forums, (id) => !wholeSiteClosed && site.forums.get(id)?.open === true && !marked.has(id));
    this.wholeSiteClosed = wholeSiteClosed;
    this.folder = folderOf(site, "_bbp_forum_slug", "forum");
  }

  isClosed(id) {
    return id === NO_FORUM ? this.wholeSiteClosed : this.closed.has(id);
  }

  name(id) {
    if (id === NO_FORUM) return "General";
    return htmlText(this.site.encoding.mend(this.site.forums.get(id)?.name ?? "")).trim() || `Forum ${id}`;
  }

  /** Closed itself, or in a forum that is (bbp_is_forum_closed). */
  isLocked(id) {
    const seen = new Set();
    for (let at = id; this.site.forums.has(at) && !seen.has(at); at = this.site.forums.get(at).parentId) {
      if (this.site.closedForums.has(at)) return true;
      seen.add(at);
    }
    return false;
  }

  /** Its words, from the outermost forum in. */
  words(id) {
    const words = [];
    const seen = new Set();
    for (let at = id; this.site.forums.has(at) && !seen.has(at); at = this.site.forums.get(at).parentId) {
      seen.add(at);
      words.unshift(decodedSlug(this.site.forums.get(at).slug));
    }
    return words.length && words.every(Boolean) ? words : null;
  }

  /** Its addresses: forums/forum/parent/child, and without pretty links ?forum=parent/child. */
  slugs(id) {
    const words = this.words(id);
    if (!words) return [];
    const pretty = this.folder === null ? [] : [[this.folder, ...words].filter(Boolean).join("/")];
    return [...new Set([...pretty, `?forum=${words.join("/")}`, `?forum=${words.at(-1)}`])];
  }

  all(out) {
    for (const { id } of this.site.forums.values()) {
      if (this.isClosed(id)) out.missing(closedBoardItem(id, this.name(id)));
      else if (!this.site.categories.has(id)) this.use(id, out);
    }
  }

  use(id, out) {
    const known = this.sent.get(id);
    if (known) return known;
    const parentId = this.site.forums.get(id)?.parentId ?? NO_FORUM;
    const name = this.name(id);
    const slugs = this.slugs(id);
    const place = {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
      ...(this.site.forums.has(parentId) && !this.isClosed(parentId) ? { category: this.name(parentId) } : {}),
      ...(slugs.length ? { slugs } : {}),
    };
    this.sent.set(id, place);
    out.place(place);
    return place;
  }
}

/** Topics and replies that lost their parent keep its id in their meta. */
async function findParents(reopen, prefix, site) {
  if (site.orphans.size === 0) return;
  for await (const { row } of rows(reopen(), new Set([`${prefix}postmeta`]))) {
    const id = str(row.post_id);
    if (!site.orphans.has(id)) continue;
    if (str(row.meta_key) === "_bbp_forum_id") site.forumOf.set(id, str(row.meta_value));
    if (str(row.meta_key) === "_bbp_topic_id") site.topicOf.set(id, str(row.meta_value));
  }
}

/** GD bbPress Attachments keeps files from visitors unless told otherwise. */
function filesShown(site, plugins, forumId) {
  if (!plugins?.some(({ id }) => id === FILES_PLUGIN)) return false;
  const own = site.fileRules.get(forumId);
  const rule = own instanceof Map && num(own.get("to_override")) === 1 ? own : unserialize(site.options.get("gd-bbpress-attachments") ?? "");
  return rule instanceof Map && rule.has("hide_from_visitors") && num(rule.get("hide_from_visitors")) !== 1;
}

/** "forums/topic/" by default; both words can be changed or left out. */
function folderOf({ options }, setting, usual) {
  if ((options.get("permalink_structure") ?? "") === "") return null;
  const root = options.get("_bbp_include_root") === "0" || options.get("_bbp_include_root") === "" ? "" : options.get("_bbp_root_slug") || "forums";
  return [root, options.get(setting) || usual].map((part) => part.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");
}

function decodedSlug(slug) {
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

/** Stream a WordPress export's bbPress forum as bundle batches. */
export async function* readBbpress(reopen, options = {}) {
  const found = await firstPass(reopen);
  if (![...found.sites.values()].some((site) => site.forums.size + sizeOf(site) > 0) && isBbpress1(found.tables)) {
    yield* readBbpress1(reopen, options);
    return;
  }
  const { prefix, others } = pickSite(found, options.prefix);
  const site = found.sites.get(prefix) ?? emptySite();
  // One set of users for the whole network, under the main site's prefix.
  const book = found.books.get(prefix)?.users.size ? found.books.get(prefix) : found.books.get(prefix.replace(/\d+_$/, "")) ?? people();
  if (!site.options.has("home") && !site.options.has("active_plugins")) throw new Error("This backup's WordPress options table is empty, so nobody can tell which plugins ran. Export the whole database, structure and data, and try again.");
  const number = /(\d+)_$/.exec(prefix)?.[1];
  const isNetwork = book.isNetwork || (number !== undefined && !found.books.get(prefix)?.users.size);
  const plugins = wordpressPlugins(site.options.get("active_plugins"), book.networkPlugins, isNetwork);
  options.onAddons?.(plugins);
  await findParents(reopen, prefix, site);

  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  out.perPage(site.options.get("_bbp_replies_per_page"));
  const members = new MemberBook();
  const { encoding } = site;
  for (const m of book.users.values()) encoding.see(m.displayName);
  const statusCounts = plugins === null || plugins.some(({ id }) => STATUS_PLUGINS.has(id));
  const isOut = (id) => book.converted.has(id) || book.blocked.has(`${prefix}capabilities:${id}`) || book.spammers.has(id) || (statusCounts && book.marked.has(id));
  for (const m of book.users.values()) {
    const known = { ...m, displayName: htmlText(encoding.mend(m.displayName)), sourceUsername: encoding.mend(m.sourceUsername) };
    members.add(isOut(m.sourceId) ? shutOut(known) : known);
  }
  const marked = new Set([...(found.nets.get(subsite(`${prefix}posts`))?.marked("post", prefix) ?? []), ...site.unclear]);
  // Below 0 a network's site was for its members or staff only.
  const shut = num(site.options.get("blog_public") ?? 1) < 0 || (book.isNetwork && book.shutSites.has(number ?? "1"));
  const places = new Places(site, shut, marked);
  places.all(out);
  listPrivateMessages(book.messages, out);
  for (const [name, other] of others) out.missing({ kind: "other", reason: "unsupported", sourceId: `site:${name}`, detail: `another site's forum in this backup: ${sizeOf(other)} posts` });
  const bbcode = plugins?.some(({ id }) => BBCODE_PLUGINS.has(id)) === true;
  const codes = new CustomCodes();
  // That plugin's [user]text[/user] is for members, its [guest] for visitors.
  if (bbcode) {
    codes.set("user", "nothing");
    codes.showAlways(["guest"]);
  }
  const base = siteBase(options.oldSiteUrl) ?? siteBase(site.options.get("home")) ?? siteBase(site.options.get("siteurl"));
  const ctx = {
    site, members, places, marked, plugins, out, orderer: new TopicOrderer(), folder: folderOf(site, "_bbp_topic_slug", "topic"), text: { base, codes, bbcode },
    pinned: new Set([...site.sticky, ...listIds(site.options.get("_bbp_super_sticky_topics"))]),
  };
  emitPolls(ctx);

  for await (const { row } of rows(reopen(), new Set([`${prefix}posts`]))) {
    const type = str(row.post_type);
    if (type !== "topic" && type !== "reply") continue;
    convertPost(row, type === "topic", ctx).forEach((post) => out.post(post));
    const full = out.take();
    if (full) yield full;
  }
  ctx.orderer.finish((id) => {
    const topic = site.topics.get(id);
    return { title: titleOf(topic, ctx), extras: startExtras(topic, ctx) };
  }).forEach((post) => out.post(post));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

const forumOf = (topic, { site }) => (topic.forumId !== "" && topic.forumId !== "0" ? topic.forumId : site.forumOf.get(topic.id) || NO_FORUM);
const titleOf = (topic, { site }) => htmlText(site.encoding.mend(topic.title));

function startExtras(topic, ctx) {
  const path = ctx.folder !== null && topic.slug !== "" ? `path:${ctx.folder}/${decodedSlug(topic.slug)}` : "";
  // WordPress answers the bare name too, /?topic=<slug>.
  const names = topic.slug !== "" ? [path, `path:?topic=${decodedSlug(topic.slug)}`].filter(Boolean) : [];
  return {
    ...(names.length > 0 ? { sourceTopicAliases: names } : {}),
    ...(ctx.pinned.has(topic.id) ? { pinned: true } : {}),
    ...(topic.locked || ctx.places.isLocked(forumOf(topic, ctx)) ? { locked: true } : {}),
  };
}

function emitPolls(ctx) {
  for (const { topicId, question } of ctx.site.polls) {
    const topic = ctx.site.topics.get(topicId);
    if (!topic) continue;
    const forumId = forumOf(topic, ctx);
    const kept = topic.hidden || ctx.marked.has(topicId) || ctx.places.isClosed(forumId);
    ctx.out.missing({ kind: "other", reason: kept ? "private_place" : "poll", sourceId: topicId, detail: kept ? "poll" : ctx.site.encoding.mend(question).slice(0, 200) });
  }
}

function convertPost(row, isStart, ctx) {
  const { site, places, out } = ctx;
  const id = str(row.ID);
  const parentId = str(row.post_parent);
  const topicId = isStart ? id : parentId !== "" && parentId !== "0" ? parentId : site.topicOf.get(id) ?? "";
  const topic = site.topics.get(topicId);
  if (!topic) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: id, detail: TOPIC_GONE_DETAIL });
    return [];
  }
  const forumId = forumOf(topic, ctx);
  if (places.isClosed(forumId)) {
    out.missing(closedPostItem(id, places.name(forumId)));
    return [];
  }
  const place = places.use(forumId, out);
  const topicHidden = topic.hidden || ctx.marked.has(topicId);
  if (topicHidden || ctx.marked.has(id) || (!isStart && (str(row.post_status) !== "publish" || str(row.post_password) !== ""))) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: id, place: place.name, detail: topicHidden && !isStart ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return [];
  }
  const rendered = convertBbpressText(site.encoding.mend(str(row.post_content)), ctx.text);
  const attached = site.files.get(id) ?? [];
  const shown = filesShown(site, ctx.plugins, forumId);
  const inText = new Set(rendered.files.map((file) => file.url));
  const { images, missing } = attachmentParts([...rendered.files, ...(shown ? attached.filter((file) => !inText.has(file.url)) : [])], id, place.name, rendered.hiddenFiles);
  missing.push(...(shown ? [] : attached).filter((file) => !inText.has(file.url)).map((file) => ({ kind: "file", reason: "unsupported", sourceId: id, place: place.name, detail: `${file.filename} (${HIDDEN_DETAIL})` })));
  [...missing, ...markupMissing(rendered, id, place.name)].forEach((item) => out.missing(item));
  const createdAt = utcTime(str(row.post_date_gmt)) ?? utcTime(str(row.post_date)) ?? 0;
  if (rendered.text === "" && images.length === 0 && !isStart) {
    out.missing({ kind: "post", reason: "empty_message", sourceId: id, place: place.name });
    out.hole(topicId, id, createdAt);
    return [];
  }
  const changedAt = utcTime(str(row.post_modified_gmt)) ?? 0;
  // Closing a topic counts as a change too, and says nothing about its text.
  const editedAt = changedAt > createdAt && (site.revised.has(id) || str(row.post_status) !== "closed") ? changedAt : 0;
  const replyToId = isStart ? undefined : site.replyTo.get(id);
  const post = {
    sourceId: id,
    placeId: place.sourceId,
    authorId: authorOf(row, ctx),
    createdAt,
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/?post_type=${isStart ? "topic" : "reply"}&p=${id}`],
    ...(editedAt > 0 ? { editedAt } : {}),
    ...(replyToId !== undefined && replyToId !== topicId && replyToId !== id ? { replyToId } : {}),
  };
  return ctx.orderer.add(topicId, topicId, post, titleOf(topic, ctx), startExtras(topic, ctx));
}

function authorOf(row, { site, members, out }) {
  const author = str(row.post_author);
  if (author !== "" && author !== "0") return members.use(author, "", out);
  const name = htmlText(site.encoding.mend(site.guests.get(str(row.ID)) ?? ""));
  return members.use(guestId(name), name || "Guest", out);
}
