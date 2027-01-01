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

// Simple Machines Forum 1.1, 2.0 and 2.1 backup (its own "Maintenance >
// Backup", mysqldump, phpMyAdmin) -> bundle batches. Same two-pass shape as
// mybb.js:
//   pass 1: settings, boards, permissions, topics, members, attachments, polls
//   pass 2: messages, streamed; each row out as exactly one ImportPost or one
//           MissingItem of kind 'post'
//
// The rules follow SMF's own code (https://github.com/SimpleMachines/SMF, tag
// v2.1.4 and commit a18e88883 for 2.0, read 2026-12-31): Load.php (loadBoard,
// loadPermissions), Display.php, Subs.php (parse_bbc), LogInOut.php.
//
// What maps where:
//   1.1 writes ID_BOARD, isSticky, posterTime; 2.x id_board, is_sticky,
//   poster_time. pick() takes whichever is there.
//   Guests are group -1. They read a board when "allow_guestAccess" is on, the
//   board's member_groups names -1, and no deny list does. Only the board
//   itself is asked, not its parents.
//   The recycle board is private; boards with a redirect address are links.
//   approved 0 on a topic, post or attachment -> listed, "hidden on old forum".
//   A "MOVED:" notice (icon "moved", locked, no replies; 2.1 id_redirect_topic)
//   -> listed as a system message, and its old address leads to the topic.
//   id_member 0 (guest or deleted member) -> a guest member by poster name.
//   [quote ... link=topic=1.msg2#msg2] / link=msg=2 -> replyToId.
//   polls and private messages -> listed as left out.
//   passwd -> passwordHash, but not for a member SMF kept out: is_activated
//   other than 1 (0 never activated, 3 waits for approval, 4 asked to be
//   deleted, 5 waits for a parent), or a ban that is on (ban_groups.expire_time
//   empty or still to come) and forbids access or signing in, by member or by
//   e-mail address. 10 on top of is_activated only repeats "banned", so it
//   counts when the ban tables are missing. A ban on posting alone let members
//   in, and nobody can ban an admin. Read 2026-12-31:
//   https://github.com/SimpleMachines/SMF/blob/v2.1.4/Sources/LogInOut.php (checkActivation)
//   https://github.com/SimpleMachines/SMF/blob/v2.1.4/Sources/Security.php (is_not_banned)
//   https://github.com/SimpleMachines/SMF/blob/v2.1.4/Sources/ManageBans.php (updateBanMembers)
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import {
  attachmentParts, Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, isStillOn, markupMissing, MemberBook, num, pickPrefix, siteBase, splitTable, str, TOPIC_GONE_DETAIL,
  TOPIC_HIDDEN_DETAIL, TopicOrderer,
} from "./common.js";
import { guessCharset, LegacyText } from "./legacy-text.js";
import { decodeEntities } from "./markup.js";
import { closedBoardItem, closedPostItem, columnsNeeded, isShown, listPrivateMessages, needColumns, needPermissionTables, SeenColumns } from "./privacy.js";
import { convertSmfText } from "./smf-markup.js";
import { rows } from "./sql-dump.js";

export const SMF_DEFAULT_PREFIX = "smf_";
export const RECYCLED_DETAIL = "the old forum's recycle bin";
export const MOVED_DETAIL = "link to a moved topic";
const PERMISSION_TABLES = ["settings", "boards", "board_permissions"];
const PASS1 = ["board_permissions_view", "board_permissions", "personal_messages", "pretty_topic_urls", "log_packages", "attachments", "categories", "ban_groups", "ban_items", "settings", "members", "boards", "topics", "polls"];
const CORE = ["messages", "topics", "members"];
const ADDONS = { topic: ["id_topic", "ID_TOPIC"], post: ["id_msg", "ID_MSG"], known: new Set([...PASS1, ...CORE, "user_drafts", "approval_queue", "log_reported"]) };
const OWN_COLUMNS = new Set(["approved"]);
/** Who may read what stands in these, by the 2.x and the 1.1 name. "approved"
 *  came with 2.0 (other/upgrade_2-0_mysql.sql), the list of who a board is
 *  denied to with 2.1 (upgrade_2-1_mysql.sql; tag v2.1.4 of
 *  https://github.com/SimpleMachines/SMF, read 2026-12-31). */
