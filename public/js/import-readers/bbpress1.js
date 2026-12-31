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

// bbPress 1.x (and 0.9), the forum program of its own from before the
// WordPress plugin, -> bundle batches. bbpress.js hands over when a backup has
// these tables instead of the plugin's.
//
//   bb_forums, bb_topics, bb_posts, bb_users; bb_meta for settings
//   topic_status and post_status: 0 shows, 1 is deleted, 2 is spam
//   topic_sticky 1 (its forum) or 2 (everywhere) -> pinned; topic_open 0 -> locked
//   the post at post_position 1, else the earliest one -> the topic's start
// Every forum was public; private ones were a plugin's work, so an unknown
// plugin stops the import, as elsewhere. Members can stand in wp_users when
// the forum shared them with a WordPress site.
//
// No password comes for a member with the role "blocked" (bb_usermeta), who
// couldn't do or read anything, or with "---" in the hash: that is how bbPress
// broke the password of somebody it blocked. "Inactive" members and those with user_status 1 (never
// signed in yet) could sign in, so they keep it:
//   https://github.com/bbpress/bbPress/blob/1.2/bb-includes/functions.bb-capabilities.php
//   https://github.com/bbpress/bbPress/blob/1.2/bb-includes/functions.bb-pluggable.php
//
// Source: https://github.com/bbpress/bbPress, tag 1.2: bb-includes/
// functions.bb-topics.php, functions.bb-posts.php, functions.bb-template.php,
// defaults.bb-filters.php and bb-admin/includes/defaults.bb-schema.php, read
// 2026-12-31.
import { AddonMarks, hideMarked } from "./addon-marks.js";
import { convertBbpressText } from "./bbpress-markup.js";
import { Batcher, DEFAULT_BATCH_SIZE, attachmentParts, guestId, HIDDEN_DETAIL, markupMissing, MemberBook, num, pickPrefix, shutOut, siteBase, splitTable, str, TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer } from "./common.js";
import { Encoding } from "./double-encoding.js";
import { flarumTime as utcTime } from "./flarum-markup.js";
import { CustomCodes } from "./hidden-text.js";
import { htmlText } from "./html-tree.js";
import { wordpressPasswordHash } from "./old-passwords.js";
import { unserialize } from "./php-value.js";
import { columnsNeeded, needColumns, needPermissionTables, SeenColumns } from "./privacy.js";
import { rows } from "./sql-dump.js";

const PASS1 = ["usermeta", "forums", "topics", "users", "meta"];
const CORE = ["topics", "posts", "forums"];
const ADDONS = { topic: ["topic_id"], post: ["post_id"], known: new Set([...PASS1, ...CORE, "term_relationships"]) };
/** Who may read what stands in these (bb-admin/includes/defaults.bb-schema.php). */
const COLUMNS = { filled: { topics: ["topic_id", "forum_id", "topic_status"], meta: ["object_type"] } };
const POST_COLUMNS = { filled: { posts: ["post_id", "topic_id", "post_status"] } };
/** What blocking somebody put behind their password's hash. */
const BROKEN = "---";
const NEWS_NAME = /announce|news|updates/i;

/** a:1:{s:11:"bbp_blocked";b:1;} */
export function hasRole(capabilities, role) {
  if (!str(capabilities).includes(role)) return false;
  const roles = unserialize(str(capabilities));
  return roles instanceof Map && Boolean(roles.get(role));
}

export const isBbpress1 = (tables) => [...tables].some(([name, columns]) => name.endsWith("topics") && ["topic_id", "topic_open", "topic_status", "topic_poster"].every((column) => columns.includes(column)));

function collect(c, suffix, row) {
  if (suffix === "topics") {
    c.encoding.see(str(row.topic_title));
    c.topics.set(str(row.topic_id), {
      id: str(row.topic_id), title: str(row.topic_title), slug: str(row.topic_slug), forumId: str(row.forum_id), firstPostId: "",
      hidden: num(row.topic_status) !== 0, pinned: num(row.topic_sticky) > 0, locked: str(row.topic_open) === "0",
    });
  } else if (suffix === "forums") {
    c.encoding.see(str(row.forum_name));
    c.forums.set(str(row.forum_id), { id: str(row.forum_id), name: str(row.forum_name), parentId: str(row.forum_parent), slug: str(row.forum_slug) });
  } else if (suffix === "meta") {
    const type = str(row.object_type);
    if (type === "bb_option") c.options.set(str(row.meta_key), str(row.meta_value));
    if (type === "bb_post" && str(row.meta_key) === "post_author") c.guests.set(str(row.object_id), str(row.meta_value));
  }
}

