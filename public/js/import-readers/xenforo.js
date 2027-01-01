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

// XenForo 2.x database export (phpMyAdmin / cPanel / mysqldump) -> bundle
// batches. Same two-pass shape as phpbb.js:
//   pass 1: xf_user, xf_node, xf_thread, xf_attachment, xf_attachment_data
//   pass 2: xf_post, streamed; each row out as one ImportPost or one
//           MissingItem of kind 'post'
//
//   node_type_id 'Forum' -> ImportPlace (parent 'Category' name as category);
//   'Page' nodes -> missing place (their text isn't a post); links skipped.
//   sticky -> pinned topic start; discussion_open 0 -> closed; redirect threads have no posts.
//   discussion_state / message_state other than 'visible' -> missing,
//   "hidden on old forum".
//   user_id 0 (guest or deleted member) -> a guest member by post username.
//   xf_user_authenticate -> passwordHash, as MyBB's merge system reads it
//   (boards/xenforo2/users.php and loginconvert.php, read 2026-12-31:
//   https://github.com/mybb/merge-system/tree/feature).
//   No passwordHash for a member XenForo kept out: is_banned 1 or a row in
//   user_ban (end_date 0 or still to come; one that ran out lets them in), and
//   a user_state of email_confirm, moderated, rejected or disabled: they had a
//   visitor's rights. After email_confirm_edit and email_bounce they were
//   members already, so those keep it. XenForo isn't public source; from
//   https://github.com/discourse/discourse/blob/main/script/import_scripts/xenforo.rb
//   https://github.com/WoltLab/com.woltlab.wcf.exporter XF2xExporter (is_banned)
//   https://xenforo.com/community/threads/user_state-other-than-valid-ignores-node-permissions.108145/
//   https://xenforo.com/community/threads/resolved-permanently-banned-shows-an-invalid-end-date.196229/
//   (all read 2026-12-31).
//   Attachments -> images from <oldSiteUrl>/attachments/<attachment_id>/.
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import { parseBbcode } from "./bbcode.js";
import { attachmentParts, Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, isStillOn, markupMissing, MemberBook, num, pickPrefix, siteBase, splitTable, str, TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer } from "./common.js";
import { CustomCodes, withoutHidden } from "./hidden-text.js";
import { renderTree } from "./markup.js";
import { withPasswordHash } from "./password-schemes.js";
import {
  closedBoardItem, ClosedBoards, closedPostItem, columnsNeeded, listPrivateMessages, needColumns, needPermissionTables, SeenColumns, XENFORO_PERMISSION_TABLES, XenforoGuest,
} from "./privacy.js";
import { rows } from "./sql-dump.js";

export const XENFORO_DEFAULT_PREFIX = "xf_";
const PASS1 = [...XENFORO_PERMISSION_TABLES, "conversation_message", "bb_code", "thread_redirect", "attachment_data", "attachment", "addon", "thread", "node", "user_authenticate", "user_ban", "user", "option"];
const CORE = ["post", "thread", "user"];
const ADDONS = { topic: ["thread_id"], post: ["post_id"], known: new Set([...PASS1, ...CORE]), types: { topic: "thread", post: "post" } };
/** Columns of the forum's own that the reader judges itself. */
const OWN_COLUMNS = new Set([]);
/** Who may read what stands in these. XenForo isn't public source: the names
 *  are the ones MyBB's merge system and WoltLab's exporter read
 *  (https://github.com/mybb/merge-system boards/xenforo2,
 *  https://github.com/WoltLab/com.woltlab.wcf.exporter XF2xExporter, read 2026-12-31). */