const COLUMNS = {
  have: { boards: [["member_groups", "memberGroups"]] },
  filled: {
    settings: ["variable", "value"], boards: [["id_board", "ID_BOARD"]], topics: [["id_topic", "ID_TOPIC"], ["id_board", "ID_BOARD"]],
    board_permissions: [["id_group", "ID_GROUP"], "permission", ["add_deny", "addDeny"], ["id_profile", "ID_BOARD"]], board_permissions_view: ["id_group", "id_board", "deny"],
  },
};
const SINCE_20 = { have: { topics: ["approved"], attachments: ["approved"] } };
const SINCE_21 = { have: { boards: ["deny_member_groups"] } };
const POSTS_SINCE_20 = { have: { messages: ["approved"] } };
const GUEST = "-1";
const NEWS_NAME = /announce|news|updates/i;
/** attachment_type: 0 a file, 1 an avatar, 3 the small copy of a picture. */
const REAL_FILE = 0;
const NAME_SAMPLES = 2000;
/** members.is_activated: 1 is a member like any other, 11 a banned one. */
const ACTIVE = 1;
const BANNED_TOO = 10;
const ADMINS = "1";

/** A column by its 2.x or its 1.1 name. */
const pick = (row, now, before) => row[now] ?? row[before];
const id = (row, now, before) => str(pick(row, now, before));
/** 0 in an "approved" column hides; 1.1 has no such column. */
const isWaiting = (row) => !isShown(row.approved);
const hasGuests = (list) => str(list).split(",").some((group) => group.trim() === GUEST);
const line = (s) => decodeEntities(s).replace(/\s+/g, " ").trim();

/**
 * SMF's stored password, for sign-in with the old one later. Typed text is
 * hashed as typed (LogInOut.php undoes the escaping of <, >, & and "):
 *   smf-bcrypt    2.1   bcrypt(strtolower(member_name) . password)
 *                       (Subs-Auth.php hash_password / hash_verify_password)
 *   smf-sha1      1.1, 2.0   sha1(strtolower(member_name) . password)
 *                       (LogInOut.php Login2)
 *   smf-md5-hmac  1.0, never signed in since: hmac_md5(password, key
 *                       strtolower(member_name))   (LogInOut.php, md5_hmac)
 * `salt` is that lower-cased name: PHP's strtolower on 1.1 and 2.0 only knows
 * A-Z, 2.1 lowers every letter. A name with other letters on a board that
 * wasn't UTF-8 was hashed in the old encoding and won't match.
 */
export function smfPasswordHash(row, name) {
  const hash = str(row.passwd).trim();
  const ascii = name.replace(/[A-Z]+/g, (s) => s.toLowerCase());
  if (/^\$2[abxy]\$/.test(hash)) return { scheme: "smf-bcrypt", hash, salt: name.toLowerCase() };
  if (/^[0-9a-f]{40}$/i.test(hash)) return { scheme: "smf-sha1", hash: hash.toLowerCase(), salt: ascii };
  if (/^[0-9a-f]{32}$/i.test(hash) && id(row, "password_salt", "passwordSalt") === "") return { scheme: "smf-md5-hmac", hash: hash.toLowerCase(), salt: ascii };
  // Something another forum left behind, or nothing: no way to check it.
  return undefined;
}

/** What a visitor could do on each board. */
export class SmfGuest {
  settings;
  boards;
  granted = [];
  viewRows = [];
  constructor(settings, boards) {
    this.settings = settings;
    this.boards = boards;
  }

  add(suffix, row) {
    if (suffix === "board_permissions_view") {
      if (str(row.id_group) === GUEST) this.viewRows.push({ board: str(row.id_board), deny: num(row.deny) !== 0 });
      this.hasView = true;
    } else if (id(row, "id_group", "ID_GROUP") === GUEST) {
      this.granted.push({
        name: str(row.permission), deny: num(pick(row, "add_deny", "addDeny") ?? 1) === 0,
        profile: row.id_profile === undefined ? null : str(row.id_profile), board: id(row, "id_board", "ID_BOARD"),
      });
    }
  }