async function firstPass(reopen, options) {
  const tables = new Set();
  const buckets = new Map();
  const users = new Map();
  // "bb_capabilities:12": who was blocked, on which forum.
  const blocked = new Set();
  const seen = new SeenColumns();
  const marks = new AddonMarks(ADDONS);
  const want = (t) => splitTable(t, PASS1) !== null || t.endsWith("posts") || marks.wants(t);
  const onCreateTable = (t, columns) => {
    tables.add(t);
    marks.create(t, columns);
  };
  const at = (prefix) => {
    if (!buckets.has(prefix)) buckets.set(prefix, { forums: new Map(), topics: new Map(), options: new Map(), guests: new Map(), encoding: new Encoding(), starts: new Map() });
    return buckets.get(prefix);
  };
  for await (const { table, row } of rows(reopen(), want, { onCreateTable, onColumns: seen.hear })) {
    tables.add(table);
    marks.add(table, row);
    const where = splitTable(table, PASS1);
    if (where?.suffix === "users") {
      if (row.user_login !== undefined) users.set(where.prefix, [...(users.get(where.prefix) ?? []), row]);
    } else if (where?.suffix === "usermeta") {
      if (hasRole(row.meta_value, "blocked")) blocked.add(`${str(row.meta_key)}:${str(row.user_id)}`);
    } else if (where) collect(at(where.prefix), where.suffix, row);
    else if (table.endsWith("posts") && row.post_position !== undefined && num(row.post_position) === 1) {
      at(table.slice(0, -"posts".length)).starts.set(str(row.topic_id), str(row.post_id));
    }
  }
  const prefix = pickPrefix(tables, CORE, "bb_", "bbPress 1.x", options.prefix);
  needPermissionTables(tables, prefix, ["meta"], "bbPress 1.x");
  needColumns(seen, prefix, COLUMNS, "bbPress 1.x");
  const data = at(prefix);
  for (const topic of data.topics.values()) topic.firstPostId = data.starts.get(topic.id) ?? "";
  hideMarked(data.topics, marks.marked("topic", prefix));
  return { ...data, prefix, blocked, users: users.get(prefix) ?? users.get("wp_") ?? [...users.values()][0] ?? [], marked: marks.marked("post", prefix) };
}

