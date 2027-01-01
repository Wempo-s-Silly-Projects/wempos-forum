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

// Invision Power Board 2.x and 3.x, Invision Community 4 and 5 backup
// (mysqldump, phpMyAdmin) -> bundle batches. Same two-pass shape as mybb.js:
//   pass 1: groups, permissions, forums, topics, members, attachments, polls
//   pass 2: posts (and archived posts), streamed; each row out as exactly one
//           ImportPost or one MissingItem of kind 'post'
//
// Invision isn't public source. Tables and columns are the ones open
// converters read (all read 2026-12-31):
//   MyBB Merge System, boards/ipb3 and ipb4  https://github.com/mybb/merge-system
//   WoltLab IPB3xExporter, IPB4xExporter     https://github.com/WoltLab/com.woltlab.wcf.exporter
//   Discourse ipboard.rb, ipboard3.rb        https://github.com/discourse/discourse
//   Nitro Porter IpBoard3.php (2.x too)      https://github.com/prosopo/nitro-porter
//   OpenImporter IPB3_4_Importer.php         https://github.com/OpenImporter/openimporter
//
// What maps where:
//   2.x, 3.x  <prefix>forums, topics, posts, members, groups
//   4, 5      forums_forums, forums_topics, forums_posts, core_members, core_groups;
//             a forum's name is in core_sys_lang_words
//   approved other than 1 on a topic, queued other than 0 on a post, or a
//   delete time -> listed, "hidden on old forum".
//   state "link" or "merged" (moved_to "12&3") -> no topic; its address leads
//   to the topic it became.
//   author_id 0 (guest, deleted or anonymous) -> a guest member by post name.
//   polls and private messages -> listed as left out.
// Who could read what: invision-guest.js.
//
// No passwordHash for a member Invision kept out: member_banned 1; temp_ban -1
// or a time still to come (up to 3.x it reads "start:end:..."); a member group
// that may not see the forum (g_view_board 0), as the one for banned members;
// and a new account in "validating" (new_reg 1), which waits for its e-mail or
// an admin. Others there only change an address or lost a password. If a waiting
// member could sign in isn't written down anywhere public, so they count as kept
// out. Read 2026-12-31:
//   https://github.com/EnhancedAthlete/bbPress-Invision-v4-Converter/blob/master/InvisionV4.php (temp_ban)
//   https://community.centminmod.com/threads/502-bad-gateway.14023/page-2 (temp_ban of 3.x)
//   https://github.com/WoltLab/com.woltlab.wcf.exporter IPB3xExporter, IPB4xExporter
//   https://gist.github.com/dotted/2370836 (validating)
//   https://invisioncommunity.com/news/invision-community/8746-40-tables/
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import {
  attachmentParts, Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, isStillOn, markupMissing, MemberBook, num, pickPrefix, siteBase, splitTable, str, TOPIC_GONE_DETAIL,
  TOPIC_HIDDEN_DETAIL, TopicOrderer,
} from "./common.js";
import { INVISION_PERMISSION_TABLES, invisionColumns, InvisionGuest } from "./invision-guest.js";
import { addInvisionCode, convertInvisionText, invisionCodes } from "./invision-markup.js";
import { guessCharset, LegacyText } from "./legacy-text.js";
import { decodeEntities } from "./markup.js";
import {
  closedBoardItem, ClosedBoards, closedPostItem, columnsNeeded, isKept, isShown, listPrivateMessages, needColumns, needPermissionTables, SeenColumns,
} from "./privacy.js";
import { rows } from "./sql-dump.js";

export const INVISION_DEFAULT_PREFIX = "ibf_";
export const MOVED_DETAIL = "link to a moved topic";