  isOn(name) {
    return num(this.settings.get(name)) !== 0;
  }

  canRead(board) {
    // No such setting: it came with 1.0, so this is a damaged backup.
    if (!this.isOn("allow_guestAccess")) return false;
    const rule = this.hasView ? this.viewRows.filter((r) => r.board === board.id) : null;
    const allowed = rule ? rule.some((r) => !r.deny) : hasGuests(board.groups);
    if (!allowed || !hasGuests(board.groups)) return false;
    return !(this.isOn("deny_boards_access") && (hasGuests(board.denied) || rule?.some((r) => r.deny)));
  }

  /** 2.x keeps a set of rights per profile, 1.1 per board, and board 0 is
   *  everywhere without its own (permission_mode 1, when that is on). */
  may(permission, board) {
    const own = this.isOn("permission_enable_by_board") && board.permissionMode === 1 ? board.id : "0";
    const rows = this.granted.filter((r) => r.name === permission && (r.profile === null ? r.board === own : r.profile === board.profile));
    return rows.some((r) => !r.deny) && !(this.isOn("permission_enable_deny") && rows.some((r) => r.deny));
  }
}

function emptyCollected() {
  const settings = new Map();
  const boards = new Map();
  return {
    settings, boards, categories: new Map(), topics: new Map(), members: new Map(), attachments: new Map(), polls: new Map(), prettyUrls: new Map(),
    banGroups: new Map(), banItems: [], languages: [], guest: new SmfGuest(settings, boards), packages: [], privateMessages: 0, markedPosts: new Set(), aliases: new Map(),
  };
}

function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function collectBoard(c, row) {
  const board = id(row, "id_board", "ID_BOARD");
  c.boards.set(board, {
    id: board, name: str(row.name), category: id(row, "id_cat", "ID_CAT"),
    groups: pick(row, "member_groups", "memberGroups"), // An empty list denies nobody; no list at all may deny anyone.
    denied: row.deny_member_groups === null ? GUEST : row.deny_member_groups, isLink: str(row.redirect).trim() !== "",
    profile: str(row.id_profile), permissionMode: num(row.permission_mode),
  });
}

function collectTopic(c, row) {
  const topic = id(row, "id_topic", "ID_TOPIC");
  const target = str(row.id_redirect_topic);
  const isLink = target !== "" && target !== "0";
  if (isLink) push(c.aliases, target, topic);
  const poll = id(row, "id_poll", "ID_POLL");
  c.topics.set(topic, {
    id: topic, boardId: id(row, "id_board", "ID_BOARD"), firstPostId: id(row, "id_first_msg", "ID_FIRST_MSG"),
    pinned: num(pick(row, "is_sticky", "isSticky")) !== 0, locked: num(row.locked) !== 0, hidden: isWaiting(row) || saysHidden(row, OWN_COLUMNS),
    isLink, replies: num(pick(row, "num_replies", "numReplies")), ...(poll !== "" && poll !== "0" ? { poll } : {}),
  });
}

function collectAttachment(c, row) {
  const post = id(row, "id_msg", "ID_MSG");
  if (post === "" || post === "0" || num(pick(row, "attachment_type", "attachmentType")) !== REAL_FILE) return;
  push(c.attachments, post, {
    id: id(row, "id_attach", "ID_ATTACH"), filename: str(row.filename), size: num(row.size), mime: str(row.mime_type), hidden: isWaiting(row),
  });
}

