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

// Vanilla Forums 2.x and later (up to the last open release) database export
// -> bundle batches. Close to mybb.js, with one pass more:
//   pass 1: users, categories, rights, files, polls and what every
//           discussion is, without its text, into maps
//   pass 2: the discussions' texts, each the start of its topic
//   pass 3: the comments, streamed
// The start of a topic isn't a comment here, and exports list "Comment"
// before "Discussion". Two passes would keep every comment in memory.
//
// What maps where:
//   Category -> ImportPlace; the parent's name is its `category`.
//   Discussion 12 -> the start, id "d-12" (comments count from 1 as well);
//   Announce -> pinned, Closed -> locked, Type "redirect" -> listed (moved).
//   Comment 34 -> a reply, id "34"; parentCommentID, or the first quote that
//   names a comment -> replyToId. Deleted ones (DateDeleted, format
//   "Deleted") -> "hidden on old forum".
//   Rows of the Log table were thrown away or never approved: one line says
//   how many.
//   User 0 -> a guest; Deleted=1 -> a former member, without a name.
//   Media + pictures inside the text -> images from <oldSiteUrl>/uploads/.
//   Password + HashMethod -> passwordHash (old-passwords.js), but not for a
//   member who is Banned (anything but 0) or whose roles all lack the right
//   Garden.SignIn.Allow, as banned members' and applicants' did in 2.0 (admins
//   need none). Since 2.1 applicants, and people who never confirmed their
//   address, could sign in, only not post: they keep it.
//
// Which plugins ran, and if the whole forum was private, stood in
// conf/config.php. A database never says, so the owner is always asked.
//
// Source: applications/vanilla/models (class.categorymodel.php,
// class.discussionmodel.php, class.commentmodel.php), applications/dashboard/
// models (class.permissionmodel.php, class.rolemodel.php) and settings/
// structure.php, https://github.com/prosembler/vanilla (a copy; the maker's own
// repository is closed now) and Vanilla 2.0 and 2.1, read 2026-12-31. Signing in:
// https://github.com/prosembler/vanilla/blob/master/applications/dashboard/controllers/class.entrycontroller.php
// and models/class.usermodel.php (getSession) beside it, same day.
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import { attachmentParts, Batcher, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, markupMissing, MemberBook, num, pickPrefix, shutOut, siteBase, splitTable, str, TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer } from "./common.js";
import { Encoding } from "./double-encoding.js";
import { flarumTime as utcTime } from "./flarum-markup.js";
import { CustomCodes } from "./hidden-text.js";
import { htmlText } from "./html-tree.js";
import { vanillaPasswordHash } from "./old-passwords.js";
import { closedBoardItem, closedPostItem, columnsNeeded, listPrivateMessages, needColumns, needPermissionTables, SeenColumns } from "./privacy.js";
import { rows } from "./sql-dump.js";
import { convertVanillaText } from "./vanilla-markup.js";

export const VANILLA_DEFAULT_PREFIX = "GDN_";
/** Table names are compared in small letters: Windows servers store them so. */
const PASS1 = ["conversationmessage", "discussionpolls", "permission", "discussion", "userrole", "category", "media", "poll", "user", "role", "log"];
const CORE = ["comment", "discussion", "user"];
/** Vanilla's own tables that end like one of those. */
const OTHERS = /(?:user|tag|activity|group|default)(?:discussion|comment|category|media)$/;
const KNOWN_TABLES = new Set([...PASS1, ...CORE, "userdiscussion", "usercomment", "tagdiscussion", "draft", "contentdraft"]);
const ADDONS = { topic: ["discussion_id"], post: ["comment_id"], known: KNOWN_TABLES };
/** Who may read what stands in these, in every version from 2.0.17 on
 *  (applications/vanilla/settings/structure.php, tags Vanilla_2.0.17.7,
 *  2.1.12p3, 2.8.3 and 2022.001-oss of https://github.com/prosembler/vanilla, read 2026-12-31). */