/** What every table is called, before and since 4.0. */
const OLD = { posts: "posts", topics: "topics", members: "members", forums: "forums", groups: "groups" };
const NEW = { posts: "forums_posts", topics: "forums_topics", members: "core_members", forums: "forums_forums", groups: "core_groups" };
const ARCHIVE = "forums_archive_posts";
// Longest first: "core_message_topics" ends in "topics" as well.
const PASS1 = [
  "core_sys_conf_settings", "core_permission_index", "core_attachments_map", "core_sys_lang_words", "core_message_topics", "core_message_posts", "core_applications",
  "core_validating", "members_converge", "permission_index", "core_attachments", "message_topics", "message_posts", "core_sys_lang", "conf_settings", "custom_bbcode", "forums_forums",
  "forums_topics", "message_text", "core_modules", "core_plugins", "core_members", "core_groups", "attachments", "core_hooks", "core_item_redirect", "core_polls", "members", "groups",
  "forums", "topics", "polls", "validating",
];
const OLD_CORE = [OLD.posts, OLD.topics, OLD.forums, OLD.members];
const NEW_CORE = [NEW.posts, NEW.topics, NEW.forums, NEW.members];
const ADDONS = { topic: ["topic_id", "tid"], post: ["pid", "post_id"], known: new Set([...PASS1, OLD.posts, NEW.posts, ARCHIVE]) };
const OWN_COLUMNS = new Set(["approved"]);
const NEWS_NAME = /announce|news|updates/i;
const NAME_WORD = /^forums_forum_(\d+)$/;
const NAME_SAMPLES = 2000;
const IS_LINK = new Set(["link", "merged"]);
const LOCKED = new Set(["closed", "close"]);
const ON_FORUMS = "forums_Forums";

/**
 * Invision's stored password, for sign-in with the old one later.
 *   ipb-md5  2.x (members_converge), 3.x, and members who haven't signed in
 *            since 4.0:  md5(md5(salt) . md5(password))   (MyBB Merge System,
 *            loginconvert.php, check_ipb, for 2 and 3; the same in WoltLab's
 *            Ipb3.class.php, https://github.com/WoltLab/WCF. Their Ipb2 has
 *            md5(md5(password) . salt) instead.) Invision cleaned what was
 *            typed first, so a password with & < > " ' ! $ \ may only match
 *            when those are escaped as HTML: try it both ways.
 *   bcrypt   4.0 to 4.3 with a salt of 22 letters: crypt(password,
 *            "$2a$13$" . salt); 4.4 and 5: password_hash() (same file,
 *            check_ipb4). The hash holds all that's needed.
 */
export function invisionPasswordHash(hash, salt) {
  if (/^\$2[abxy]\$/.test(hash)) return { scheme: "bcrypt", hash };
  if (/^[0-9a-f]{32}$/i.test(hash) && salt !== "") return { scheme: "ipb-md5", hash: hash.toLowerCase(), salt };
  return undefined;
}

function emptyCollected() {
  const settings = new Map();
  const forums = new Map();
  return {
    settings, forums, names: new Map(), topics: new Map(), members: new Map(), waiting: new Set(), converge: new Map(), files: new Map(), fileMap: [], attachments: new Map(),
    polls: new Map(), codes: invisionCodes(), codeRows: [], apps: [], plugins: [], hooks: [], aliases: new Map(), defaultLanguage: undefined,
    guest: new InvisionGuest(settings, forums), privateMessages: 0, markedPosts: new Set(),
  };
}

function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function collectForum(c, row) {
  c.forums.set(str(row.id), {
    id: str(row.id), name: str(row.name), parentId: str(row.parent_id), row: c.guest.forum(row),
    isLink: num(row.redirect_on) === 1, isCategory: row.sub_can_post !== undefined && num(row.sub_can_post) === 0,
  });
}

function collectTopic(c, row) {
  const id = str(row.tid);
  const state = str(row.state);
  const isLink = IS_LINK.has(state);
  const target = /^\d+/.exec(str(row.moved_to))?.[0];
  if (isLink && target !== undefined) push(c.aliases, target, id);
  const poll = str(row.poll_state);
  const first = str(row.topic_firstpost);
  c.topics.set(id, {
    id, forumId: str(row.forum_id), title: str(row.title), firstPostId: first === "0" ? "" : first, pinned: num(row.pinned) === 1, locked: LOCKED.has(state), isLink,
    // 0 waits, -1 is hidden, 2 and up are on their way out.
    hidden: !isShown(row.approved) || isKept(row.tdelete_time) || isKept(row.is_future_entry) || num(row.start_date) * 1000 > Date.now() || saysHidden(row, OWN_COLUMNS),
    seo: str(row.title_seo), archived: num(row.topic_archive_status) !== 0, ...(/^[1-9]\d*$/.test(poll) ? { poll } : {}),
  });
}

function collectAttachment(c, row) {
  const module = str(row.attach_rel_module);
  const id = str(row.attach_id);
  const file = {
    id, filename: str(row.attach_file), size: num(row.attach_filesize), mime: "", key: str(row.attach_security_key),
    hidden: !isShown(row.attach_approved),
  };
  const post = str(row.attach_rel_id ?? row.attach_pid);
  if (post === "") c.files.set(id, file);
  else if (post !== "0" && (module === "" || module === "post")) push(c.attachments, post, file);
}