const RIGHT = ["user_id", "user_group_id", "permission_group_id", "permission_id", "permission_value"];
const COLUMNS = {
  have: { thread: ["node_id", "discussion_state"] },
  filled: { permission_entry: RIGHT, permission_entry_content: ["content_type", "content_id", ...RIGHT], node: ["node_id", "parent_node_id"] },
};
const POST_COLUMNS = { have: { post: ["message_state"] } };
const VISIBLE = "visible";
/** user_state of somebody who is, or was, a full member. */
const LET_IN = new Set(["valid", "email_confirm_edit", "email_bounce"]);
const NEWS_NAME = /announce|news|updates/i;
const SLUG_MAX = 80;
/** scheme_class without its "XF:" or "XenForo_Authentication_" -> whose hash it
 *  is. A member brought in from another forum keeps that forum's until they set
 *  a new password. From EQdkp Plus' open bridge (AGPL), read 2026-12-31:
 *  https://github.com/EQdkpPlus/core/blob/master/core/bridges/xenforo21.bridge.class.php */
const LOGINS = new Map(Object.entries({
  Core12: "xenforo", Core: "xenforo", vBulletin: "vbulletin", vBulletin5: "vbulletin", MyBb: "mybb", PhpBb3: "phpbb", SMF: "smf",
  IpsForums3x: "invision", IpsForums4x: "invision",
}));

export function convertXenforoText(text, codes = new CustomCodes()) {
  const { tree, count, files } = withoutHidden(parseBbcode(text, { codes, openHides: true }), codes);
  return { ...renderTree(tree), hiddenParts: count, hiddenFiles: files };
}

/** The text fields of PHP's serialize() of a flat array: a:1:{s:4:"hash";s:2:"ab";}
 *  Its lengths count bytes, which are characters in a hash or a salt. */
function serializedText(text) {
  const out = new Map();
  let at = text.indexOf("{") + 1;
  let key;
  while (at > 0 && at < text.length && text[at] !== "}") {
    const colon = text.indexOf(":", at + 2);
    const size = text.startsWith("s:", at) && colon !== -1 ? Number(text.slice(at + 2, colon)) : -1;
    const end = size >= 0 ? colon + 2 + size : text.indexOf(";", at);
    if (!Number.isInteger(end) || end === -1 || (size >= 0 && !text.startsWith('";', end))) return new Map();
    const value = size >= 0 ? text.slice(colon + 2, end) : null;
    if (key === undefined) key = value ?? "";
    else {
      if (value !== null) out.set(key, value);
      key = undefined;
    }
    at = end + (size >= 0 ? 2 : 1);
  }
  return out;
}

/** xf_user_authenticate: { hash } since 1.2 (bcrypt), { hash, salt } before; { token } from vBulletin 5. */
function xenforoPassword(row) {
  const engine = LOGINS.get(str(row.scheme_class).replace(/^(?:XF:|XenForo_Authentication_)/, ""));
  if (!engine) return {};
  const fields = serializedText(str(row.data));
  const hash = fields.get("hash") ?? fields.get("token") ?? "";
  const { passwordHash } = withPasswordHash(hash, engine, hash.startsWith("$2") ? {} : { salt: fields.get("salt") ?? "" });
  // SMF's hash has the name in it, as it was there.
  const name = engine === "smf" ? fields.get("username") : undefined;
  return passwordHash ? { passwordHash: { ...passwordHash, ...(name ? { name } : {}) } } : {};
}

/** XenForo-style URL slug: "My First Thread!" -> "my-first-thread". */
export function xfSlug(title) {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
}

function emptyCollected() {
  const nodes = new Map();
  return {
    users: new Map(), logins: new Map(), bans: new Map(), nodes, threads: new Map(), attachments: [], data: new Map(), stubs: new Map(), codes: new CustomCodes(),
    guest: new XenforoGuest((id) => nodes.get(id)?.parentId), addons: [], privateMessages: 0, markedPosts: new Set(),
  };
}

