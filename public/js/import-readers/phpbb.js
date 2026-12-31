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

// phpBB 3.0-3.3 backup (ACP > Maintenance > Backup, or a phpMyAdmin /
// mysqldump export) -> bundle batches.
//
// A dump lists tables in any order (often alphabetical: posts before
// topics before users), so the file is read twice:
//   pass 1: users, forums, topics, attachments (small) into maps
//   pass 2: posts, streamed, each one out as exactly one ImportPost or one
//           MissingItem of kind 'post'
// `reopen` gives the file's text again for each pass.
//
// What maps where:
//   forum_type 1 (or any forum holding topics) -> ImportPlace; its parent
//   category's name goes in `category`. Link forums (type 2) are skipped.
//   Global announcements (forum_id 0) -> a "Global announcements" place.
//   topic_type 1-3 (sticky, announce, global) -> pinned topic start.
//   topic_status 1, or its forum's forum_status 1 (locked) -> closed topic.
//   post_username on an ANONYMOUS (user_id 1) post -> a guest member.
//   user_password -> passwordHash (password-schemes.js), but not for a member
//   phpBB kept out: one in banlist (ban_end 0 or still to come, unless a
//   ban_exclude row lets them in; founders can't be banned), and user_type 1
//   (never activated, or switched off) or 2 (bots). A ban on an e-mail address
//   or an IP alone doesn't stop the sign-in of a member. Read 2026-12-31:
//   https://github.com/phpbb/phpbb/blob/3.3.x/phpBB/phpbb/session.php (check_ban)
//   https://github.com/phpbb/phpbb/blob/3.3.x/phpBB/phpbb/auth/provider/db.php
//   Version 4 calls the table bans, and has no exceptions there:
//   https://github.com/phpbb/phpbb/blob/master/phpBB/phpbb/db/migration/data/v400/ban_table_p1.php
//   Unapproved / soft-deleted posts and topics -> missing, "hidden on old forum".
//   Attachments -> images fetched from <oldSiteUrl>/download/file.php?id=N.
import { isS9e, parseBbcode, parseS9e } from "./bbcode.js";
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import { attachmentParts, Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, isStillOn, markupMissing, MemberBook, num, pickPrefix, siteBase, splitTable, str, TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer } from "./common.js";
import { CustomCodes, withoutHidden } from "./hidden-text.js";
import { decodeEntities, renderTree } from "./markup.js";
import { withPasswordHash } from "./password-schemes.js";
import {
  closedBoardItem, ClosedBoards, closedPostItem, columnsNeeded, isShown, listPrivateMessages, needColumns, needPermissionTables, PHPBB_PERMISSION_TABLES, PhpbbGuest, SeenColumns,
} from "./privacy.js";
import { rows } from "./sql-dump.js";

export const PHPBB_DEFAULT_PREFIX = "phpbb_";
const ANONYMOUS = "1";
const USER_INACTIVE = 1;
const USER_IGNORE = 2;
const USER_FOUNDER = 3;
const FORUM_POSTS = 1;
const LOCKED = 1;
const GLOBAL_PLACE = "0";
const PASS1 = [...PHPBB_PERMISSION_TABLES, "groups", "attachments", "privmsgs", "bbcode_permissions", "bbcodes", "banlist", "bans", "ext", "forums", "topics", "users"];
const CORE = ["posts", "topics", "users"];
const ADDONS = { topic: ["topic_id"], post: ["post_id"], known: new Set([...PASS1, ...CORE]) };
/** Columns of the forum's own that the reader judges itself. */
const OWN_COLUMNS = new Set(["topic_approved", "topic_posts_approved", "topic_posts_unapproved", "topic_posts_softdeleted", "post_approved"]);
/** Who may read what stands in these (phpBB 3.0 and 3.3 install schema,
 *  https://github.com/phpbb/phpbb, read 2026-12-31: all of them NOT NULL). */