const COLLECT = {
  forums: collectForum,
  topics: collectTopic,
  attachments: collectAttachment,
  groups: (c, row) => c.guest.addGroup(row),
  permission_index: (c, row) => c.guest.addPermission(row),
  core_modules: (c, row) => c.guest.addModule(row),
  members(c, row) {
    c.members.set(str(row.member_id ?? row.id), {
      name: str(row.name), shown: str(row.members_display_name), joinedAt: num(row.joined), hash: str(row.members_pass_hash), salt: str(row.members_pass_salt),
      isBanned: num(row.member_banned) === 1, tempBan: str(row.temp_ban), groups: [str(row.member_group_id ?? row.mgroup), ...str(row.mgroup_others).split(",").filter(Boolean)],
    });
  },
  validating(c, row) {
    const isNew = row.new_reg === undefined ? num(row.lost_pass) !== 1 && num(row.email_chg) !== 1 : num(row.new_reg) === 1;
    if (isNew) c.waiting.add(str(row.member_id));
  },
  members_converge: (c, row) => c.converge.set(str(row.converge_id), { hash: str(row.converge_pass_hash), salt: str(row.converge_pass_salt) }),
  conf_settings(c, row) {
    const value = str(row.conf_value);
    c.settings.set(str(row.conf_key), value === "" ? str(row.conf_default) : value);
  },
  core_sys_lang: (c, row) => { if (num(row.lang_default) === 1) c.defaultLanguage = str(row.lang_id); },
  core_sys_lang_words(c, row) {
    const forum = NAME_WORD.exec(str(row.word_key))?.[1];
    if (forum !== undefined) push(c.names, forum, { language: str(row.lang_id), text: str(row.word_custom) || str(row.word_default) });
  },
  core_attachments_map: (c, row) => { if (str(row.location_key) === ON_FORUMS && str(row.id2) !== "") c.fileMap.push([str(row.attachment_id), str(row.id2)]); },
  custom_bbcode: (c, row) => c.codeRows.push(row),
  // 2.x and 3.x know a poll by its topic, 4 and 5 by its own number.
  polls: (c, row) => c.polls.set(row.tid === undefined ? str(row.pid) : `topic:${str(row.tid)}`, str(row.poll_question)),
  core_applications: (c, row) => { if (num(row.app_enabled) !== 0) c.apps.push({ id: str(row.app_directory), name: str(row.app_title) || str(row.app_directory) }); },
  core_plugins: (c, row) => { if (num(row.plugin_enabled) !== 0) c.plugins.push({ id: `plugin:${str(row.plugin_name)}`, name: str(row.plugin_name) }); },
  core_hooks: (c, row) => { if (num(row.hook_enabled) !== 0) c.hooks.push({ id: `hook:${str(row.hook_key) || str(row.hook_name)}`, name: str(row.hook_name) || str(row.hook_key) }); },
  // 4.x: merged topics (no public source for this table was found; a backup without it loses nothing).
  core_item_redirect(c, row) {
    if (/^\\?IPS\\forums\\Topic$/.test(str(row.redirect_class))) push(c.aliases, str(row.redirect_new_item_id), str(row.redirect_item_id));
  },
  message_posts: (c) => { c.privateMessages += 1; },
};
const SAME = {
  core_sys_conf_settings: "conf_settings", core_permission_index: "permission_index", core_attachments: "attachments", core_members: "members", core_groups: "groups",
  core_polls: "polls", core_validating: "validating", forums_forums: "forums", forums_topics: "topics", core_message_posts: "message_posts", message_text: "message_posts",
};

function collect(c, suffix, row) {
  COLLECT[SAME[suffix] ?? suffix]?.(c, row);
}

/** 4 and 5 tie a file to a post in a table of its own. */
function tieFiles(data) {
  for (const [file, post] of data.fileMap) {
    const known = data.files.get(file);
    if (known && !data.attachments.get(post)?.includes(known)) push(data.attachments, post, known);
  }
  data.fileMap = [];
  data.files.clear();
}

/** What was switched on, or null: 2.x kept no list of its mods. */
function invisionAddons(data, isNew, has) {
  if (!has("core_applications")) return null;
  const all = [...data.apps, ...(isNew ? data.plugins : data.hooks)];
  return [...new Map(all.map((a) => [a.id, a])).values()];
}