function collect(c, suffix, row) {
  if (suffix === "user") {
    c.users.set(str(row.user_id), {
      name: str(row.username), joinedAt: num(row.register_date), isBanned: num(row.is_banned) === 1, waits: row.user_state !== undefined && !LET_IN.has(str(row.user_state)),
    });
  } else if (suffix === "user_ban") {
    c.bans.set(str(row.user_id), num(row.end_date));
  } else if (suffix === "user_authenticate") {
    c.logins.set(str(row.user_id), xenforoPassword(row));
  } else if (suffix === "node") {
    c.nodes.set(str(row.node_id), {
      id: str(row.node_id), title: str(row.title), parentId: str(row.parent_node_id), type: str(row.node_type_id), word: str(row.node_name),
    });
  } else if (suffix === "thread") {
    if (str(row.discussion_type) === "redirect") return;
    c.threads.set(str(row.thread_id), {
      id: str(row.thread_id), nodeId: str(row.node_id), title: str(row.title), firstPostId: str(row.first_post_id),
      pinned: num(row.sticky) === 1, locked: str(row.discussion_open) === "0", hidden: str(row.discussion_state) !== VISIBLE || saysHidden(row, OWN_COLUMNS),
    });
  } else if (suffix === "attachment") {
    if (str(row.content_type) !== "post" || num(row.unassociated) === 1) return;
    c.attachments.push({ id: str(row.attachment_id), dataId: str(row.data_id), postId: str(row.content_id) });
  } else if (suffix === "attachment_data") {
    c.data.set(str(row.data_id), { filename: str(row.filename), size: num(row.file_size) });
  } else if (suffix === "thread_redirect") {
    const to = /^thread-(\d+)-/.exec(str(row.redirect_key))?.[1];
    if (to) c.stubs.set(to, [...(c.stubs.get(to) ?? []), str(row.thread_id)]);
  } else if (suffix === "option") {
    if (str(row.option_id) === "messagesPerPage") c.perPage = str(row.option_value);
  } else if (suffix === "bb_code") {
    c.codes.addXenforo(row);
  } else if (suffix === "addon") {
    if (num(row.active) === 1) c.addons.push({ id: str(row.addon_id), name: str(row.title) || str(row.addon_id) });
  } else if (suffix === "conversation_message") {
    c.privateMessages += 1;
  } else {
    c.guest.add(suffix, row);
  }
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
  const prefix = pickPrefix(tables, CORE, XENFORO_DEFAULT_PREFIX, "XenForo", options.prefix);
  needPermissionTables(tables, prefix, [...XENFORO_PERMISSION_TABLES, "node"], "XenForo");
  needColumns(seen, prefix, COLUMNS, "XenForo");
  const data = buckets.get(prefix) ?? emptyCollected();
  options.onAddons?.(tables.has(`${prefix}addon`) ? data.addons : null);
  hideMarked(data.threads, marks.marked("topic", prefix));
  data.markedPosts = marks.marked("post", prefix);
  const base = siteBase(options.oldSiteUrl);
  const attachments = new Map();
  for (const a of data.attachments) {
    const d = data.data.get(a.dataId);
    const list = attachments.get(a.postId) ?? [];
    list.push({
      id: a.id, filename: d?.filename ?? `attachment-${a.id}`, size: d?.size ?? 0, mime: "",
      url: base === undefined ? undefined : `${base}/attachments/${a.id}/`,
    });
    attachments.set(a.postId, list);
  }
  data.attachments = [];
  return { prefix, data, attachments };
}

function placeOf(node, nodes, id) {
  const name = node?.title || `Forum ${id}`;
  const parent = node ? nodes.get(node.parentId) : undefined;
  return {
    sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
    ...(parent ? { category: parent.title } : {}),
    ...(node?.word ? { slugs: [node.word] } : {}),
  };
}

function threadStartExtras(t, stubs) {
  const slug = xfSlug(t.title);
  const aliases = stubs.get(t.id);
  return {
    ...(aliases ? { sourceTopicAliases: aliases } : {}),
    ...(t.pinned ? { pinned: true } : {}),
    ...(t.locked ? { locked: true } : {}),
    oldPaths: [...(slug === "" ? [] : [`/threads/${slug}.${t.id}/`]), `/threads/${t.id}/`],
  };
}

/** Whom XenForo gave no more than a visitor's rights. */
const isKeptOut = ({ bans }, id, { isBanned, waits }, now) => waits || (bans.has(id) ? isStillOn(bans.get(id), now) : isBanned);