const COLUMNS = {
  have: { topics: [["topic_visibility", "topic_approved"]], forums: ["forum_password"] },
  filled: {
    acl_groups: ["group_id", "forum_id", "auth_option_id", "auth_role_id", "auth_setting"], acl_users: ["user_id", "forum_id", "auth_option_id", "auth_role_id", "auth_setting"],
    acl_options: ["auth_option_id", "auth_option"], acl_roles_data: ["role_id", "auth_option_id", "auth_setting"], user_group: ["group_id", "user_id", "user_pending", "group_leader"],
    forums: ["forum_id"], topics: ["forum_id"], ext: ["ext_name", "ext_active"], bbcode_permissions: ["permission_id", "bbcode_tag", "permission_mode"],
  },
};
/** Without the uid no code in a 3.0 post is known as one, [hide] neither. */
const POST_COLUMNS = { have: { posts: [["post_visibility", "post_approved"]] }, filled: { posts: ["bbcode_uid"] } };
const NEWS_NAME = /announce|news|updates/i;

/** Converts one phpBB post_text (3.0 [b:uid] or 3.1+ s9e XML). */
export function convertPhpbbText(text, bbcodeUid, codes = new CustomCodes(), cut) {
  const { tree, count, files } = withoutHidden(isS9e(text) ? parseS9e(text) : parseBbcode(text, { uid: bbcodeUid, codes }), codes, cut);
  return { ...renderTree(tree), hiddenParts: count, hiddenFiles: files };
}

/** user_pass_convert 1: a phpBB 2 member who never signed in to phpBB 3, whose
 *  phpass is over the old md5 (read 2026-12-31:
 *  https://github.com/phpbb/phpbb/blob/3.0.x/phpBB/includes/auth/auth_db.php). */
function phpbbPassword(row) {
  const hash = str(row.user_password);
  const isOld = num(row.user_pass_convert) === 1 && /^\$[HP]\$/.test(hash);
  return withPasswordHash(hash, "phpbb", isOld ? { scheme: "phpbb2-phpass" } : {});
}

/** 3.1+ has *_visibility, 3.0 has *_approved. */
function hidden(row, kind) {
  const vis = row[`${kind}_visibility`];
  return !isShown(vis !== undefined ? vis : row[`${kind}_approved`]);
}

function emptyCollected() {
  return { users: new Map(), bans: [], forums: new Map(), topics: new Map(), attachments: new Map(), codes: new CustomCodes(), guest: new PhpbbGuest(), addons: [], privateMessages: 0, markedPosts: new Set() };
}

function collect(c, suffix, row, base) {
  if (suffix === "users") {
    c.users.set(str(row.user_id), { name: decodeEntities(str(row.username)), joinedAt: num(row.user_regdate), type: num(row.user_type), ...phpbbPassword(row) });
  } else if (suffix === "banlist" || suffix === "bans") {
    if (num(row.ban_userid) > 0) c.bans.push({ id: str(row.ban_userid), until: num(row.ban_end), lets: num(row.ban_exclude) === 1 });
  } else if (suffix === "forums") {
    c.forums.set(str(row.forum_id), {
      id: str(row.forum_id), name: decodeEntities(str(row.forum_name)), parentId: str(row.parent_id), type: num(row.forum_type),
      password: row.forum_password === null || str(row.forum_password) !== "", locked: num(row.forum_status) === LOCKED,
    });
  } else if (suffix === "topics") {
    const type = num(row.topic_type);
    c.topics.set(str(row.topic_id), {
      id: str(row.topic_id), forumId: str(row.forum_id), title: decodeEntities(str(row.topic_title)),
      firstPostId: str(row.topic_first_post_id), pinned: type >= 1 && type <= 3, locked: num(row.topic_status) === LOCKED, hidden: hidden(row, "topic") || saysHidden(row, OWN_COLUMNS),
    });
  } else if (suffix === "attachments") {
    if (num(row.is_orphan) === 1 || num(row.in_message) === 1) return;
    const postId = str(row.post_msg_id);
    const id = str(row.attach_id);
    const list = c.attachments.get(postId) ?? [];
    list.push({
      id, filename: decodeEntities(str(row.real_filename)), size: num(row.filesize), mime: str(row.mimetype),
      url: base === undefined ? undefined : `${base}/download/file.php?id=${id}`,
    });
    c.attachments.set(postId, list);
  } else if (suffix === "bbcodes") {
    c.codes.addPhpbb(row);
  } else if (suffix === "privmsgs") {
    c.privateMessages += 1;
  } else {
    if (suffix === "ext" && num(row.ext_active) === 1) c.addons.push({ id: str(row.ext_name), name: str(row.ext_name) });
    c.guest.add(suffix, row);
  }
}