function textFixer(data, isNew) {
  if (isNew) return new LegacyText("");
  const samples = [...data.forums.values()].map((f) => f.name);
  for (const m of data.members.values()) if (samples.push(m.name, m.shown) >= NAME_SAMPLES) break;
  return new LegacyText(guessCharset({ setting: data.settings.get("gb_char_set"), samples }));
}

/** Which tables this dump has: { prefix, names, isNew }. */
function pickTables(tables, given) {
  const isNew = [...tables].some((t) => (given === undefined ? t.endsWith(NEW.posts) : t === given + NEW.posts));
  const prefix = pickPrefix(tables, isNew ? NEW_CORE : OLD_CORE, isNew ? "" : INVISION_DEFAULT_PREFIX, "Invision", given);
  return { prefix, names: isNew ? NEW : OLD, isNew };
}

async function firstPass(reopen, options) {
  const tables = new Set();
  const buckets = new Map();
  const seen = new SeenColumns();
  const marks = new AddonMarks(ADDONS);
  const want = (t) => splitTable(t, PASS1, options.prefix) !== null || marks.wants(t);
  const onCreateTable = (t, columns) => {
    tables.add(t);
    marks.create(t, columns);
  };
  for await (const { table, row } of rows(reopen(), want, { onCreateTable, onColumns: seen.hear })) {
    tables.add(table);
    marks.add(table, row);
    const where = splitTable(table, PASS1, options.prefix);
    if (!where) continue;
    let c = buckets.get(where.prefix);
    if (!c) {
      c = emptyCollected();
      buckets.set(where.prefix, c);
    }
    collect(c, where.suffix, row);
  }
  const { prefix, names, isNew } = pickTables(tables, options.prefix);
  const has = (name) => tables.has(prefix + name);
  // 3.0 brought the permission index; 2.x keeps a forum's in the forum's row.
  const needs = isNew ? INVISION_PERMISSION_TABLES.now : has("permission_index") || has("core_applications") ? INVISION_PERMISSION_TABLES.v3 : INVISION_PERMISSION_TABLES.v2;
  needPermissionTables(tables, prefix, needs, "Invision");
  const data = buckets.get(prefix) ?? emptyCollected();
  if (data.guest.moduleRows.size > 0) needPermissionTables(tables, prefix, ["core_modules"], "Invision");
  const columns = invisionColumns(names, needs, seen.has(prefix + names.topics, "tdelete_time"));
  needColumns(seen, prefix, columns.first, "Invision");
  data.guest.era = needs;
  options.onAddons?.(invisionAddons(data, isNew, has));
  for (const row of data.codeRows) addInvisionCode(data.codes, row);
  tieFiles(data);
  hideMarked(data.topics, marks.marked("topic", prefix));
  data.markedPosts = marks.marked("post", prefix);
  return { prefix, names, isNew, data, postColumns: columns.posts, postTables: [names.posts, ARCHIVE].filter(has) };
}

/** One post, whichever table and version it's from. */
const onePost = (row) => (row.archive_id === undefined ? {
  id: str(row.pid), topicId: str(row.topic_id), authorId: str(row.author_id), author: str(row.author_name), createdAt: num(row.post_date), editedAt: num(row.edit_time),
  body: str(row.post), isFirst: num(row.new_topic) === 1, parent: str(row.post_parent), hidden: isKept(row.queued) || isKept(row.pdelete_time) || saysHidden(row, OWN_COLUMNS),
} : {
  id: str(row.archive_id), topicId: str(row.archive_topic_id), authorId: str(row.archive_author_id), author: str(row.archive_author_name),
  createdAt: num(row.archive_content_date), editedAt: num(row.archive_edit_time), body: str(row.archive_content), isFirst: num(row.archive_is_first) === 1, parent: "",
  hidden: isKept(row.archive_queued) || saysHidden(row, OWN_COLUMNS),
});

class Places {
  sent = new Map();
  closed;
  forums;
  ctx;
  constructor(ctx) {
    this.ctx = ctx;
    this.forums = ctx.data.forums;
    this.closed = new ClosedBoards(this.forums, (id, asParent) => ctx.data.guest.canRead(id, asParent));
  }

  isClosed(id) {
    return this.closed.has(id);
  }

  name(id) {
    const words = this.ctx.data.names.get(id) ?? [];
    const word = words.find((w) => w.language === this.ctx.data.defaultLanguage) ?? words[0];
    return this.ctx.line(word?.text ?? this.forums.get(id)?.name ?? "") || `Forum ${id}`;
  }