/** Names look like "core#hello.php" or "user#my-plugin/my-plugin.php". */
function activePlugins(options) {
  const saved = options.get("active_plugins");
  if (saved === undefined) return options.size > 0 ? [] : null;
  const list = unserialize(saved);
  if (!(list instanceof Map)) return null;
  return [...list.values()].map((file) => str(file).replace(/^\w+#/, "").split("/")[0].toLowerCase()).filter(Boolean).map((id) => ({ id, name: id }));
}

function memberOf(row, encoding) {
  const login = str(row.user_login);
  const name = str(row.display_name) || login;
  const nice = str(row.user_nicename) || "member";
  const joinedAt = utcTime(str(row.user_registered));
  const passwordHash = wordpressPasswordHash(row.user_pass);
  return {
    sourceId: str(row.ID), handle: nice, displayName: htmlText(encoding.mend(name.includes("@") ? nice : name)), sourceUsername: login.includes("@") ? nice : login,
    ...(joinedAt > 0 ? { joinedAt } : {}), ...(passwordHash ? { passwordHash } : {}),
  };
}

export async function* readBbpress1(reopen, options = {}) {
  const data = await firstPass(reopen, options);
  options.onAddons?.(activePlugins(data.options));
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  // 30 unless it says otherwise, 2026-12-31: https://github.com/bbpress/bbPress/blob/1.1/bb-includes/functions.bb-meta.php
  out.perPage(data.options.get("page_topics") ?? 30);
  const members = new MemberBook();
  for (const row of data.users) {
    const member = memberOf(row, data.encoding);
    const isOut = data.blocked.has(`${data.prefix}capabilities:${member.sourceId}`) || str(row.user_pass).includes(BROKEN);
    members.add(isOut ? shutOut(member) : member);
  }
  const base = siteBase(options.oldSiteUrl) ?? siteBase(data.options.get("uri"));
  const ctx = { data, members, out, places: new Map(), orderer: new TopicOrderer(), slugs: data.options.get("mod_rewrite") === "slugs", text: { base, codes: new CustomCodes() } };
  for (const id of data.forums.keys()) placeOf(id, ctx);
  for await (const { row } of rows(reopen(), new Set([`${data.prefix}posts`]), { onColumns: columnsNeeded(data.prefix, POST_COLUMNS, "bbPress 1.x") })) {
    convertPost(row, ctx).forEach((post) => out.post(post));
    const full = out.take();
    if (full) yield full;
  }
  ctx.orderer.finish((id) => {
    const topic = data.topics.get(id);
    return { title: titleOf(topic, data), extras: startExtras(topic, ctx) };
  }).forEach((post) => out.post(post));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

function placeOf(id, { data, places, out, slugs }) {
  if (places.has(id)) return places.get(id);
  const nameOf = (forum) => htmlText(data.encoding.mend(forum.name));
  const forum = data.forums.get(id);
  const parent = data.forums.get(forum.parentId);
  const name = nameOf(forum);
  const place = { sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum", ...(parent ? { category: nameOf(parent) } : {}), ...(slugs && forum.slug !== "" ? { slugs: [`forum/${forum.slug}`] } : {}) };
  places.set(id, place);
  out.place(place);
  return place;
}

const titleOf = (topic, data) => htmlText(data.encoding.mend(topic.title));
const startExtras = (topic, { slugs }) => ({
  ...(slugs && topic.slug !== "" ? { sourceTopicAliases: [`path:topic/${topic.slug}`] } : {}),
  ...(topic.pinned ? { pinned: true } : {}), ...(topic.locked ? { locked: true } : {}),
  oldPaths: [`/topic.php?id=${topic.id}`],
});

function convertPost(row, ctx) {
  const { data, out, members } = ctx;
  const id = str(row.post_id);
  const topic = data.topics.get(str(row.topic_id));
  if (!topic) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: id, detail: TOPIC_GONE_DETAIL });
    return [];
  }
  if (!data.forums.has(topic.forumId)) {
    out.missing({ kind: "post", reason: "private_place", sourceId: id, detail: "its forum is missing from the backup" });
    return [];
  }
  const place = placeOf(topic.forumId, ctx);
  const extras = startExtras(topic, ctx);
  const title = titleOf(topic, data);
  if (topic.hidden || num(row.post_status) !== 0 || data.marked.has(id)) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: id, place: place.name, detail: topic.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return id === topic.firstPostId ? ctx.orderer.firstGone(topic.id, title, extras) : [];
  }
  const rendered = convertBbpressText(data.encoding.mend(str(row.post_text)), ctx.text);
  const { images, missing } = attachmentParts(rendered.files, id, place.name, rendered.hiddenFiles);
  [...missing, ...markupMissing(rendered, id, place.name)].forEach((item) => out.missing(item));
  if (rendered.text === "" && images.length === 0 && id !== topic.firstPostId) {
    out.missing({ kind: "post", reason: "empty_message", sourceId: id, place: place.name });
    out.hole(topic.id, id, utcTime(str(row.post_time)) ?? 0);
    return [];
  }
  const poster = str(row.poster_id);
  const guest = htmlText(data.encoding.mend(data.guests.get(id) ?? ""));
  const post = {
    sourceId: id, placeId: place.sourceId,
    authorId: poster === "" || poster === "0" ? members.use(guestId(guest), guest || "Guest", out) : members.use(poster, "", out),
    createdAt: utcTime(str(row.post_time)) ?? 0, body: rendered.text, topicId: null, images, oldPaths: [`/topic.php?id=${topic.id}#post-${id}`],
  };
  return ctx.orderer.add(topic.id, topic.firstPostId, post, title, extras);
}