async function firstPass(reopen, options) {
  const tables = new Set();
  const buckets = new Map();
  const seen = new SeenColumns();
  const base = siteBase(options.oldSiteUrl);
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
    collect(c, where.suffix, row, base);
  }
  const prefix = pickPrefix(tables, CORE, PHPBB_DEFAULT_PREFIX, "phpBB", options.prefix);
  const data = buckets.get(prefix) ?? emptyCollected();
  needPermissionTables(tables, prefix, [...PHPBB_PERMISSION_TABLES, ...(data.guest.leads.size > 0 ? ["groups"] : [])], "phpBB");
  needColumns(seen, prefix, COLUMNS, "phpBB");
  // Came with 3.0.6, as did users.user_new (its install/database_update.php,
  // https://github.com/phpbb/phpbb/tree/3.0.x, read 2026-12-31).
  if (data.guest.leads.size > 0) needColumns(seen, prefix, { filled: { groups: ["group_id", ...(seen.has(`${prefix}users`, "user_new") || seen.has(`${prefix}groups`, "group_skip_auth") ? ["group_skip_auth"] : [])] } }, "phpBB");
  options.onAddons?.(tables.has(`${prefix}ext`) ? data.addons : null);
  hideMarked(data.topics, marks.marked("topic", prefix));
  data.markedPosts = marks.marked("post", prefix);
  return { prefix, data };
}

/** Whom phpBB wouldn't sign in. */
function keptOut({ users, bans }, now) {
  const active = bans.filter((ban) => isStillOn(ban.until, now));
  const excused = new Set(active.filter((ban) => ban.lets).map((ban) => ban.id));
  const banned = new Set(active.filter((ban) => !excused.has(ban.id) && users.get(ban.id)?.type !== USER_FOUNDER).map((ban) => ban.id));
  return (id) => banned.has(id) || [USER_INACTIVE, USER_IGNORE].includes(users.get(id)?.type);
}

class Places {
  sent = new Set();
  forums;
  closed;
  constructor(forums, guest) {
    this.forums = forums;
    this.closed = new ClosedBoards(forums, (id, asParent) => asParent || (forums.get(id)?.password !== true && guest.canRead(id)));
  }

  /** 3.0's global announcements show wherever a guest can read at all. */
  isClosed(id) {
    if (id !== GLOBAL_PLACE) return this.closed.has(id);
    return ![...this.forums.values()].some((f) => f.type === FORUM_POSTS && !this.closed.has(f.id));
  }

  name(id) {
    return this.make(id).name;
  }

  make(id) {
    if (id === GLOBAL_PLACE) return { sourceId: GLOBAL_PLACE, name: "Global announcements", kind: "announcements" };
    const f = this.forums.get(id);
    const name = f?.name || `Forum ${id}`;
    const parent = f ? this.forums.get(f.parentId) : undefined;
    return {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
      ...(parent && !this.closed.has(f?.parentId ?? "") ? { category: parent.name } : {}),
    };
  }

  /** All real forums up front, so empty and private ones still show in the
   *  report. */
  all(out) {
    for (const f of this.forums.values()) {
      if (f.type !== FORUM_POSTS) continue;
      if (this.isClosed(f.id)) out.missing(closedBoardItem(f.id, this.name(f.id)));
      else this.use(f.id, out);
    }
  }

  use(id, out) {
    const p = this.make(id);
    if (!this.sent.has(id)) {
      this.sent.add(id);
      out.place(p);
    }
    return p;
  }
}

function topicStartExtras(t, forums) {
  return {
    ...(t.pinned ? { pinned: true } : {}),
    ...(t.locked || forums.get(t.forumId)?.locked ? { locked: true } : {}),
    oldPaths: [`/viewtopic.php?t=${t.id}`, `/viewtopic.php?f=${t.forumId}&t=${t.id}`],
  };
}