function collect(c, suffix, row) {
  if (suffix === "settings") {
    c.settings.set(str(row.variable), str(row.value));
  } else if (suffix === "boards") {
    collectBoard(c, row);
  } else if (suffix === "topics") {
    collectTopic(c, row);
  } else if (suffix === "members") {
    c.members.set(id(row, "id_member", "ID_MEMBER"), {
      name: id(row, "member_name", "memberName"), shown: id(row, "real_name", "realName"), joinedAt: num(pick(row, "date_registered", "dateRegistered")),
      passwd: row.passwd, passwordSalt: pick(row, "password_salt", "passwordSalt"),
      state: row.is_activated === undefined ? ACTIVE : num(row.is_activated), email: id(row, "email_address", "emailAddress").toLowerCase(),
      isAdmin: `${id(row, "id_group", "ID_GROUP")},${id(row, "additional_groups", "additionalGroups")}`.split(",").includes(ADMINS),
    });
    if (str(row.lngfile) !== "") c.languages.push(str(row.lngfile));
  } else if (suffix === "ban_groups") {
    c.banGroups.set(id(row, "id_ban_group", "ID_BAN_GROUP"), { until: num(row.expire_time), shuts: num(row.cannot_access) === 1 || num(row.cannot_login) === 1 });
  } else if (suffix === "ban_items") {
    c.banItems.push({ group: id(row, "id_ban_group", "ID_BAN_GROUP"), member: id(row, "id_member", "ID_MEMBER"), email: str(row.email_address).toLowerCase() });
  } else if (suffix === "categories") {
    c.categories.set(id(row, "id_cat", "ID_CAT"), str(row.name));
  } else if (suffix === "attachments") {
    collectAttachment(c, row);
  } else if (suffix === "polls") {
    c.polls.set(id(row, "id_poll", "ID_POLL"), str(row.question));
  } else if (suffix === "pretty_topic_urls") {
    if (str(row.pretty_url) !== "") c.prettyUrls.set(id(row, "id_topic", "ID_TOPIC"), str(row.pretty_url));
  } else if (suffix === "log_packages") {
    if (num(row.install_state) !== 0) c.packages.push({ id: str(row.package_id) || str(row.name), name: str(row.name) || str(row.package_id) });
  } else if (suffix === "personal_messages") {
    c.privateMessages += 1;
  } else {
    c.guest.add(suffix, row);
  }
}