const COLUMNS = {
  have: { discussion: ["CategoryID"], permission: ["JunctionTable", "JunctionID"] },
  filled: { category: ["CategoryID"], discussion: ["DiscussionID"], permission: ["RoleID"], role: ["RoleID"] },
};
/** Before that (tag Vanilla_2.0.13) a category had only rights of its own: that same file turns
 *  the "CategoryID" its rows went by into "PermissionCategoryID". */
const SHARED_RIGHTS = { filled: { category: ["PermissionCategoryID"] } };
/** Without a type, a role that may sign in isn't the visitors' one. Tags Vanilla_2.3
 *  to 2024.021 have a Type (applications/dashboard/settings/structure.php), 2.2
 *  has PersonalInfo without one. */
const OLD_ROLES = { filled: { role: ["CanSession"] } };
/** Private groups were an add-on with a table of its own; no tag up to
 *  2022.001-oss gives a discussion a GroupID without it. */
const GROUPS = { have: { discussion: ["GroupID"] } };
const COMMENT_COLUMNS = { have: { comment: ["DateDeleted"] } };
const ROOT = "-1";
const NEWS_NAME = /announce|news|updates/i;
const LOG_ID = "log:*";
const LOGGED = new Set(["delete", "spam", "moderate", "pending", "ban"]);
const UPLOADED = /^(?:https?:)?\/\//i;

const small = new Map();
/** "DateDeleted" -> "date_deleted", as addon-marks.js knows its words. */
function snake(name) {
  let known = small.get(name);
  if (known === undefined) {
    known = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    small.set(name, known);
  }
  return known;
}

const snakeRow = (row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [snake(name), value]));

const telling = new Map();
/** Does the row say, in a column of its own, that visitors don't see it? */
function keptBack(row) {
  let look = null;
  for (const name in row) {
    let tells = telling.get(name);
    if (tells === undefined) {
      tells = saysHidden({ [snake(name)]: "1" }) || saysHidden({ [snake(name)]: "0" });
      telling.set(name, tells);
    }
    if (tells) (look ??= {})[snake(name)] = row[name];
  }
  return look !== null && saysHidden(look);
}

const VIEW = "Vanilla.Discussions.View";
/** 2.1 spells it both ways in its own setup. */
const mayEnter = (row) => num(row["Garden.SignIn.Allow"] ?? row["Garden.Signin.Allow"]) === 1;
const isSet = (value) => value !== null && value !== undefined && str(value) !== "" && str(value) !== "0";

/** What a signed-out visitor may read. Each category names the category whose
 *  rights it uses (PermissionCategoryID), -1 being the forum's own; only that
 *  one is asked, never the ones above it (CategoryModel, DiscussionModel). */
export class VanillaGuest {
  roles = new Set();
  /** From before roles had a type (2.2): what user 0 was given, else role 2. */
  oldRoles = new Set();
  /** Roles for people with an account. */
  signIn = new Set();
  typed = false;
  /** The column of Category that its rows go by. */
  goesBy = new Set();
  /** Category -> the roles that may read it. */
  readers = new Map();

  add(suffix, row) {
    if (suffix === "role") {
      if (row.Type !== undefined) this.typed = true;
      if (str(row.Type).toLowerCase() === "guest") this.roles.add(str(row.RoleID));
      if (num(row.CanSession) !== 0) this.signIn.add(str(row.RoleID));
    } else if (suffix === "userrole") {
      if (str(row.UserID) === "0" && isSet(row.RoleID)) this.oldRoles.add(str(row.RoleID));
    } else if (suffix === "permission") {
      if (str(row.JunctionTable).toLowerCase() !== "category") return;
      const id = str(row.JunctionID);
      this.goesBy.add(str(row.JunctionColumn));
      const list = this.readers.get(id) ?? new Set();
      this.readers.set(id, list);
      if (num(row[VIEW]) === 1) list.add(str(row.RoleID));
    }
  }

