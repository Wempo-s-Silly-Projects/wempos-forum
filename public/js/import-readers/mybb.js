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

// MyBB 1.8 database export (phpMyAdmin / cPanel / mysqldump) -> bundle
// batches. Same two-pass shape as phpbb.js:
//   pass 1: users, forums, threads, attachments, polls (small) into maps
//   pass 2: posts, streamed; each row out as exactly one ImportPost or one
//           MissingItem of kind 'post'
//
// What maps where:
//   forums type 'f' -> ImportPlace, parent 'c' category name as `category`;
//   forums with a `linkto` address are links, skipped.
//   threads sticky -> pinned topic start; closed "1", or a forum with open 0 ->
//   closed topic; "moved|N" redirect threads have no
//   posts and are skipped. visible 0 (unapproved) / -1 (soft deleted) on a
//   thread or post -> missing, "hidden on old forum".
//   uid 0 (guest or deleted member) -> a guest member by post username.
//   usergroup 7 (banned) members still come: their posts are history. Their
//   passwordHash doesn't: MyBB signed them in, but to a group that opens
//   nothing. Kept out are members in a group with isbannedgroup 1, and coppauser
//   1 (a parent has yet to agree). A ban that ran out (`banned`.lifted) puts them
//   back in `oldgroup`, so that one counts. MyBB looks at that row only for
//   somebody whose first group is a banned one: an admin who moves a member back
//   by hand leaves it there. "Awaiting activation" (group 5) could sign in and read, only not
//   post, so they keep their password. Read 2026-12-31:
//   https://github.com/mybb/mybb/blob/feature/inc/class_session.php (load_user)
//   https://github.com/mybb/mybb/blob/feature/member.php (do_login)
//   https://github.com/mybb/mybb/blob/feature/install/resources/usergroups.xml
//   posts.replyto, or the first [quote pid=N] in the same thread -> replyToId.
//   attachments -> images from <oldSiteUrl>/attachment.php?aid=N.
//   polls -> one MissingItem 'poll' per poll.
//   password + salt -> passwordHash 'mybb-md5' (md5(md5(salt) . md5(pw)));
//   a "$2y$" hash (newer installs) -> 'bcrypt'.
import { mybbPlugins } from "./addons.js";
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import { parseBbcode } from "./bbcode.js";
import { attachmentParts, Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, isStillOn, markupMissing, MemberBook, num, pickPrefix, shutOut, siteBase, splitTable, str, TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer } from "./common.js";
import { CustomCodes, withoutHidden } from "./hidden-text.js";
import { htmlToMarkup, visibleHtml } from "./html-text.js";
import { renderTree } from "./markup.js";
import { withPasswordHash } from "./password-schemes.js";
import {
  closedBoardItem, ClosedBoards, closedPostItem, columnsNeeded, isShown, listPrivateMessages, MYBB_PERMISSION_TABLES, MybbGuest, needColumns, needPermissionTables, SeenColumns,
} from "./privacy.js";
import { rows } from "./sql-dump.js";

export const MYBB_DEFAULT_PREFIX = "mybb_";
const PASS1 = [...MYBB_PERMISSION_TABLES, "privatemessages", "attachments", "mycode", "forums", "threads", "polls", "users", "banned", "google_seo", "mgw_hide_tags", "settings", "datacache"];
const CORE = ["posts", "threads", "users"];
const ADDONS = { topic: ["tid", "thread_id"], post: ["pid", "post_id"], known: new Set([...PASS1, ...CORE]) };
/** Columns of the forum's own that the reader judges itself. */
const OWN_COLUMNS = new Set(["visible", "unapprovedposts", "deletedposts"]);
/** Who may read what stands in these (install/resources/mysql_db_tables.php of
 *  1.4, 1.6 and 1.8, https://github.com/mybb/mybb, read 2026-12-31). */
const COLUMNS = {
  have: { forums: ["type", "password", "active"], threads: ["visible"], attachments: ["visible"] },
  filled: { usergroups: ["gid", "canview", "canviewthreads"], forumpermissions: ["fid", "gid", "canview", "canviewthreads"], forums: ["fid", "pid"], threads: ["fid"] },
};
/** "Only their own threads" came with 1.6 and only a forum's own rights have
 *  it, never the group's. So did usergroups.canundovotes (same files). */