  all(out) {
    for (const f of this.forums.values()) {
      if (f.isLink || f.isCategory) continue;
      if (this.isClosed(f.id)) out.missing(closedBoardItem(f.id, this.name(f.id)));
      else this.use(f.id, out);
    }
  }

  use(id, out) {
    const known = this.sent.get(id);
    if (known) return known;
    const name = this.name(id);
    const parent = this.forums.get(this.forums.get(id)?.parentId ?? "");
    const p = {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
      ...(parent && !this.closed.isHidden(parent.id) ? { category: this.name(parent.id) } : {}),
    };
    this.sent.set(id, p);
    out.place(p);
    return p;
  }
}

function topicExtras(t, ctx) {
  const aliases = ctx.data.aliases.get(t.id);
  return {
    ...(aliases ? { sourceTopicAliases: aliases } : {}),
    ...(t.pinned ? { pinned: true } : {}),
    ...(t.locked ? { locked: true } : {}),
    oldPaths: [`/index.php?showtopic=${t.id}`, `/topic/${t.id}-${t.seo}/`],
  };
}

function emitPolls(ctx) {
  for (const t of ctx.data.topics.values()) {
    const question = ctx.data.polls.get(`topic:${t.id}`) ?? (t.poll === undefined ? undefined : ctx.data.polls.get(t.poll));
    if (question === undefined) continue;
    const sourceId = t.firstPostId || `poll:${t.id}`;
    const place = ctx.places.name(t.forumId);
    if (ctx.places.isClosed(t.forumId) || t.hidden) ctx.out.missing({ kind: "other", reason: "private_place", sourceId, place, detail: "poll" });
    else ctx.out.missing({ kind: "other", reason: "poll", sourceId, place, detail: ctx.line(question).slice(0, 200) });
  }
}

/** 0 is no ban, -1 one for good, else when it ends. */
function isSuspended(tempBan, now) {
  const until = tempBan.includes(":") ? num(tempBan.split(":")[1]) : num(tempBan);
  return tempBan.includes(":") || until !== 0 ? isStillOn(until, now) : false;
}

/** Whom Invision let see no more than a visitor. */
const isKeptOut = ({ waiting, guest }, id, { isBanned, tempBan, groups }, now) =>
  isBanned || isSuspended(tempBan, now) || waiting.has(id) || groups.every((group) => guest.groups.get(group)?.mayLook === false);

/** The members, taken out of `data` one by one: a million twice is a lot. */
function memberBook(ctx, now) {
  const { data } = ctx;
  const book = new MemberBook();
  for (const [sourceId, m] of data.members) {
    data.members.delete(sourceId);
    const name = ctx.line(m.name);
    const { hash, salt } = m.hash === "" ? data.converge.get(sourceId) ?? m : m;
    const passwordHash = isKeptOut(data, sourceId, m, now) ? undefined : invisionPasswordHash(hash, salt);
    const shown = ctx.line(m.shown) || name;
    book.add({ sourceId, displayName: shown, sourceUsername: shown, ...(m.joinedAt > 0 ? { joinedAt: m.joinedAt } : {}), ...(passwordHash ? { passwordHash } : {}) });
  }
  data.converge.clear();
  return book;
}

/** Stream an Invision backup as bundle batches. */
export async function* readInvision(reopen, options = {}) {
  const { prefix, isNew, data, postTables, postColumns } = await firstPass(reopen, options);
  const text = textFixer(data, isNew);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  out.perPage(data.settings.get("display_max_posts") ?? data.settings.get("forums_posts_per_page"));
  // Names were kept escaped until 4.0.
  const line = (s) => (isNew ? text.fix(s) : decodeEntities(text.fix(s))).replace(/\s+/g, " ").trim();
  const ctx = { data, text, out, line, isNew, orderer: new TopicOrderer(), base: siteBase(options.oldSiteUrl), archived: new Set() };
  ctx.places = new Places(ctx);
  ctx.members = memberBook(ctx, clockOf(options));
  ctx.places.all(out);
  listPrivateMessages(data.privateMessages, out);
  emitPolls(ctx);
  const emit = (posts) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set(postTables.map((t) => prefix + t)), { onColumns: columnsNeeded(prefix, postColumns, "Invision") })) {
    const post = onePost(row);
    const topic = data.topics.get(post.topicId);
    if (!topic) out.missing({ kind: "post", reason: "unsupported", sourceId: post.id, detail: TOPIC_GONE_DETAIL });
    else if (!isSecondCopy(post, topic, ctx)) emit(convertPost(post, topic, ctx));
    const full = out.take();
    if (full) yield full;
  }
  emit(ctx.orderer.finish((topicId) => {
    const t = data.topics.get(topicId);
    return { title: line(t?.title ?? ""), extras: t ? topicExtras(t, ctx) : {} };
  }));
  ctx.members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