/** Stream a XenForo 2 export as bundle batches. */
export async function* readXenforo(reopen, options = {}) {
  const { prefix, data, attachments } = await firstPass(reopen, options);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  out.perPage(data.perPage);
  const members = new MemberBook();
  const now = clockOf(options);
  for (const [id, u] of data.users) {
    members.add({
      sourceId: id, displayName: u.name, sourceUsername: u.name, ...(u.joinedAt > 0 ? { joinedAt: u.joinedAt } : {}), ...(isKeptOut(data, id, u, now) ? {} : data.logins.get(id)),
    });
  }
  const sentPlaces = new Map();
  const usePlace = (id) => {
    let p = sentPlaces.get(id);
    if (!p) {
      p = placeOf(data.nodes.get(id), data.nodes, id);
      sentPlaces.set(id, p);
      out.place(p);
    }
    return p;
  };
  const closed = new ClosedBoards(data.nodes, (id, asParent) => data.guest.canRead(id, asParent));
  listPrivateMessages(data.privateMessages, out);
  for (const n of data.nodes.values()) {
    if (n.type === "Forum" && closed.has(n.id)) out.missing(closedBoardItem(n.id, n.title));
    else if (n.type === "Forum") usePlace(n.id);
    else if (n.type === "Page") out.missing({ kind: "place", reason: "unsupported", sourceId: n.id, place: n.title, detail: "page" });
  }
  const orderer = new TopicOrderer();
  const emit = (posts) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set([`${prefix}post`]), { onColumns: columnsNeeded(prefix, POST_COLUMNS, "XenForo") })) {
    const id = str(row.post_id);
    const thread = data.threads.get(str(row.thread_id));
    if (!thread) {
      out.missing({ kind: "post", reason: "unsupported", sourceId: id, detail: TOPIC_GONE_DETAIL });
    } else if (closed.has(thread.nodeId)) {
      out.missing(closedPostItem(id, data.nodes.get(thread.nodeId)?.title));
    } else {
      emit(convertPost(row, thread, usePlace(thread.nodeId), { members, attachments, stubs: data.stubs, codes: data.codes, markedPosts: data.markedPosts, orderer, out }));
    }
    const full = out.take();
    if (full) yield full;
  }
  emit(orderer.finish((threadId) => {
    const t = data.threads.get(threadId);
    return { title: t?.title ?? "", extras: t ? threadStartExtras(t, data.stubs) : {} };
  }));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

function convertPost(row, thread, place, ctx) {
  const id = str(row.post_id);
  const isFirst = id === thread.firstPostId;
  const extras = threadStartExtras(thread, ctx.stubs);
  if (thread.hidden || str(row.message_state) !== VISIBLE || ctx.markedPosts.has(id) || saysHidden(row, OWN_COLUMNS)) {
    ctx.out.missing({ kind: "post", reason: "unsupported", sourceId: id, place: place.name, detail: thread.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return isFirst ? ctx.orderer.firstGone(thread.id, thread.title, extras) : [];
  }
  const rendered = convertXenforoText(str(row.message), ctx.codes);
  const { images, missing } = attachmentParts(ctx.attachments.get(id) ?? [], id, place.name, rendered.hiddenFiles);
  const extra = [...missing, ...markupMissing(rendered, id, place.name)];
  if (rendered.text === "" && images.length === 0 && !isFirst) {
    ctx.out.missing({ kind: "post", reason: "empty_message", sourceId: id, place: place.name });
    ctx.out.hole(thread.id, id, num(row.post_date));
    extra.forEach((m) => ctx.out.missing(m));
    return [];
  }
  extra.forEach((m) => ctx.out.missing(m));
  const userId = str(row.user_id);
  const name = str(row.username);
  const authorId = userId === "" || userId === "0"
    ? ctx.members.use(guestId(name), name || "Guest", ctx.out)
    : ctx.members.use(userId, name, ctx.out);
  const editedAt = num(row.last_edit_date);
  const post = {
    sourceId: id,
    placeId: place.sourceId,
    authorId,
    createdAt: num(row.post_date),
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/posts/${id}/`],
    ...(editedAt > 0 ? { editedAt } : {}),
  };
  return ctx.orderer.add(thread.id, thread.firstPostId, post, thread.title, extras);
}