const SINCE_16 = { filled: { forumpermissions: ["canonlyviewownthreads"] } };
const POST_COLUMNS = { have: { posts: ["visible"] } };
/** mybb_google_seo.idtype for a thread. */
const SEO_THREAD = 4;
const SEO_SCHEME = "Thread-{url}";
const NEWS_NAME = /announce|news|updates/i;
const VIDEO = /\[video=([a-z0-9_]+)\]((?:(?!\[video=)[\s\S])*?)\[\/video\]/gi;

/** MyBB's stored password, for sign-in with the old password later. */
export function mybbPasswordHash(row) {
  const hash = str(row.password);
  return withPasswordHash(hash, "mybb", hash.startsWith("$2") ? {} : { salt: str(row.salt) }).passwordHash;
}

/** First [quote pid=N] in the post: the post it answers. */
function quotedPid(nodes) {
  for (const n of nodes) {
    if (typeof n === "string") continue;
    if (n.tag === "QUOTE" && /^\d+$/.test(n.attrs.pid ?? "")) return n.attrs.pid;
  }
  return undefined;
}

const CODE_TAG = /\[(\/?)(code|php)\]/gi;
const RAW_TAGS = new Set(["CODE", "PHP"]);
/** MyBB lets no page through with these; it prints them (class_parser.php). */
const PRINTED_TAGS = /<(\/?(?:base|meta|script|style)[^<>]*)>/gi;
const CODE_KEEP = "\u0003";
const ATTACHMENT_ID = /\[attachment=(\d+)\]/gi;

/** The text with its code blocks swapped for a mark, as MyBB does before
 *  anything else (class_parser.php), and the way back. */
function withoutCode(input) {
  const text = input.replaceAll(CODE_KEEP, "");
  const code = [];
  let out = "";
  let at = 0;
  let open = null;
  const closes = new Map();
  const tags = [...text.matchAll(CODE_TAG)].map((m) => ({ index: m.index, end: m.index + m[0].length, close: m[1] === "/", name: (m[2] ?? "").toLowerCase() }));
  for (const t of tags) if (t.close) closes.set(t.name, t.index);
  for (const t of tags) {
    if (open === null) {
      if (!t.close && (closes.get(t.name) ?? -1) > t.index) open = t;
    } else if (t.close && t.name === open.name) {
      out += `${text.slice(at, open.index)}${CODE_KEEP}${code.push(text.slice(open.index, t.end)) - 1}${CODE_KEEP}`;
      at = t.end;
      open = null;
    }
  }
  return {
    text: out + text.slice(at),
    back: (s) => s.replace(new RegExp(`${CODE_KEEP}(\\d+)${CODE_KEEP}`, "g"), (_m, i) => code[Number(i)] ?? ""),
  };
}

/** Converts one MyBB message (MyCode). [video=site]url[/video] becomes the
 *  plain link, listed as an embed. */
export function convertMybbText(text, options = {}) {
  const codes = options.codes ?? new CustomCodes();
  const boxes = codes.withoutBoxes(text.replace(/\r\n?/g, "\n"));
  const code = withoutCode(boxes.text);
  // A board with HTML switched on: what a browser showed of it, as markup.
  const page = options.html ? visibleHtml(code.text.replace(PRINTED_TAGS, "&lt;$1&gt;")) : { text: code.text, hidden: [] };
  const shown = codes.withoutPatterns(options.html ? htmlToMarkup(page.text) : page.text);
  const { tree, count, files } = withoutHidden(parseBbcode(code.back(shown.text), { codes, raw: RAW_TAGS }), codes);
  const cut = [...boxes.hidden, ...page.hidden, ...shown.hidden];
  for (const part of cut) for (const m of part.matchAll(ATTACHMENT_ID)) files.add(m[1] ?? "");
  const videos = [];
  const withLinks = (s) => s.replace(VIDEO, (_m, site, url) => {
    const u = url.trim();
    videos.push(/^https?:\/\//i.test(u) ? u : `${site.toLowerCase()}:${u}`);
    return /^https?:\/\//i.test(u) ? `\n${u}\n` : "";
  });
  const links = (nodes) => nodes.map((n) => {
    if (typeof n === "string") return withLinks(n);
    return RAW_TAGS.has(n.tag) ? n : { ...n, children: links(n.children) };
  });
  const r = renderTree(links(tree));
  const pid = quotedPid(tree);
  return { ...r, hiddenParts: count + cut.length, hiddenFiles: files, embeds: [...videos, ...r.embeds], ...(pid !== undefined ? { quotedPid: pid } : {}) };
}

function emptyCollected() {
  const forums = new Map();
  return {
    users: new Map(), groupsOf: new Map(), bans: new Map(), bannedGroups: new Set(), waiting: new Set(), forums, threads: new Map(), attachments: new Map(), hiddenAttachments: new Map(), polls: [], seoNames: new Map(), codes: new CustomCodes(),
    guest: new MybbGuest((id) => forums.get(id)?.parentId), plugins: undefined, privateMessages: 0, markedPosts: new Set(), mgwHideOff: false, seoScheme: SEO_SCHEME, seoLowercase: false,
  };
}

function collectUser(c, row) {
  const id = str(row.uid);
  const name = str(row.username);
  const joinedAt = num(row.regdate);
  const passwordHash = mybbPasswordHash(row);
  c.users.set(id, {
    sourceId: id, displayName: name, sourceUsername: name,
    ...(joinedAt > 0 ? { joinedAt } : {}), ...(passwordHash ? { passwordHash } : {}),
  });
  c.groupsOf.set(id, groupList(row.usergroup, row.additionalgroups));
  if (num(row.coppauser) === 1) c.waiting.add(id);
}

const groupList = (first, others) => `${str(first)},${str(others)}`.split(",").map((group) => group.trim()).filter(Boolean);

/** Whom MyBB wouldn't let sign in, or only to a page that says "banned". */
function isKeptOut({ groupsOf, bans, bannedGroups, waiting }, id, now) {
  if (waiting.has(id)) return true;
  const ban = bans.get(id);
  const isOn = ban !== undefined && isStillOn(ban.until, now);
  if (bannedGroups.size === 0) return isOn; // the backup doesn't say which groups are banned
  const groups = groupsOf.get(id);
  return (ban && !isOn && bannedGroups.has(groups[0]) ? ban.groups : groups).some((group) => bannedGroups.has(group));
}

function collectAttachment(c, row, base) {
  const postId = str(row.pid);
  if (postId === "" || postId === "0") return;
  const filename = str(row.filename);
  if (!isShown(row.visible)) {
    c.hiddenAttachments.set(postId, [...(c.hiddenAttachments.get(postId) ?? []), filename]);
    return;
  }
  const id = str(row.aid);
  const list = c.attachments.get(postId) ?? [];
  list.push({
    id, filename, size: num(row.filesize), mime: str(row.filetype),
    url: base === undefined ? undefined : `${base}/attachment.php?aid=${id}`,
  });
  c.attachments.set(postId, list);
}

function collect(c, suffix, row, base) {
  if (suffix === "users") {
    collectUser(c, row);
  } else if (suffix === "forums") {
    c.forums.set(str(row.fid), {
      id: str(row.fid), name: str(row.name), parentId: str(row.pid), type: str(row.type), isLink: str(row.linkto).trim() !== "",
      // Behind a password, or switched off for everyone.
      shut: row.password === null || str(row.password) !== "" || num(row.active) !== 1, html: num(row.allowhtml) === 1,
      takesNoPosts: str(row.open) === "0",
    });
  } else if (suffix === "threads") {
    if (str(row.closed).startsWith("moved|")) return;
    c.threads.set(str(row.tid), {
      id: str(row.tid), forumId: str(row.fid), title: str(row.subject), firstPostId: str(row.firstpost),
      pinned: num(row.sticky) === 1, locked: str(row.closed) === "1", hidden: !isShown(row.visible) || saysHidden(row, OWN_COLUMNS),
      byGuest: str(row.uid) === "0",
    });
  } else if (suffix === "attachments") {
    collectAttachment(c, row, base);
  } else if (suffix === "polls") {
    c.polls.push({ id: str(row.pid), threadId: str(row.tid), question: str(row.question) });
  } else if (suffix === "google_seo") {
    const id = str(row.id);
    if (num(row.idtype) === SEO_THREAD && str(row.url) !== "") c.seoNames.set(id, [...(c.seoNames.get(id) ?? []), str(row.url)]);
  } else if (suffix === "mycode") {
    c.codes.addMybb(row);
  } else if (suffix === "datacache") {
    if (str(row.title) === "plugins") c.plugins = str(row.cache);
  } else if (suffix === "mgw_hide_tags") {
    c.codes.addMgwHide(row);
  } else if (suffix === "settings") {
    if (str(row.name) === "mgw_hide_enabled") c.mgwHideOff = num(row.value) !== 1;
    if (str(row.name) === "postsperpage") c.perPage = str(row.value);
    if (str(row.name) === "google_seo_url_lowercase") c.seoLowercase = num(row.value) === 1;
    if (str(row.name) === "google_seo_url_threads" && str(row.value).includes("{url}")) c.seoScheme = str(row.value);
  } else if (suffix === "privatemessages") {
    c.privateMessages += 1;
  } else if (suffix === "banned") {
    c.bans.set(str(row.uid), { until: num(row.lifted), groups: groupList(row.oldgroup, row.oldadditionalgroups) });
  } else {
    if (suffix === "usergroups" && num(row.isbannedgroup) === 1) c.bannedGroups.add(str(row.gid));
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
  const prefix = pickPrefix(tables, CORE, MYBB_DEFAULT_PREFIX, "MyBB", options.prefix);
  needPermissionTables(tables, prefix, [...MYBB_PERMISSION_TABLES, "forums"], "MyBB");
  needColumns(seen, prefix, COLUMNS, "MyBB");
  if (seen.has(`${prefix}usergroups`, "canundovotes") || seen.has(`${prefix}forumpermissions`, "canonlyviewownthreads")) needColumns(seen, prefix, SINCE_16, "MyBB");
  const data = buckets.get(prefix) ?? emptyCollected();
  options.onAddons?.(mybbPlugins(data.plugins));
  hideMarked(data.threads, marks.marked("topic", prefix));
  data.markedPosts = marks.marked("post", prefix);
  if (data.mgwHideOff) data.codes.mgwHideOff();
  return { prefix, data };
}

class Places {
  sent = new Map();
  forums;
  closed;
  closedToGuestThreads;
  constructor(forums, guest) {
    this.forums = forums;
    const boards = (byGuest) => new ClosedBoards(forums, (id, asParent) => forums.get(id)?.shut !== true && (asParent || guest.canRead(id, byGuest)));
    this.closed = boards(false);
    this.closedToGuestThreads = boards(true);
  }

  /** showthread.php opens nothing in a category, only in a forum. */
  isClosed(id) {
    return this.forums.get(id)?.type !== "f" || this.closed.has(id);
  }

  /** "Only your own threads": a guest's threads are every guest's own, as
   *  both have number 0 (showthread.php compares the two). */
  hides(thread) {
    return this.forums.get(thread.forumId)?.type !== "f" || (thread.byGuest ? this.closedToGuestThreads : this.closed).has(thread.forumId);
  }

  allowsHtml(id) {
    return this.forums.get(id)?.html === true;
  }

  name(id) {
    return this.forums.get(id)?.name || `Forum ${id}`;
  }

  /** All real forums up front, so empty and private ones still show in the
   *  report. */
  all(out) {
    for (const f of this.forums.values()) {
      if (f.type !== "f" || f.isLink) continue;
      if (this.isClosed(f.id)) out.missing(closedBoardItem(f.id, this.name(f.id)));
      else this.use(f.id, out);
    }
  }

  use(id, out) {
    const known = this.sent.get(id);
    if (known) return known;
    const f = this.forums.get(id);
    const name = this.name(id);
    const parent = f ? this.forums.get(f.parentId) : undefined;
    const p = {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
      ...(parent && !this.closed.has(parent.id) ? { category: parent.name } : {}),
    };
    this.sent.set(id, p);
    out.place(p);
    return p;
  }
}

function threadStartExtras(t, data) {
  const seoPaths = (data.seoNames.get(t.id) ?? []).map((name) => data.seoScheme.replaceAll("{url}", () => (data.seoLowercase ? name.toLowerCase() : name)).replace(/^\/+|\/+$/g, ""));
  return {
    ...(seoPaths.length > 0 ? { sourceTopicAliases: seoPaths.map((path) => `path:${path}`) } : {}),
    ...(t.pinned ? { pinned: true } : {}),
    ...(t.locked || data.forums.get(t.forumId)?.takesNoPosts ? { locked: true } : {}),
    oldPaths: [`/showthread.php?tid=${t.id}`, `/thread-${t.id}.html`],
  };
}

function emitPolls(ctx) {
  for (const poll of ctx.data.polls) {
    const t = ctx.data.threads.get(poll.threadId);
    if (t && ctx.places.hides(t)) {
      ctx.out.missing({ kind: "other", reason: "private_place", sourceId: t.firstPostId, place: ctx.places.name(t.forumId), detail: "poll" });
      continue;
    }
    const place = t ? ctx.places.use(t.forumId, ctx.out).name : undefined;
    ctx.out.missing({
      kind: "other", reason: "poll", sourceId: t?.firstPostId || `poll:${poll.id}`,
      ...(place !== undefined ? { place } : {}), detail: poll.question.slice(0, 200),
    });
  }
}

/** Stream a MyBB 1.8 export as bundle batches. */
export async function* readMybb(reopen, options = {}) {
  const { prefix, data } = await firstPass(reopen, options);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  out.perPage(data.perPage);
  const members = new MemberBook();
  const now = clockOf(options);
  for (const [id, m] of data.users) members.add(isKeptOut(data, id, now) ? shutOut(m) : m);
  const places = new Places(data.forums, data.guest);
  places.all(out);
  listPrivateMessages(data.privateMessages, out);
  const orderer = new TopicOrderer();
  const ctx = { data, members, places, orderer, out };
  emitPolls(ctx);
  const emit = (posts) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set([`${prefix}posts`]), { onColumns: columnsNeeded(prefix, POST_COLUMNS, "MyBB") })) {
    const id = str(row.pid);
    const thread = data.threads.get(str(row.tid));
    if (!thread) {
      out.missing({ kind: "post", reason: "unsupported", sourceId: id, detail: TOPIC_GONE_DETAIL });
    } else {
      emit(convertPost(row, thread, ctx));
    }
    const full = out.take();
    if (full) yield full;
  }
  emit(orderer.finish((threadId) => {
    const t = data.threads.get(threadId);
    return { title: t?.title ?? "", extras: t ? threadStartExtras(t, data) : {} };
  }));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

function authorOf(row, ctx) {
  const uid = str(row.uid);
  const name = str(row.username);
  if (uid === "" || uid === "0") return ctx.members.use(guestId(name), name || "Guest", ctx.out);
  return ctx.members.use(uid, name, ctx.out);
}

function replyTarget(row, thread, quoted) {
  const replyto = str(row.replyto);
  if (replyto !== "" && replyto !== "0" && replyto !== thread.firstPostId) return replyto;
  return quoted !== undefined && quoted !== str(row.pid) && quoted !== thread.firstPostId ? quoted : undefined;
}

function convertPost(row, thread, ctx) {
  const id = str(row.pid);
  const isFirst = id === thread.firstPostId;
  if (ctx.places.hides(thread)) {
    ctx.out.missing(closedPostItem(id, ctx.places.name(thread.forumId)));
    return [];
  }
  const place = ctx.places.use(thread.forumId, ctx.out);
  const extras = threadStartExtras(thread, ctx.data);
  const postHidden = !isShown(row.visible)
    || ctx.data.markedPosts.has(id) || saysHidden(row, OWN_COLUMNS);
  if (thread.hidden || postHidden) {
    ctx.out.missing({ kind: "post", reason: "unsupported", sourceId: id, place: place.name, detail: thread.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return isFirst ? ctx.orderer.firstGone(thread.id, thread.title, extras) : [];
  }
  const rendered = convertMybbText(str(row.message), { codes: ctx.data.codes, html: ctx.places.allowsHtml(thread.forumId) });
  const { images, missing } = attachmentParts(ctx.data.attachments.get(id) ?? [], id, place.name, rendered.hiddenFiles);
  const hiddenFiles = (ctx.data.hiddenAttachments.get(id) ?? [])
    .map((f) => ({ kind: "file", reason: "unsupported", sourceId: id, place: place.name, detail: `${f} (${HIDDEN_DETAIL})` }));
  const extra = [...missing, ...hiddenFiles, ...markupMissing(rendered, id, place.name)];
  extra.forEach((m) => ctx.out.missing(m));
  if (rendered.text === "" && images.length === 0 && !isFirst) {
    ctx.out.missing({ kind: "post", reason: "empty_message", sourceId: id, place: place.name });
    ctx.out.hole(thread.id, id, num(row.dateline));
    return [];
  }
  const editedAt = num(row.edittime);
  const replyToId = isFirst ? undefined : replyTarget(row, thread, rendered.quotedPid);
  const post = {
    sourceId: id,
    placeId: place.sourceId,
    authorId: authorOf(row, ctx),
    createdAt: num(row.dateline),
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/showthread.php?pid=${id}`, `/post-${id}.html`],
    ...(editedAt > 0 ? { editedAt } : {}),
    ...(replyToId !== undefined ? { replyToId } : {}),
  };
  return ctx.orderer.add(thread.id, thread.firstPostId, post, thread.title, extras);
}