  opens(id) {
    const readers = this.readers.get(id);
    if (readers === undefined) return false;
    if (this.typed) return [...this.roles].some((role) => readers.has(role));
    return (this.oldRoles.size > 0 ? [...this.oldRoles] : ["2"]).some((role) => readers.has(role) && !this.signIn.has(role));
  }

  canRead(category) {
    const by = category.rightsOf;
    if (!isSet(by) || !this.opens(by)) return false;
    // Rights of its own that it doesn't use (yet): both must be open.
    return by !== ROOT || !this.readers.has(category.id) || this.opens(category.id);
  }
}

function emptyCollected() {
  return {
    users: new Map(), banned: new Set(), rolesOf: new Map(), signInRoles: new Set(), categories: new Map(), discussions: new Map(), aliases: new Map(), files: new Map(), polls: [], guest: new VanillaGuest(), codes: new CustomCodes(),
    encoding: new Encoding(), privateMessages: 0, logged: 0, markedPosts: new Set(),
  };
}

function collectUser(c, row) {
  const id = str(row.UserID);
  const name = str(row.Name);
  c.encoding.see(name);
  if (num(row.Deleted) === 1) return;
  if (isSet(row.Banned)) c.banned.add(id);
  const joinedAt = utcTime(str(row.DateFirstVisit)) ?? utcTime(str(row.DateInserted));
  const passwordHash = vanillaPasswordHash(row);
  c.users.set(id, { id, name, isAdmin: num(row.Admin) > 0, isBot: num(row.Admin) === 2, ...(joinedAt > 0 ? { joinedAt } : {}), ...(passwordHash ? { passwordHash } : {}) });
}

function collectFile(c, row) {
  const table = str(row.ForeignTable).toLowerCase();
  if ((table !== "discussion" && table !== "comment") || !isSet(row.ForeignID) || (row.Active !== undefined && row.Active !== null && num(row.Active) === 0)) return;
  const post = table === "discussion" ? startId(row.ForeignID) : str(row.ForeignID);
  c.files.set(post, [...(c.files.get(post) ?? []), { id: str(row.MediaID), filename: str(row.Name), size: num(row.Size), mime: str(row.Type), path: str(row.Path) }]);
}

const startId = (id) => `d-${str(id)}`;