/** Does SQL's LIKE find `text`? "%" stands for anything; SMF writes "_" as "\_". */
function isLike(text, pattern) {
  const parts = pattern.replaceAll("\\_", "_").split("%");
  const last = parts.pop();
  if (parts.length === 0) return text === last;
  if (!text.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const part of parts.slice(1)) {
    const found = text.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return text.length - last.length >= at && text.endsWith(last);
}

/** Whom SMF wouldn't sign in. */
function keptOut({ banGroups, banItems, hasBans }, now) {
  const items = banItems.filter(({ group }) => banGroups.get(group)?.shuts && isStillOn(banGroups.get(group).until, now));
  const members = new Set(items.map((item) => item.member));
  // Whole addresses are most of them, and a forum has thousands: only the patterns are tried one by one.
  const { exact = [], patterns = [] } = Object.groupBy(items.map((item) => item.email).filter(Boolean), (email) => (/[%\\]/.test(email) ? "patterns" : "exact"));
  const emails = new Set(exact);
  return (memberId, { state, email, isAdmin }) => {
    if ((state >= BANNED_TOO ? state - BANNED_TOO : state) !== ACTIVE) return true;
    if (isAdmin) return false;
    return hasBans ? members.has(memberId) || (email !== "" && (emails.has(email) || patterns.some((pattern) => isLike(email, pattern)))) : state >= BANNED_TOO;
  };
}

/** SMF's own updates and languages come as packages too. */
const OWN_PACKAGE = /^(?:smf|simplemachines)\w*:/i;
const OWN_PACKAGE_NAME = /^(?:(?:smf|simple machines forum)\s[\d.]+(?:\s?(?:rc|beta)\s?[\d.-]*)?\s(?:update|patch)|.*\blanguage(?: pack| files)?)\b/i;

/** The mods that were on, or null: 1.1 kept its list in a file. */
function smfMods(data, hasList) {
  if (!hasList) return null;
  const mods = data.packages.filter((p) => !(OWN_PACKAGE.test(p.id) && OWN_PACKAGE_NAME.test(p.name)));
  const hooks = [...data.settings].filter(([name, value]) => name.startsWith("integrate_") && value.trim() !== "").map(([, value]) => value.trim());
  // Code hooked in by hand, with no package to its name.
  if (mods.length === 0 && hooks.length > 0) mods.push({ id: "integration-hooks", name: `code hooked into SMF: ${hooks.join(", ").slice(0, 200)}` });
  return [...new Map(mods.map((m) => [m.id, m])).values()];
}

/** Names and titles in the letters the forum meant. */
function textFixer(data) {
  const samples = [...data.boards.values()].map((b) => b.name);
  for (const m of data.members.values()) if (samples.push(m.name, m.shown) >= NAME_SAMPLES) break;
  return new LegacyText(guessCharset({ setting: data.settings.get("global_character_set"), languages: data.languages, samples }));
}

async function firstPass(reopen, options) {
  const tables = new Set();
  const buckets = new Map();
  const seen = new SeenColumns();
  const marks = new AddonMarks(ADDONS);
  const home = (t) => {
    const where = splitTable(t, PASS1, options.prefix);
    // log_topics and log_boards hold a row for everything anybody ever read.
    return where?.prefix.endsWith("log_") ? null : where;
  };
  const onCreateTable = (t, columns) => {
    tables.add(t);
    marks.create(t, columns);
  };
  for await (const { table, row } of rows(reopen(), (t) => home(t) !== null || marks.wants(t), { onCreateTable, onColumns: seen.hear })) {
    tables.add(table);
    marks.add(table, row);
    const where = home(table);
    if (!where) continue;
    let c = buckets.get(where.prefix);
    if (!c) {
      c = emptyCollected();
      buckets.set(where.prefix, c);
    }
    collect(c, where.suffix, row);
  }
  const prefix = pickPrefix(tables, CORE, SMF_DEFAULT_PREFIX, "SMF", options.prefix);
  needPermissionTables(tables, prefix, PERMISSION_TABLES, "SMF");
  const data = buckets.get(prefix) ?? emptyCollected();
  needColumns(seen, prefix, COLUMNS, "SMF");
  const is2 = seen.has(`${prefix}boards`, "id_board") || seen.has(`${prefix}topics`, "id_topic");
  if (is2) needColumns(seen, prefix, SINCE_20, "SMF");
  if (is2 && !/^2\.0\b/.test(data.settings.get("smfVersion") ?? "")) needColumns(seen, prefix, SINCE_21, "SMF");
  data.hasBans = ["ban_groups", "ban_items"].every((name) => tables.has(prefix + name));
  options.onAddons?.(smfMods(data, tables.has(`${prefix}log_packages`)));
  hideMarked(data.topics, marks.marked("topic", prefix));
  data.markedPosts = marks.marked("post", prefix);
  return { prefix, data, postColumns: is2 ? POSTS_SINCE_20 : {} };
}

class Places {
  sent = new Map();
  data;
  text;
  recycled;
  constructor(data, text) {
    this.data = data;
    this.text = text;
    // Whatever is in there was thrown away, also when the bin is off by now.
    this.recycled = data.settings.get("recycle_board") ?? "0";
  }

  board(boardId) {
    return this.data.boards.get(boardId);
  }

  isRecycled(boardId) {
    return this.recycled !== "0" && boardId === this.recycled;
  }

  detail(boardId) {
    return this.isRecycled(boardId) ? RECYCLED_DETAIL : undefined;
  }

  isClosed(boardId) {
    const board = this.board(boardId);
    return !board || board.isLink || this.isRecycled(boardId) || !this.data.guest.canRead(board);
  }

  may(permission, boardId) {
    const board = this.board(boardId);
    return board !== undefined && this.data.guest.may(permission, board);
  }

  name(boardId) {
    return line(this.text.fix(this.board(boardId)?.name ?? "")) || `Board ${boardId}`;
  }

  all(out) {
    for (const b of this.data.boards.values()) {
      if (b.isLink) continue;
      if (this.isClosed(b.id)) out.missing(closedBoardItem(b.id, this.name(b.id), this.detail(b.id)));
      else this.use(b.id, out);
    }
  }

  use(boardId, out) {
    const known = this.sent.get(boardId);
    if (known) return known;
    const name = this.name(boardId);
    const category = line(this.text.fix(this.data.categories.get(this.board(boardId)?.category) ?? ""));
    const p = { sourceId: boardId, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum", ...(category !== "" ? { category } : {}) };
    this.sent.set(boardId, p);
    out.place(p);
    return p;
  }
}

function topicExtras(t, data) {
  const pretty = data.prettyUrls.get(t.id)?.replace(/^\/+|\/+$/g, "");
  const aliases = [...(data.aliases.get(t.id) ?? []), ...(pretty ? [`path:${pretty}`] : [])];
  return {
    ...(aliases.length > 0 ? { sourceTopicAliases: aliases } : {}),
    ...(t.pinned ? { pinned: true } : {}),
    ...(t.locked ? { locked: true } : {}),
    oldPaths: [`/index.php?topic=${t.id}.0`],
  };
}

function emitPolls(ctx) {
  const pollsOff = ctx.data.settings.get("pollMode") === "0";
  for (const t of ctx.data.topics.values()) {
    if (t.poll === undefined) continue;
    const place = ctx.places.name(t.boardId);
    if (ctx.places.isClosed(t.boardId) || t.hidden || pollsOff || !ctx.places.may("poll_view", t.boardId)) {
      ctx.out.missing({ kind: "other", reason: "private_place", sourceId: t.firstPostId, place, detail: "poll" });
    } else {
      ctx.out.missing({ kind: "other", reason: "poll", sourceId: t.firstPostId, place, detail: line(ctx.text.fix(ctx.data.polls.get(t.poll) ?? "")).slice(0, 200) });
    }
  }
}

/** The members, taken out of `data` one by one: a million twice is a lot. */
function memberBook(data, text, now) {
  const book = new MemberBook();
  const isOut = keptOut(data, now);
  for (const [sourceId, m] of data.members) {
    data.members.delete(sourceId);
    const name = decodeEntities(text.fix(m.name));
    // Hashed with the name as it is stored, so "&amp;" stays "&amp;" here.
    const passwordHash = isOut(sourceId, m) ? undefined : smfPasswordHash({ passwd: m.passwd, password_salt: m.passwordSalt }, text.fix(m.name));
    book.add({
      sourceId, displayName: line(text.fix(m.shown)) || name, sourceUsername: name,
      ...(m.joinedAt > 0 ? { joinedAt: m.joinedAt } : {}), ...(passwordHash ? { passwordHash } : {}),
    });
  }
  return book;
}

/** Stream an SMF backup as bundle batches. */
export async function* readSmf(reopen, options = {}) {
  const { prefix, data, postColumns } = await firstPass(reopen, options);
  const text = textFixer(data);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  const places = new Places(data, text);
  places.all(out);
  listPrivateMessages(data.privateMessages, out);
  const orderer = new TopicOrderer();
  const ctx = { data, text, members: memberBook(data, text, clockOf(options)), places, orderer, out, titles: new Map(), base: siteBase(options.oldSiteUrl) };
  emitPolls(ctx);
  const emit = (posts) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set([`${prefix}messages`]), { onColumns: columnsNeeded(prefix, postColumns, "SMF") })) {
    const topic = data.topics.get(id(row, "id_topic", "ID_TOPIC"));
    if (topic) emit(convertPost(row, topic, ctx));
    else out.missing({ kind: "post", reason: "unsupported", sourceId: id(row, "id_msg", "ID_MSG"), detail: TOPIC_GONE_DETAIL });
    const full = out.take();
    if (full) yield full;
  }
  emit(orderer.finish((topicId) => {
    const t = data.topics.get(topicId);
    return { title: ctx.titles.get(topicId) ?? "", extras: t ? topicExtras(t, data) : {} };
  }));
  ctx.members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

/** The first post's subject is the topic's title. Until that one comes, an
 *  answer's "Re: title" is the best there is. */
function titleOf(row, topic, isFirst, ctx) {
  const subject = line(ctx.text.fix(str(row.subject)));
  if (isFirst) {
    // Only a first post that stays behind needs it later on (finish()).
    ctx.titles.delete(topic.id);
    return subject;
  }
  if (ctx.orderer.state(topic.id).started !== null) return "";
  if (!ctx.titles.has(topic.id)) ctx.titles.set(topic.id, subject.replace(/^(?:re|sv|aw|antw?)\s?:\s*/i, ""));
  return ctx.titles.get(topic.id);
}

function filesOf(postId, topic, place, rendered, ctx) {
  const all = ctx.data.attachments.get(postId) ?? [];
  if (all.length === 0) return { images: [], missing: [] };
  const mayLook = ctx.data.settings.get("attachmentEnable") !== "0" && ctx.places.may("view_attachments", topic.boardId);
  const named = all.map((a) => ({
    ...a, filename: decodeEntities(ctx.text.fix(a.filename)),
    url: ctx.base === undefined ? undefined : `${ctx.base}/index.php?action=dlattach;topic=${topic.id}.0;attach=${a.id};image`,
  }));
  const { images, missing } = attachmentParts(named.filter((a) => mayLook && !a.hidden), postId, place, rendered.hiddenFiles);
  const kept = named.filter((a) => !mayLook || a.hidden).map((a) => ({ kind: "file", reason: "unsupported", sourceId: postId, place, detail: `${a.filename} (${HIDDEN_DETAIL})` }));
  return { images, missing: [...missing, ...kept] };
}

function replyTarget(quoted, postId, topic) {
  if (quoted === undefined || quoted.post === postId || quoted.post === topic.firstPostId) return undefined;
  return quoted.topic === undefined || quoted.topic === topic.id ? quoted.post : undefined;
}

function convertPost(row, topic, ctx) {
  const { data, places, out, text } = ctx;
  const postId = id(row, "id_msg", "ID_MSG");
  const isFirst = postId === topic.firstPostId;
  if (places.isClosed(topic.boardId)) {
    out.missing(closedPostItem(postId, places.name(topic.boardId), places.detail(topic.boardId)));
    return [];
  }
  const place = places.use(topic.boardId, out);
  if (isFirst && (topic.isLink || (str(row.icon) === "moved" && topic.locked && topic.replies === 0))) {
    out.missing({ kind: "post", reason: "system_message", sourceId: postId, place: place.name, detail: MOVED_DETAIL });
    return [];
  }
  const title = titleOf(row, topic, isFirst, ctx);
  const extras = topicExtras(topic, data);
  const gone = () => (isFirst ? ctx.orderer.firstGone(topic.id, title, extras) : []);
  if (topic.hidden || isWaiting(row) || data.markedPosts.has(postId) || saysHidden(row, OWN_COLUMNS)) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: postId, place: place.name, detail: topic.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    if (isFirst) ctx.titles.set(topic.id, title);
    return gone();
  }
  const rendered = convertSmfText(text.fix(str(row.body)), { bbcode: data.settings.get("enableBBC") !== "0" });
  const { images, missing } = filesOf(postId, topic, place.name, rendered, ctx);
  [...missing, ...markupMissing(rendered, postId, place.name)].forEach((m) => out.missing(m));
  if (rendered.text === "" && images.length === 0 && !isFirst) {
    out.missing({ kind: "post", reason: "empty_message", sourceId: postId, place: place.name });
    out.hole(topic.id, postId, Number(postId));
    return [];
  }
  const member = id(row, "id_member", "ID_MEMBER");
  const name = line(text.fix(id(row, "poster_name", "posterName")));
  const isGuest = member === "" || member === "0";
  const editedAt = num(pick(row, "modified_time", "modifiedTime"));
  const replyToId = isFirst ? undefined : replyTarget(rendered.quoted, postId, topic);
  const post = {
    sourceId: postId,
    placeId: place.sourceId,
    authorId: isGuest ? ctx.members.use(guestId(name), name || "Guest", out) : ctx.members.use(member, name, out),
    createdAt: num(pick(row, "poster_time", "posterTime")),
    body: rendered.text,
    topicId: null,
    images,
    order: Number(postId),
    oldPaths: [`/index.php?topic=${topic.id}.msg${postId}`],
    ...(editedAt > 0 ? { editedAt } : {}),
    ...(replyToId !== undefined ? { replyToId } : {}),
  };
  return ctx.orderer.add(topic.id, topic.firstPostId, post, title, extras);
}