/** A backup made while posts were moving to the archive has some twice. */
function isSecondCopy(post, topic, ctx) {
  if (!topic.archived) return false;
  if (ctx.archived.has(post.id)) return true;
  ctx.archived.add(post.id);
  return false;
}

function fileUrl(file, ctx) {
  if (ctx.base === undefined) return undefined;
  if (ctx.isNew) return `${ctx.base}/applications/core/interface/file/attachment.php?id=${file.id}${file.key === "" ? "" : `&key=${encodeURIComponent(file.key)}`}`;
  if (ctx.data.guest.era === INVISION_PERMISSION_TABLES.v2) return `${ctx.base}/index.php?act=attach&type=post&id=${file.id}`;
  return `${ctx.base}/index.php?app=core&module=attach&section=attach&attach_rel_module=post&attach_id=${file.id}`;
}

function filesOf(post, topic, place, rendered, ctx) {
  const all = ctx.data.attachments.get(post.id) ?? [];
  if (all.length === 0) return { images: [], missing: [] };
  const mayLoad = ctx.data.guest.canDownload(topic.forumId);
  const named = all.map((f) => ({ ...f, filename: ctx.line(f.filename), url: fileUrl(f, ctx) }));
  const { images, missing } = attachmentParts(named.filter((f) => mayLoad && !f.hidden), post.id, place, rendered.hiddenFiles);
  const kept = named.filter((f) => !mayLoad || f.hidden).map((f) => ({ kind: "file", reason: "unsupported", sourceId: post.id, place, detail: `${f.filename} (${HIDDEN_DETAIL})` }));
  return { images, missing: [...missing, ...kept] };
}

function replyTarget(post, topic, quoted) {
  if (post.parent !== "" && post.parent !== "0" && post.parent !== topic.firstPostId) return post.parent;
  if (quoted === undefined || quoted.post === post.id || quoted.post === topic.firstPostId) return undefined;
  return quoted.topic === undefined || quoted.topic === topic.id ? quoted.post : undefined;
}

function convertPost(post, topic, ctx) {
  const { data, places, out } = ctx;
  if (topic.firstPostId === "" && post.isFirst) topic.firstPostId = post.id;
  const isFirst = post.id === topic.firstPostId;
  if (places.isClosed(topic.forumId)) {
    out.missing(closedPostItem(post.id, places.name(topic.forumId)));
    return [];
  }
  const place = places.use(topic.forumId, out);
  if (topic.isLink) {
    out.missing({ kind: "post", reason: "system_message", sourceId: post.id, place: place.name, detail: MOVED_DETAIL });
    return [];
  }
  const title = ctx.line(topic.title);
  const extras = topicExtras(topic, ctx);
  if (topic.hidden || post.hidden || data.markedPosts.has(post.id)) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: post.id, place: place.name, detail: topic.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return isFirst ? ctx.orderer.firstGone(topic.id, title, extras) : [];
  }
  const rendered = convertInvisionText(ctx.text.fix(post.body), { codes: data.codes, typed: !ctx.isNew, base: ctx.base });
  const { images, missing } = filesOf(post, topic, place.name, rendered, ctx);
  [...missing, ...markupMissing(rendered, post.id, place.name)].forEach((m) => out.missing(m));
  if (rendered.text === "" && images.length === 0 && !isFirst) {
    out.missing({ kind: "post", reason: "empty_message", sourceId: post.id, place: place.name });
    out.hole(topic.id, post.id, post.createdAt);
    return [];
  }
  const name = ctx.line(post.author);
  const isGuest = post.authorId === "" || post.authorId === "0";
  const replyToId = isFirst ? undefined : replyTarget(post, topic, rendered.quoted);
  return ctx.orderer.add(topic.id, topic.firstPostId, {
    sourceId: post.id,
    placeId: place.sourceId,
    authorId: isGuest ? ctx.members.use(guestId(name), name || "Guest", out) : ctx.members.use(post.authorId, name, out),
    createdAt: post.createdAt,
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/index.php?showtopic=${topic.id}&view=findpost&p=${post.id}`],
    ...(post.editedAt > 0 ? { editedAt: post.editedAt } : {}),
    ...(replyToId !== undefined ? { replyToId } : {}),
  }, title, extras);
}