function collect(c, suffix, row) {
  if (suffix === "user") collectUser(c, row);
  else if (suffix === "category") {
    const id = str(row.CategoryID);
    const name = str(row.Name);
    c.encoding.see(name);
    c.categories.set(id, {
      id, name, word: str(row.UrlCode), parentId: str(row.ParentCategoryID), rightsOf: row.PermissionCategoryID === undefined ? id : str(row.PermissionCategoryID),
      isHeading: str(row.DisplayAs).toLowerCase() === "heading", hidden: keptBack(row),
    });
  } else if (suffix === "discussion") {
    const title = str(row.Name);
    const isMoved = str(row.Type).toLowerCase() === "redirect";
    c.encoding.see(title);
    c.discussions.set(str(row.DiscussionID), {
      id: str(row.DiscussionID), categoryId: str(row.CategoryID), title, pinned: num(row.Announce) > 0, locked: num(row.Closed) === 1,
      hidden: keptBack(row), inGroup: isSet(row.GroupID), moved: isMoved,
    });
    // What a move leaves behind is a link to the real one (class.moderationcontroller.php).
    const target = isMoved ? /href=["'][^"']*\/discussion\/(\d+)/i.exec(str(row.Body))?.[1] : undefined;
    if (target) c.aliases.set(target, [...(c.aliases.get(target) ?? []), str(row.DiscussionID)]);
  } else if (suffix === "media") collectFile(c, row);
  else if (suffix === "poll" || suffix === "discussionpolls") c.polls.push({ id: str(row.PollID), discussionId: str(row.DiscussionID), question: str(row.Name ?? row.Text) });
  else if (suffix === "conversationmessage") c.privateMessages += 1;
  else if (suffix === "log") {
    if (LOGGED.has(str(row.Operation).toLowerCase()) && /^(?:discussion|comment)$/i.test(str(row.RecordType))) c.logged += 1;
  } else {
    if (suffix === "userrole") c.rolesOf.set(str(row.UserID), [...(c.rolesOf.get(str(row.UserID)) ?? []), str(row.RoleID)]);
    if (suffix === "permission" && mayEnter(row)) c.signInRoles.add(str(row.RoleID));
    c.guest.add(suffix, row);
  }
}

/** Whom Vanilla wouldn't sign in. A right that nobody has says nothing. */
function isKeptOut({ banned, rolesOf, signInRoles }, id, isAdmin) {
  if (banned.has(id)) return true;
  return !isAdmin && signInRoles.size > 0 && rolesOf.has(id) && !rolesOf.get(id).some((role) => signInRoles.has(role));
}

async function firstPass(reopen, options) {
  const tables = new Set();
  const names = new Map();
  const buckets = new Map();
  const seen = new SeenColumns();
  const given = options.prefix?.toLowerCase();
  const marks = new AddonMarks(ADDONS);
  const whereIs = (table) => (OTHERS.test(table) ? null : splitTable(table, PASS1, given));
  const see = (t) => {
    tables.add(t.toLowerCase());
    names.set(t.toLowerCase(), t);
  };
  const want = (t) => whereIs(t.toLowerCase()) !== null || marks.wants(t.toLowerCase());
  const onCreateTable = (t, columns) => {
    see(t);
    marks.create(t.toLowerCase(), columns.map(snake));
  };
  const onColumns = (t, columns, nulls) => seen.hear(t.toLowerCase(), columns, nulls);
  for await (const { table: typed, row } of rows(reopen(), want, { onCreateTable, onColumns })) {
    const table = typed.toLowerCase();
    if (!tables.has(table)) see(typed);
    if (marks.wants(table)) marks.add(table, snakeRow(row));
    const where = whereIs(table);
    if (!where) continue;
    let c = buckets.get(where.prefix);
    if (!c) {
      c = emptyCollected();
      buckets.set(where.prefix, c);
    }
    collect(c, where.suffix, row);
  }
  const prefix = pickPrefix(tables, CORE, VANILLA_DEFAULT_PREFIX.toLowerCase(), "Vanilla", given);
  needPermissionTables(tables, prefix, ["permission", "role", "category"], "Vanilla");
  options.onAddons?.(null);
  const data = buckets.get(prefix) ?? emptyCollected();
  needColumns(seen, prefix, COLUMNS, "Vanilla");
  if (![...data.guest.goesBy].every((name) => name === "CategoryID")) needColumns(seen, prefix, SHARED_RIGHTS, "Vanilla");
  if (!data.guest.typed && seen.has(`${prefix}role`, "PersonalInfo")) needColumns(seen, prefix, OLD_ROLES, "Vanilla");
  if (tables.has(`${prefix}group`)) needColumns(seen, prefix, GROUPS, "Vanilla");
  hideMarked(data.discussions, marks.marked("topic", prefix));
  data.markedPosts = marks.marked("post", prefix);
  return { data, prefix, tableOf: (suffix) => new Set([names.get(prefix + suffix)]) };
}

class Places {
  sent = new Map();
  data;
  constructor(data) {
    this.data = data;
  }

  isClosed(id) {
    const category = this.data.categories.get(id);
    return id === ROOT || !category || category.hidden || !this.data.guest.canRead(category);
  }

  name(id) {
    return htmlText(this.data.encoding.mend(this.data.categories.get(id)?.name || `Category ${id}`));
  }

  /** All of them up front, so empty and private ones still show in the
   *  report. */
  all(out) {
    for (const { id, isHeading } of this.data.categories.values()) {
      if (id === ROOT) continue;
      if (this.isClosed(id)) out.missing(closedBoardItem(id, this.name(id)));
      else if (!isHeading) this.use(id, out);
    }
  }

  use(id, out) {
    const known = this.sent.get(id);
    if (known) return known;
    const parentId = this.data.categories.get(id)?.parentId ?? "";
    const name = this.name(id);
    const word = this.data.categories.get(id)?.word;
    const place = {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
      ...(this.data.categories.has(parentId) && !this.isClosed(parentId) ? { category: this.name(parentId) } : {}),
      ...(word ? { slugs: [word] } : {}),
    };
    this.sent.set(id, place);
    out.place(place);
    return place;
  }
}

const startExtras = (d, { data }) => ({ ...(data.aliases.has(d.id) ? { sourceTopicAliases: data.aliases.get(d.id) } : {}), ...(d.pinned ? { pinned: true } : {}), ...(d.locked ? { locked: true } : {}) });

function emitPolls(ctx) {
  for (const poll of ctx.data.polls) {
    const d = ctx.data.discussions.get(poll.discussionId);
    const sourceId = d ? startId(d.id) : `poll:${poll.id}`;
    if (!d || d.inGroup || ctx.places.isClosed(d.categoryId)) ctx.out.missing({ kind: "other", reason: "private_place", sourceId, detail: "poll" });
    else ctx.out.missing({ kind: "other", reason: "poll", sourceId, place: ctx.places.use(d.categoryId, ctx.out).name, detail: d.hidden ? HIDDEN_DETAIL : ctx.data.encoding.mend(poll.question).slice(0, 200) });
  }
}

/** Stream a Vanilla export as bundle batches. */
export async function* readVanilla(reopen, options = {}) {
  const { data, prefix, tableOf } = await firstPass(reopen, options);
  const needed = columnsNeeded(prefix, COMMENT_COLUMNS, "Vanilla");
  const onColumns = (t, columns, nulls) => needed(t.toLowerCase(), columns, nulls);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  const members = new MemberBook();
  for (const { id, name, isAdmin, ...known } of data.users.values()) {
    const more = isKeptOut(data, id, isAdmin) ? shutOut(known) : known;
    const displayName = data.encoding.mend(name);
    members.add({ sourceId: id, displayName, sourceUsername: displayName, ...more, isBot: more.isBot || undefined });
  }
  const places = new Places(data);
  places.all(out);
  listPrivateMessages(data.privateMessages, out);
  if (data.logged > 0) out.missing({ kind: "other", reason: "unsupported", sourceId: LOG_ID, detail: `deleted or never approved on old forum: ${data.logged}` });
  const ctx = { data, members, places, orderer: new TopicOrderer(), out, base: siteBase(options.oldSiteUrl) };
  emitPolls(ctx);

  for (const [table, convert] of [["discussion", convertStart], ["comment", convertComment]]) {
    for await (const { row } of rows(reopen(), tableOf(table), { onColumns })) {
      convert(row, ctx).forEach((post) => out.post(post));
      const full = out.take();
      if (full) yield full;
    }
  }
  ctx.orderer.finish((id) => {
    const d = data.discussions.get(id);
    return { title: titleOf(d, ctx), extras: startExtras(d, ctx) };
  }).forEach((post) => out.post(post));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

const titleOf = (d, ctx) => htmlText(ctx.data.encoding.mend(d.title));

/** Why this post can't come because of where it stands, or null. */
function closedReason(id, d, ctx) {
  if (!d) return { kind: "post", reason: "unsupported", sourceId: id, detail: TOPIC_GONE_DETAIL };
  if (d.inGroup || ctx.places.isClosed(d.categoryId)) return closedPostItem(id, ctx.places.name(d.categoryId));
  if (d.hidden) return { kind: "post", reason: "unsupported", sourceId: id, place: ctx.places.use(d.categoryId, ctx.out).name, detail: TOPIC_HIDDEN_DETAIL };
  return null;
}

function convertStart(row, ctx) {
  const d = ctx.data.discussions.get(str(row.DiscussionID));
  const id = startId(row.DiscussionID);
  const closed = d?.moved ? { kind: "post", reason: "system_message", sourceId: id, detail: "topic moved" } : closedReason(id, d, ctx);
  if (closed) {
    ctx.out.missing(closed);
    return [];
  }
  const { post } = convertBody(row, id, d, ctx);
  return ctx.orderer.add(d.id, id, post, titleOf(d, ctx), startExtras(d, ctx));
}

function convertComment(row, ctx) {
  const id = str(row.CommentID);
  const under = str(row.parentRecordType).toLowerCase();
  if (under !== "" && under !== "discussion") {
    ctx.out.missing(closedPostItem(id, undefined));
    return [];
  }
  const d = ctx.data.discussions.get(isSet(row.DiscussionID) ? str(row.DiscussionID) : str(row.parentRecordID));
  const closed = closedReason(id, d, ctx);
  if (closed) {
    ctx.out.missing(closed);
    return [];
  }
  const place = ctx.places.use(d.categoryId, ctx.out);
  if (str(row.Format).toLowerCase() === "deleted" || ctx.data.markedPosts.has(id) || keptBack(row)) {
    ctx.out.missing({ kind: "post", reason: "unsupported", sourceId: id, place: place.name, detail: HIDDEN_DETAIL });
    return [];
  }
  const { post, replyTo } = convertBody(row, id, d, ctx);
  if (post.body === "" && post.images.length === 0) {
    ctx.out.missing({ kind: "post", reason: "empty_message", sourceId: id, place: place.name });
    ctx.out.hole(d.id, id, post.createdAt);
    return [];
  }
  const parent = isSet(row.parentCommentID) ? str(row.parentCommentID) : replyTo;
  return ctx.orderer.add(d.id, startId(d.id), { ...post, ...(parent !== undefined && parent !== id ? { replyToId: parent } : {}) }, titleOf(d, ctx), startExtras(d, ctx));
}

function authorOf(row, ctx) {
  const id = str(row.InsertUserID);
  if (!isSet(id)) {
    const name = ctx.data.encoding.mend(str(row.GuestName));
    return ctx.members.use(guestId(name), name || "Guest", ctx.out);
  }
  return ctx.members.use(id, "", ctx.out);
}

/** A row of Media as an attachment. "~cf/..." and the like stood on a storage
 *  service that only config.php knew. */
function mediaFile({ path, ...file }, base) {
  if (UPLOADED.test(path)) return { ...file, url: path.startsWith("//") ? `https:${path}` : path };
  if (path === "" || /^[~{]/.test(path)) return { ...file, url: undefined };
  const at = `/uploads/${path.replace(/^\/+/, "").replace(/^uploads\//, "")}`;
  return { ...file, at, url: base === undefined ? undefined : base + at.split("/").map((part) => encodeURIComponent(decodeSafe(part))).join("/") };
}

function decodeSafe(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function convertBody(row, id, d, ctx) {
  const place = ctx.places.use(d.categoryId, ctx.out);
  const rendered = convertVanillaText(ctx.data.encoding.mend(str(row.Body)), str(row.Format), ctx.convert ??= { base: ctx.base, codes: ctx.data.codes });
  const media = (ctx.data.files.get(id) ?? []).map((file) => mediaFile(file, ctx.base));
  const listed = new Set(media.flatMap((file) => [file.at, file.url]));
  const files = [...media, ...rendered.files.filter((file) => !listed.has(file.id) && !listed.has(file.url))];
  const { images, missing } = attachmentParts(files, id, place.name, rendered.hiddenFiles);
  [...missing, ...markupMissing(rendered, id, place.name)].forEach((item) => ctx.out.missing(item));
  const createdAt = utcTime(str(row.DateInserted)) ?? 0;
  const editedAt = utcTime(str(row.DateUpdated)) ?? 0;
  const post = {
    sourceId: id,
    placeId: place.sourceId,
    authorId: authorOf(row, ctx),
    createdAt,
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [id === startId(d.id) ? `/discussion/${d.id}` : `/discussion/comment/${id}`],
    ...(editedAt > createdAt ? { editedAt } : {}),
  };
  return { post, replyTo: rendered.replyTo };
}