/** Stream a phpBB backup as bundle batches. */
export async function* readPhpbb(reopen, options = {}) {
  const { prefix, data } = await firstPass(reopen, options);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  const members = new MemberBook();
  const isOut = keptOut(data, clockOf(options));
  for (const [id, u] of data.users) {
    if (id === ANONYMOUS) continue;
    members.add({
      sourceId: id, displayName: u.name, sourceUsername: u.name,
      ...(u.joinedAt > 0 ? { joinedAt: u.joinedAt } : {}), ...(u.type === USER_IGNORE ? { isBot: true } : {}),
      ...(u.passwordHash && !isOut(id) ? { passwordHash: u.passwordHash } : {}),
    });
  }
  const places = new Places(data.forums, data.guest);
  places.all(out);
  listPrivateMessages(data.privateMessages, out);
  const orderer = new TopicOrderer();
  const emit = (posts) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set([`${prefix}posts`]), { onColumns: columnsNeeded(prefix, POST_COLUMNS, "phpBB") })) {
    const id = str(row.post_id);
    const topic = data.topics.get(str(row.topic_id));
    if (!topic) {
      out.missing({ kind: "post", reason: "unsupported", sourceId: id, detail: TOPIC_GONE_DETAIL });
    } else {
      emit(convertPost(row, topic, { data, members, places, orderer, out }));
    }
    const full = out.take();
    if (full) yield full;
  }
  emit(orderer.finish((topicId) => {
    const t = data.topics.get(topicId);
    return { title: t?.title ?? "", extras: t ? topicStartExtras(t, data.forums) : {} };
  }));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

function authorOf(row, ctx) {
  const poster = str(row.poster_id);
  const name = decodeEntities(str(row.post_username));
  if (poster === ANONYMOUS || poster === "" || poster === "0") return ctx.members.use(guestId(name), name || "Guest", ctx.out);
  return ctx.members.use(poster, name, ctx.out);
}

function convertPost(row, topic, ctx) {
  const id = str(row.post_id);
  const isFirst = id === topic.firstPostId;
  const placeId = topic.forumId === "" ? GLOBAL_PLACE : topic.forumId;
  if (ctx.places.isClosed(placeId)) {
    ctx.out.missing(closedPostItem(id, ctx.places.name(placeId)));
    return [];
  }
  const place = ctx.places.use(placeId, ctx.out);
  const extras = topicStartExtras(topic, ctx.data.forums);
  if (topic.hidden || hidden(row, "post") || ctx.data.markedPosts.has(id) || saysHidden(row, OWN_COLUMNS)) {
    ctx.out.missing({ kind: "post", reason: "unsupported", sourceId: id, place: place.name, detail: topic.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return isFirst ? ctx.orderer.firstGone(topic.id, topic.title, extras) : [];
  }
  const rendered = convertPhpbbText(str(row.post_text), str(row.bbcode_uid), ctx.data.codes, ctx.data.guest.closedCodes(placeId));
  const { images, missing } = attachmentParts(ctx.data.attachments.get(id) ?? [], id, place.name, rendered.hiddenFiles);
  const extra = [...missing, ...markupMissing(rendered, id, place.name)];
  if (rendered.text === "" && images.length === 0 && !isFirst) {
    ctx.out.missing({ kind: "post", reason: "empty_message", sourceId: id, place: place.name });
    ctx.out.hole(topic.id, id, num(row.post_time));
    extra.forEach((m) => ctx.out.missing(m));
    return [];
  }
  extra.forEach((m) => ctx.out.missing(m));
  const editedAt = num(row.post_edit_time);
  const post = {
    sourceId: id,
    placeId: place.sourceId,
    authorId: authorOf(row, ctx),
    createdAt: num(row.post_time),
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/viewtopic.php?p=${id}`],
    ...(editedAt > 0 ? { editedAt } : {}),
  };
  return ctx.orderer.add(topic.id, topic.firstPostId, post, topic.title, extras);
}
