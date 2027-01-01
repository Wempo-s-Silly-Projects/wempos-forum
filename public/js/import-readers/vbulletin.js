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

// vBulletin 3, 4, 5 and 6 database export (mysqldump / phpMyAdmin / cPanel) ->
// bundle batches. Same two-pass shape as mybb.js.
//
// vBulletin isn't public source. What the tables mean comes from other
// people's open converters and vBulletin's own manual, all read 2026-12-31:
//   https://github.com/discourse/discourse script/import_scripts/vbulletin.rb, vbulletin5.rb
//   https://github.com/WoltLab/com.woltlab.wcf.exporter VB3or4xExporter, VB5xExporter
//   https://github.com/mybb/merge-system boards/vbulletin3, 4, 5
//   https://www.vbulletin.com/docs/html/main/forum_add_forum (forum passwords,
//     inactive forums) and /usergroup_managing_forum_ (inherited permissions)
//
// vBulletin 3 and 4 (forum, thread and post tables):
//   thread.open 0 closed, 10 a "moved to" stub whose real thread is in pollid;
//   thread.visible and post.visible 0 waiting for a moderator, 1 shown, 2
//   deleted; older versions list deleted ones in deletionlog instead.
//   [QUOTE=name;12] or post.parentid -> replyToId.
// vBulletin 5 and 6 (node, text and channel tables): boards, topics, replies,
//   comments and files are all nodes under each other. The nodes come in
//   pass 1 (a few bytes each), the words (text) in pass 2.
//   Only what sits under the forum root comes; blogs, groups, articles
//   and profile messages are listed as left out.
// All versions: "Users to be Globally Ignored" (Tachy Goes to Coventry), the
//   setting "globalignore", is a list of member numbers with spaces between
//   them. Only staff saw what those wrote, so it stays behind. (Name:
//   https://vb5support.com/administration/AdminCP/settings/Options/user-banning-options,
//   form: https://www.vbulletin.com/docs/html/main/vboptions_group_banning)
// Passwords of members the old forum kept out stay behind: a row in userban
//   (liftdate 0 or still to come), a usergroup that is marked as banned, and
//   groups 3 and 4 (e-mail not confirmed; waiting for a moderator or a parent).
//   A ban that ran out puts them back in userban.usergroupid, so that one
//   counts. "Is not banned" is bit 32 of usergroup.genericoptions; up to 3.5 the
//   bit said the opposite, so a group is compared with group 2, the ordinary
//   members. What groups 3 and 4 could still do after signing in isn't written
//   down anywhere public, so they count as kept out. Read 2026-12-31:
//   https://gist.github.com/iovino/6299293 (is_banned_group)
//   https://github.com/WoltLab/com.woltlab.wcf.exporter VB3or4xExporter, VB5xExporter (userban.liftdate)
//   https://github.com/mybb/merge-system boards/vbulletin3 (which group is which)
//   https://www.vbulletin.com/docs/html/main/usergroup_management
import { ClosedBoards, columnsNeeded, isKept, isShown, listPrivateMessages, needColumns, needPermissionTables, SeenColumns } from "./privacy.js";
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import { UNLISTED_ADDONS } from "./addons.js";
import { parseBbcode } from "./bbcode.js";
import { Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, isStillOn, MemberBook, num, pickPrefix, shutOut, siteBase, splitTable, str, TopicOrderer } from "./common.js";
import { CustomCodes, withoutHidden } from "./hidden-text.js";
import { htmlToMarkup, visibleHtml } from "./html-text.js";
import { decodeEntities, renderTree, textOf } from "./markup.js";
import { BoardPlaces, OldCharset, sendPoll, sendPost, topicExtras, withoutCode } from "./mysql-forum.js";
import { rows } from "./sql-dump.js";

export const VBULLETIN_DEFAULT_PREFIX = "";
/** Longest first where one name ends in another. */
const PASS1 = ["forumpermission", "postedithistory", "deletionlog", "contenttype", "attachment", "usergroup", "language", "redirect", "videoitem", "permission",
  "channel", "product", "setting", "editlog", "userban", "bbcode", "plugin", "pmtext", "thread", "attach", "forum", "photo", "poll", "hook", "link", "node", "user"];
const CORE = ["post", "thread", "user", "forum"];
const CORE5 = ["channel", "node", "text", "user"];
const OWN_TABLES = new Set([...PASS1, ...CORE, ...CORE5, "moderation", "threadread", "threadrate", "subscribethread", "subscribediscussion", "sentto", "privatemessage", "report",
  "infraction", "closure", "gallery", "event", "groupmessage", "visitormessage", "picturecomment", "postparsed", "threadredirect", "thread_post", "nodeview", "nodevote", "searchindex"]);
/** Columns of the forum's own that the reader judges itself. */
const OWN_COLUMNS = new Set(["visible", "approved"]);
const VISIBLE = 1;
const IGNORE_LIST = "globalignore";
/** Who may read what stands in these. The converters above read "visible" in
 *  every 3.x and 4.x. A file is "visible" in 3 and has a "state" in 4. */
const RIGHTS = { usergroup: ["usergroupid", "forumpermissions"], setting: ["varname"], contenttype: ["contenttypeid", "class"] };
const COLUMNS = {
  have: { forum: ["password"], thread: ["visible", "postuserid"], attachment: [["visible", "state"], ["postid", "contenttypeid"]], setting: ["value"] },
  filled: { ...RIGHTS, forum: ["forumid", "parentid"], forumpermission: ["forumid", "usergroupid", "forumpermissions"], thread: ["threadid", "forumid"], deletionlog: ["primaryid", "type"] },
};
const POST_COLUMNS = { have: { post: ["visible", "userid"] }, filled: { post: ["postid", "threadid"] } };
/** In 5 and 6 NULL is a node's normal unpublishdate and deleteuserid. */
const COLUMNS5 = {
  have: { node: ["userid", "approved", "showapproved", "showpublished", "viewperms", "protected", "unpublishdate", "deleteuserid"], setting: ["value"] },
  filled: { ...RIGHTS, node: ["nodeid", "parentid", "contenttypeid"], permission: ["nodeid", "groupid", "forumpermissions"], channel: ["nodeid"] },
};
const STUB = 10;
const RAW_TAGS = new Set(["CODE", "PHP", "HTML", "NOPARSE", "IMG2"]);

// Permission bits (forumpermissions) and board options; names and values as
// in the converters above.
const CAN_VIEW = 1;
const CAN_VIEW_OTHERS = 2;
const CAN_GET_FILES = 4096;
const CAN_VIEW_THREADS = 524288;
const BOARD_TAKES_POSTS = 2;
const BOARD_HOLDS_TOPICS = 4;
const BOARD_ALLOWS_HTML = 256;
const GUESTS = "1";
const MEMBERS = "2";
/** "Users Awaiting Email Confirmation" and "(COPPA) Users Awaiting Moderation". */
const WAITING_GROUPS = ["3", "4"];
const NOT_BANNED_GROUP = 32;

/** The guid all forums hang under (WoltLab's VB5xExporter goes by it too). */
const FORUM_ROOT = "vbulletin-4ecbdf567f2c35.70389590";
const NOT_FORUM = "blog, group, article or profile message, not a forum topic";
/** node.viewperms: 0 subscribers, 1 signed-in members, 2 everyone. */
const FOR_EVERYONE = 2;
/** channel, topic, reply, comment: nothing real is deeper. */
const MAX_LEVELS = 10;
/** contenttypes "Thread" and "Post" of version 4, when the table doesn't name them. */
const OLD_THREAD_TYPE = 2;
const OLD_POST_TYPE = 1;

/**
 * vBulletin's stored password, for sign-in with the old password later.
 *   vbulletin-md5     md5(md5(password) + salt), hex. Versions 3, 4 and 5.0
 *                     (user.password, user.salt), and from 5.1 on the scheme
 *                     "legacy", whose user.token is "<hash> <salt>".
 *   vbulletin-bcrypt  bcrypt(md5(password)), scheme "blowfish:<cost>"
 *   vbulletin-argon2  argon2id or argon2i of md5(password), scheme "argon2id..."
 * md5(password) is 32 lower-case hex letters each time. Sources, read 2026-12-31:
 *   https://forum.vbulletin.com/articles/support-documents/reference/4401436-vbulletin-password-handling
 *   https://github.com/WoltLab/WCF lib/system/user/authentication/password/algorithm/{Vb3,Vb4,Vb5}.class.php
 *   https://github.com/mybb/merge-system loginconvert.php
 * A scheme a site added itself has no known formula: no hash comes.
 */
export function vbulletinPasswordHash(row) {
  const token = str(row.token).trim();
  const scheme = str(row.scheme).toLowerCase();
  if (token !== "" && scheme !== "") {
    if (scheme.startsWith("blowfish")) return { scheme: "vbulletin-bcrypt", hash: token };
    if (scheme.startsWith("argon2")) return { scheme: "vbulletin-argon2", hash: token };
    if (scheme !== "legacy") return undefined;
    const cut = token.indexOf(" ");
    return cut < 0 ? { scheme: "vbulletin-md5", hash: token } : { scheme: "vbulletin-md5", hash: token.slice(0, cut), salt: token.slice(cut + 1) };
  }
  const hash = str(row.password);
  if (!/^[0-9a-f]{32}$/i.test(hash)) return undefined;
  const salt = str(row.salt);
  return { scheme: "vbulletin-md5", hash, ...(salt !== "" ? { salt } : {}) };
}

// ------------------------------------------------------------------- rights

/**
 * What the group "Unregistered / Not Logged In" (always number 1) may do. A
 * board's own row counts, else the nearest parent's, else the group's own
 * rights (the manual, "Forum Permissions": a custom setting is passed down
 * to every child that has none).
 */
export class VbulletinGuest {
  group;
  custom = new Map();
  /** "Can view thread content" came along during version 3. A forum where no
   *  group has it is older than that. */
  knowsThreadRight = false;
  parentOf;
  isV5;
  constructor(parentOf, isV5) {
    this.parentOf = parentOf;
    this.isV5 = isV5;
  }

  addGroup(row) {
    const bits = num(row.forumpermissions);
    if (bits & CAN_VIEW_THREADS) this.knowsThreadRight = true;
    if (str(row.usergroupid) === GUESTS) this.group = bits;
  }

  addBoard(boardId, groupId, bits) {
    if (groupId === GUESTS) this.custom.set(boardId, bits);
  }

  bits(boardId) {
    const seen = new Set();
    for (let id = boardId; id !== undefined && !seen.has(id); id = this.parentOf(id)) {
      const own = this.custom.get(id);
      if (own !== undefined) return own;
      seen.add(id);
    }
    return this.group ?? 0;
  }

  /** In 3 and 4 a group that can't view sees no page at all, whatever a board
   *  says. In 5 and 6 the root's row says the same. */
  canRead(boardId, asParent) {
    if (!this.isV5 && ((this.group ?? 0) & CAN_VIEW) === 0) return false;
    const bits = this.bits(boardId);
    if ((bits & CAN_VIEW) === 0) return false;
    if (asParent) return true;
    // Without "others' threads" a visitor sees none: they have none of their own.
    return (bits & CAN_VIEW_OTHERS) !== 0 && (!(this.knowsThreadRight || this.isV5) || (bits & CAN_VIEW_THREADS) !== 0);
  }

  canGetFiles(boardId) {
    return (this.bits(boardId) & CAN_GET_FILES) !== 0;
  }
}

// --------------------------------------------------------------------- text

/** The database keeps letters its character set hasn't as &#1234;. */
const numbersOnly = (s) => s.replace(/&#(?:\d{1,7}|x[0-9a-f]{1,6});/gi, (m) => decodeEntities(m));
const FILE_ID = /(?:"data-attachmentid"\s*:\s*"?|attachmentid=|filedata\/fetch\?(?:photo)?id=|^)n?(\d{1,15})/i;
const IS_LINK = /^https?:\/\//i;

function newCodes() {
  const codes = new CustomCodes();
  for (const tag of ["VIDEO", "NOPARSE", "THREAD", "POST", "NODE", "MENTION", "IMG2", "HIGHLIGHT", "H", "SIGPIC", "PRE"]) codes.set(tag, "text");
  return codes;
}

/** A row of the bbcode table; "%1$s" (or {param}) is the text, "%2$s" the option. */
function addCode(codes, row) {
  const html = str(row.bbcodereplacement).replaceAll("%1$s", "{text}").replaceAll(/\{param\}/gi, "{text}");
  codes.addXenforo({ bb_code_id: str(row.bbcodetag), replace_html: html });
}

function pictureOf(json) {
  try {
    return str(JSON.parse(json).src);
  } catch {
    return "";
  }
}

const LINK_TAGS = { THREAD: "showthread.php?t=", POST: "showthread.php?p=", NODE: "node/" };

/** vBulletin's own tags -> the ones markup.js knows. */
function tidy(nodes, ctx) {
  return nodes.flatMap((n) => {
    if (typeof n === "string") return [ctx.decode(n)];
    const value = ctx.decode(n.value);
    const inside = () => textOf(n.children).trim();
    if (n.tag === "SIGPIC") return [];
    if (n.tag === "NOPARSE") return [ctx.decode(textOf(n.children))];
    if (n.tag === "IMG2") return [{ tag: "IMG", value: "", attrs: { src: pictureOf(inside()) }, children: [] }];
    if (n.tag === "VIDEO") {
      const [site = "", id = ""] = value.split(";");
      const url = inside();
      return [{ tag: "MEDIA", value: site.toLowerCase(), attrs: { id, ...(IS_LINK.test(url) ? { url } : {}) }, children: [] }];
    }
    const children = tidy(n.children, ctx);
    if (n.tag === "H") return [{ ...n, tag: "HEADING", value, children }];
    if (n.tag === "QUOTE") return [{ ...n, value: /^([\s\S]*?);\s*n?\d+$/.exec(value)?.[1] ?? value, children }];
    if (Object.hasOwn(LINK_TAGS, n.tag)) {
      const id = value || inside();
      return ctx.base !== undefined && /^\d+$/.test(id) ? [{ tag: "URL", value: `${ctx.base}/${LINK_TAGS[n.tag]}${id}`, attrs: {}, children }] : children;
    }
    return [{ ...n, value, children }];
  });
}

/** The post the first quote answers. In 5 and 6 the number has an "n" in
 *  front; one without is from before the upgrade, a number of another kind. */
function quotedPost(nodes, isV5) {
  for (const n of nodes) {
    if (typeof n === "string" || n.tag !== "QUOTE") continue;
    const m = /;\s*(n?)(\d{1,15})$/i.exec(n.value);
    if (m && (m[1] !== "") === isV5) return m[2];
  }
  return undefined;
}

/** One vBulletin post -> forum markup. */
export function convertVbulletinText(text, options = {}) {
  const codes = options.codes ?? newCodes();
  const code = withoutCode(text.replace(/\r\n?/g, "\n"), options.html ? RAW_TAGS : new Set());
  const page = options.html ? visibleHtml(code.text) : { text: code.text, hidden: [] };
  const source = code.back(options.html ? htmlToMarkup(page.text) : page.text);
  const { tree, count, files } = withoutHidden(parseBbcode(source, { codes, raw: RAW_TAGS }), codes);
  for (const part of page.hidden) for (const m of part.matchAll(/\[attach(?:=[^\][]*)?\]([^[]*)/gi)) files.add(m[1] ?? "");
  const hiddenFiles = new Set([...files].map((name) => FILE_ID.exec(name)?.[1] ?? name));
  const r = renderTree(tidy(tree, { decode: options.html ? decodeEntities : numbersOnly, base: options.base }));
  const quoted = quotedPost(tree, options.isV5 === true);
  return { ...r, hiddenParts: count + page.hidden.length, hiddenFiles, ...(quoted !== undefined ? { quoted } : {}) };
}

// -------------------------------------------------------------------- nodes

const FIRST_SIZE = 1024;
const HIDDEN = 1;
const CLOSED = 2;
const STICKY = 4;

/** Every node of a version 5 or 6 forum in 29 bytes, looked up by its number. */
export class NodeTable {
  length = 0;
  sorted = true;
  size = FIRST_SIZE;
  cols = {
    id: new Uint32Array(FIRST_SIZE), parent: new Uint32Array(FIRST_SIZE), user: new Uint32Array(FIRST_SIZE), time: new Uint32Array(FIRST_SIZE),
    type: new Uint32Array(FIRST_SIZE), old: new Uint32Array(FIRST_SIZE), oldType: new Uint32Array(FIRST_SIZE), flags: new Uint8Array(FIRST_SIZE),
  };

  add(node) {
    const { cols } = this;
    if (this.length === this.size) {
      this.size *= 2;
      for (const [name, old] of Object.entries(cols)) {
        cols[name] = new old.constructor(this.size);
        cols[name].set(old);
      }
    }
    const at = this.length;
    if (at > 0 && cols.id[at - 1] >= node.id) this.sorted = false;
    for (const name in cols) cols[name][at] = node[name];
    this.length += 1;
  }

  /** Dumps list nodes by number; put them in order if this one didn't. */
  finish() {
    if (this.sorted) return;
    const { cols } = this;
    const order = Uint32Array.from({ length: this.length }, (_, i) => i).sort((a, b) => cols.id[a] - cols.id[b]);
    for (const [name, old] of Object.entries(cols)) {
      const next = new old.constructor(this.size);
      order.forEach((from, to) => { next[to] = old[from]; });
      cols[name] = next;
    }
    this.sorted = true;
  }

  find(id) {
    let low = 0;
    let high = this.length - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const at = this.cols.id[mid];
      if (at === id) return mid;
      if (at < id) low = mid + 1;
      else high = mid - 1;
    }
    return -1;
  }
}

const isSet = (v) => v !== null && v !== undefined && str(v) !== "" && str(v) !== "0";
const says0 = (v) => v !== null && v !== undefined && num(v) === 0;
const isHiddenRow = (row) => !isShown(row.visible) || saysHidden(row, OWN_COLUMNS);

function nodeFlags(row) {
  const hidden = !isShown(row.approved) || !isShown(row.showapproved) || !isShown(row.showpublished)
    || isSet(row.unpublishdate) || isSet(row.deleteuserid) || isKept(row.protected)
    || num(row.viewperms) < FOR_EVERYONE || row.userid === null || saysHidden(row, OWN_COLUMNS);
  return (hidden ? HIDDEN : 0) | (says0(row.open) || says0(row.showopen) ? CLOSED : 0) | (isSet(row.sticky) ? STICKY : 0);
}

// --------------------------------------------------------------- first pass

function emptyCollected() {
  return {
    users: new Map(), groupOf: new Map(), bans: new Map(), polls: new Map(), codes: newCodes(), charset: new OldCharset(), languages: new Map(), defaultLanguage: "",
    groups: [], boardRights: [], ignored: undefined, attachments: [], types: new Map(), edits: new Map(), products: [], plugins: [], stubs: [],
    // 3 and 4
    forums: new Map(), threads: new Map(), deleted: { thread: new Set(), post: new Set() }, privateMessages: 0,
    // 5 and 6, by node number
    nodes: new NodeTable(), channels: new Map(), titles: new Map(), names: new Map(), guestNames: new Map(), addresses: new Map(), photos: new Set(),
  };
}

function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const boardFrom = (id, name, parentId, row) => ({
  id, name, parentId, isLink: str(row.link).trim() !== "", shut: row.password === null || str(row.password) !== "",
  holdsTopics: (num(row.options) & BOARD_HOLDS_TOPICS) !== 0, takesNoPosts: (num(row.options) & BOARD_TAKES_POSTS) === 0, html: (num(row.options) & BOARD_ALLOWS_HTML) !== 0,
});

function collectThread(c, row) {
  const id = str(row.threadid);
  const open = num(row.open);
  if (open === STUB) {
    c.stubs.push([id, str(row.pollid)]);
    return;
  }
  const title = str(row.title);
  c.charset.hear(title);
  c.threads.set(id, {
    id, boardId: str(row.forumid), title, firstPostId: str(row.firstpostid), pinned: num(row.sticky) > 0, locked: open === 0,
    hidden: isHiddenRow(row), author: row.postuserid === null ? null : str(row.postuserid), pollId: str(row.pollid), oldPaths: [`/showthread.php?t=${id}`],
  });
}

function collectNode(c, row) {
  const id = num(row.nodeid);
  const user = num(row.userid);
  const name = str(row.authorname);
  c.nodes.add({ id, parent: num(row.parentid), user, time: num(row.publishdate) || num(row.created), type: num(row.contenttypeid), old: num(row.oldid), oldType: num(row.oldcontenttypeid), flags: nodeFlags(row) });
  // A topic starts itself and a board has no starter. Replies' titles aren't used.
  if (row.starter === undefined || num(row.starter) === id || num(row.starter) === 0) {
    const title = str(row.title);
    c.charset.hear(title);
    c.titles.set(id, title);
  }
  if (name === "") return;
  if (user === 0) c.guestNames.set(id, name);
  else if (!c.names.has(user)) c.names.set(user, name);
}

function editedAt(c, row) {
  const id = str(row.nodeid ?? row.postid);
  c.edits.set(id, Math.max(num(row.dateline), c.edits.get(id) ?? 0));
}

/** A plugin of the "vbulletin" product is one somebody typed in by hand. */
function ownPlugin(c, active, product, title) {
  if (!isSet(active) || !["", "vbulletin"].includes(str(product))) return;
  const name = str(title) || "plugin";
  c.plugins.push({ id: `plugin:${name}`, name });
}

const COLLECT = {
  user(c, row) {
    const id = str(row.userid);
    const joinedAt = num(row.joindate);
    const passwordHash = vbulletinPasswordHash(row);
    c.charset.hear(str(row.username));
    c.users.set(id, { sourceId: id, name: str(row.username), ...(joinedAt > 0 ? { joinedAt } : {}), ...(passwordHash ? { passwordHash } : {}) });
    c.groupOf.set(id, str(row.usergroupid));
  },
  userban: (c, row) => c.bans.set(str(row.userid), { until: num(row.liftdate), group: str(row.usergroupid) }),
  forum(c, row) {
    const id = str(row.forumid);
    c.charset.hear(str(row.title));
    c.forums.set(id, boardFrom(id, str(row.title), str(row.parentid), row));
  },
  thread: collectThread,
  node: collectNode,
  channel: (c, row) => c.channels.set(num(row.nodeid), { guid: str(row.guid), options: num(row.options), category: isSet(row.category) }),
  forumpermission: (c, row) => c.boardRights.push([str(row.forumid), str(row.usergroupid), num(row.forumpermissions), false]),
  permission: (c, row) => c.boardRights.push([str(row.nodeid), str(row.groupid), num(row.forumpermissions), true]),
  usergroup: (c, row) => c.groups.push(row),
  poll: (c, row) => c.polls.set(str(row.pollid ?? row.nodeid), str(row.question)),
  attachment(c, row) {
    // 3 names the post; 4 names a type and a number, and says how it stands.
    const postId = str(row.postid ?? row.contentid);
    if (!isSet(postId)) return;
    const shown = row.state !== undefined ? str(row.state) === "visible" : row.visible === undefined || num(row.visible) === VISIBLE;
    c.attachments.push({ id: str(row.attachmentid), postId, filename: str(row.filename), size: num(row.filesize), shown, type: row.contenttypeid === undefined ? null : num(row.contenttypeid) });
  },
  attach: (c, row) => c.attachments.push({ id: str(row.nodeid), filename: str(row.filename), size: num(row.filesize), shown: !says0(row.visible) }),
  photo: (c, row) => c.photos.add(num(row.nodeid)),
  contenttype: (c, row) => c.types.set(num(row.contenttypeid), str(row.class)),
  deletionlog: (c, row) => c.deleted[str(row.type)]?.add(str(row.primaryid)),
  editlog: editedAt,
  postedithistory: (c, row) => { if (!isSet(row.original)) editedAt(c, row); },
  bbcode: (c, row) => addCode(c.codes, row),
  language: (c, row) => c.languages.set(str(row.languageid), str(row.charset)),
  setting(c, row) {
    if (str(row.varname) === "languageid") c.defaultLanguage = str(row.value);
    if (str(row.varname) === "maxposts") c.perPage = str(row.value);
    if (str(row.varname) === IGNORE_LIST) c.ignored = row.value === null ? null : new Set(str(row.value).match(/\d+/g));
  },
  product: (c, row) => { if (isSet(row.active)) c.products.push({ id: str(row.productid), name: str(row.title) || str(row.productid) }); },
  plugin: (c, row) => ownPlugin(c, row.active, row.product, row.title),
  hook: (c, row) => ownPlugin(c, row.hookstatus ?? row.active, row.product, row.title ?? row.hookname),
  pmtext: (c) => { c.privateMessages += 1; },
  link: (c, row) => push(c.addresses, num(row.nodeid), { url: str(row.url), video: false }),
  videoitem: (c, row) => push(c.addresses, num(row.nodeid), { url: str(row.url), video: true }),
  redirect: (c, row) => c.stubs.push([str(row.nodeid), str(row.tonodeid)]),
};

const hasAll = (tables, prefix, suffixes) => suffixes.every((s) => tables.has(prefix + s));

/** Version 5 keeps some empty tables of version 4, so it is looked for first. */
function findForum(tables, given) {
  const [anchor] = CORE5;
  const five = given !== undefined
    ? hasAll(tables, given, CORE5)
    : [...tables].some((t) => t.endsWith(anchor) && hasAll(tables, t.slice(0, -anchor.length), CORE5));
  const prefix = pickPrefix(tables, five ? CORE5 : CORE, VBULLETIN_DEFAULT_PREFIX, "vBulletin", given);
  needPermissionTables(tables, prefix, five ? ["permission", "usergroup", "contenttype"] : ["forumpermission", "usergroup"], "vBulletin");
  return { five, prefix };
}

async function firstPass(reopen, options) {
  const tables = new Set();
  const buckets = new Map();
  const seen = new SeenColumns();
  // A row about "node 12" means a post in version 5, but an article in 4.
  const byPost = new AddonMarks({ topic: ["threadid", "thread_id"], post: ["postid", "post_id"], known: OWN_TABLES });
  const byNode = new AddonMarks({ topic: [], post: ["nodeid", "node_id"], known: OWN_TABLES });
  const want = (t) => splitTable(t, PASS1, options.prefix) !== null || byPost.wants(t) || byNode.wants(t);
  const onCreateTable = (t, columns) => {
    tables.add(t);
    byPost.create(t, columns);
    byNode.create(t, columns);
  };
  for await (const { table, row } of rows(reopen(), want, { onCreateTable, onColumns: seen.hear })) {
    tables.add(table);
    byPost.add(table, row);
    byNode.add(table, row);
    const where = splitTable(table, PASS1, options.prefix);
    if (!where) continue;
    const c = buckets.get(where.prefix) ?? emptyCollected();
    buckets.set(where.prefix, c);
    COLLECT[where.suffix](c, row);
  }
  const { five, prefix } = findForum(tables, options.prefix);
  const data = buckets.get(prefix) ?? emptyCollected();
  needColumns(seen, prefix, five ? COLUMNS5 : COLUMNS, "vBulletin");
  if (data.ignored === null) needColumns(seen, prefix, { filled: { setting: ["value"] } }, "vBulletin");
  // No board with rights of its own, or no ignore list: that may be how it was,
  // or rows left out. The owner looks at a sample first.
  const isUnsure = data.ignored === undefined || !data.boardRights.some(([, , , ofNode]) => ofNode === five);
  data.ignored ??= new Set();
  // Before version 3.5 there were no products, only edited files nobody can list.
  const addons = tables.has(`${prefix}product`) ? [...data.products, ...data.plugins] : null;
  options.onAddons?.(addons && isUnsure ? [...addons, { id: UNLISTED_ADDONS, name: "" }] : addons);
  data.charset.declare(data.languages.get(data.defaultLanguage) ?? [...data.languages.values()][0] ?? "");
  const marks = five ? byNode : byPost;
  return { five, prefix, data, marked: { topic: marks.marked("topic", prefix), post: marks.marked("post", prefix) } };
}

// ------------------------------------------------------ what both kinds need

/** Written by somebody on the ignore list, or by nobody knows whom. */
const isIgnored = ({ ignored }, author) => ignored.size > 0 && (author === null || ignored.has(str(author)));

/** Names and titles are kept ready for a page: &amp; and all. */
const nameOf = (data, s) => decodeEntities(data.charset.fix(s));

/** Whom vBulletin kept out. */
function keptOut({ groups, groupOf, bans }, now) {
  const options = new Map(groups.filter((row) => row.genericoptions !== undefined).map((row) => [str(row.usergroupid), num(row.genericoptions) & NOT_BANNED_GROUP]));
  const usual = options.get(MEMBERS);
  const shut = new Set([...WAITING_GROUPS, ...(usual === undefined ? [] : [...options].filter(([, bit]) => bit !== usual).map(([group]) => group))]);
  return (id) => {
    const ban = bans.get(id);
    return ban !== undefined && isStillOn(ban.until, now) ? true : shut.has(ban?.group ?? groupOf.get(id));
  };
}

function membersOf(data, now) {
  const members = new MemberBook();
  const isOut = keptOut(data, now);
  for (const { name, sourceId, ...rest } of data.users.values()) {
    const displayName = nameOf(data, name);
    members.add({ sourceId, displayName, sourceUsername: displayName, ...(isOut(sourceId) ? shutOut(rest) : rest) });
  }
  data.users.clear();
  return members;
}

function guestOf(data, boards, isV5) {
  const guest = new VbulletinGuest((id) => boards.get(id)?.parentId, isV5);
  data.groups.forEach((row) => guest.addGroup(row));
  for (const [boardId, groupId, bits, ofNode] of data.boardRights) if (ofNode === isV5) guest.addBoard(boardId, groupId, bits);
  return guest;
}

/** Moved threads and redirects: the old number leads to the real topic. */
function addStubs(data, topicOf) {
  for (const [stub, target] of data.stubs) {
    const topic = topicOf(target);
    if (topic) topic.aliases = [...(topic.aliases ?? []), stub];
  }
}

function newContext(options, data, places) {
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  out.perPage(data.perPage);
  places.all(out);
  return { out, places, members: membersOf(data, clockOf(options)), orderer: new TopicOrderer() };
}

const filesOf = (list, urlOf) => ({
  files: list.filter((a) => a.shown).map((a) => ({ id: a.id, filename: a.filename, size: a.size, mime: "", url: urlOf(a.id) })),
  hiddenFiles: list.filter((a) => !a.shown).map((a) => a.filename),
});

function* lastBatch({ orderer, out, places, members }, options, topicOf) {
  const late = orderer.finish((id) => {
    const topic = topicOf(id);
    return { title: topic?.title ?? "", extras: topic ? topicExtras(topic, places.boards) : {} };
  });
  late.forEach((p) => out.post(p));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}

// ---------------------------------------------------------- versions 3 and 4

/** Only the board itself is asked, and a board's password doesn't reach the
 *  boards under it (the manual, "Add New Forum"). */
function threadForum(data, marked) {
  const boards = new Map([...data.forums].map(([id, b]) => [id, { ...b, name: nameOf(data, b.name) }]));
  for (const t of data.threads.values()) {
    t.title = nameOf(data, t.title);
    if (data.deleted.thread.has(t.id) || isIgnored(data, t.author)) t.hidden = true;
  }
  hideMarked(data.threads, marked.topic);
  addStubs(data, (id) => data.threads.get(id));
  const guest = guestOf(data, boards, false);
  const closed = new ClosedBoards(boards, (id, asParent) => asParent || (boards.get(id)?.shut !== true && guest.canRead(id, false)));
  return { guest, places: new BoardPlaces(boards, closed) };
}

function sendThreadPolls(ctx, data) {
  const asked = new Set();
  for (const t of data.threads.values()) {
    if (!isSet(t.pollId)) continue;
    asked.add(t.pollId);
    sendPoll(ctx, t, t.firstPostId, nameOf(data, data.polls.get(t.pollId) ?? ""));
  }
  for (const id of data.polls.keys()) if (!asked.has(id)) sendPoll(ctx, undefined, `poll:${id}`, "");
}

async function* readThreads(reopen, options, { prefix, data, marked }) {
  const { guest, places } = threadForum(data, marked);
  const base = siteBase(options.oldSiteUrl);
  const ctx = newContext(options, data, places);
  const { members, out } = ctx;
  listPrivateMessages(data.privateMessages, out);
  sendThreadPolls(ctx, data);
  const attachments = new Map();
  for (const a of data.attachments) if (a.type === null || data.types.get(a.type) === "Post") push(attachments, a.postId, a);
  data.attachments = [];

  for await (const { row } of rows(reopen(), new Set([`${prefix}post`]), { onColumns: columnsNeeded(prefix, POST_COLUMNS, "vBulletin") })) {
    const id = str(row.postid);
    const topic = data.threads.get(str(row.threadid));
    sendPost(ctx, topic, {
      id,
      hidden: isHiddenRow(row) || data.deleted.post.has(id) || isIgnored(data, row.userid) || marked.post.has(id),
      createdAt: num(row.dateline),
      editedAt: data.edits.get(id) ?? 0,
      author() {
        const name = nameOf(data, str(row.username));
        return isSet(row.userid) ? members.use(str(row.userid), name, out) : members.use(guestId(name), name || "Guest", out);
      },
      render: () => convertVbulletinText(data.charset.fix(str(row.pagetext)), {
        codes: data.codes, base, html: places.boards.get(topic.boardId)?.html === true && str(row.htmlstate ?? row.htmlState ?? "on") !== "off",
      }),
      replyTo: (rendered) => rendered.quoted ?? (isSet(row.parentid) ? str(row.parentid) : undefined),
      ...filesOf(attachments.get(id) ?? [], (n) => (base === undefined ? undefined : `${base}/attachment.php?attachmentid=${n}`)),
      noFiles: topic !== undefined && !guest.canGetFiles(topic.boardId),
      oldPaths: [`/showthread.php?p=${id}`],
    });
    const full = out.take();
    if (full) yield full;
  }
  yield* lastBatch(ctx, options, (id) => data.threads.get(id));
}

// ---------------------------------------------------------- versions 5 and 6

const typesNamed = (data, ...names) => new Set([...data.types].filter(([, name]) => names.includes(name)).map(([id]) => id));

function channelBoards(data) {
  const { nodes } = data;
  const boards = new Map();
  for (const [id, ch] of data.channels) {
    const at = nodes.find(id);
    if (at < 0) continue;
    const board = boardFrom(String(id), nameOf(data, data.titles.get(id) ?? ""), String(nodes.cols.parent[at]), ch);
    boards.set(board.id, { ...board, holdsTopics: board.holdsTopics && !ch.category, shut: (nodes.cols.flags[at] & HIDDEN) !== 0, isTop: ch.guid === FORUM_ROOT });
  }
  const root = [...boards.values()].find((b) => b.isTop);
  if (!root) throw new Error("This vBulletin backup has no \"Forum\" root, so its boards can't be told from private areas. Export the whole database, structure and data, and try again.");
  const inForum = new Map([[root.id, true]]);
  const isInForum = (id) => {
    const path = [];
    let at = id;
    while (at !== undefined && !inForum.has(at) && !path.includes(at)) {
      path.push(at);
      at = boards.get(at)?.parentId;
    }
    const answer = inForum.get(at) === true;
    for (const p of path) inForum.set(p, answer);
    return answer;
  };
  return { boards, isInForum };
}

const oldTypes = (data, name, usual) => {
  const named = typesNamed(data, name);
  return named.size > 0 ? named : new Set([usual]);
};
/** Did version 4 know this node as one of these? */
const isFrom = (types, { old, oldType }, at) => old[at] > 0 && types.has(oldType[at]);

/** Post nodes -> the topic they sit in. Comments hang under a reply. */
class Topics {
  made = new Map();
  data;
  boards;
  threadTypes;
  constructor(data, boards) {
    this.data = data;
    this.boards = boards;
    this.threadTypes = oldTypes(data, "Thread", OLD_THREAD_TYPE);
  }

  /** The way up to the board, the node itself first; null if it breaks off. */
  path(id) {
    const { nodes } = this.data;
    const path = [];
    for (let at = nodes.find(id); at >= 0 && path.length < MAX_LEVELS; at = nodes.find(nodes.cols.parent[at])) {
      path.push(at);
      if (this.boards.has(String(nodes.cols.parent[at]))) return path;
    }
    return null;
  }

  at(row) {
    const { data, made } = this;
    const { cols } = data.nodes;
    const id = String(cols.id[row]);
    const known = made.get(id);
    if (known) return known;
    const flags = cols.flags[row];
    const topic = {
      id, boardId: String(cols.parent[row]), title: nameOf(data, data.titles.get(cols.id[row]) ?? ""), firstPostId: id,
      pinned: (flags & STICKY) !== 0, locked: (flags & CLOSED) !== 0, hidden: (flags & HIDDEN) !== 0,
      // Before the upgrade to 5 the topic had another number, and links to it.
      aliases: isFrom(this.threadTypes, cols, row) ? [`old:${cols.old[row]}`] : [], oldPaths: [`/node/${id}`],
    };
    made.set(id, topic);
    return topic;
  }

  of(id) {
    const path = this.path(id);
    return path ? this.at(path.at(-1)) : undefined;
  }
}

/** Polls, private messages and files out of the node list. */
function sortNodes(ctx, data, topics) {
  const { nodes } = data;
  const { cols } = nodes;
  const messages = typesNamed(data, "PrivateMessage");
  const polls = typesNamed(data, "Poll");
  const attached = new Map(data.attachments.map((a) => [Number(a.id), a]));
  data.attachments = [];
  const files = new Map();
  let privateMessages = 0;
  for (let i = 0; i < nodes.length; i += 1) {
    const id = cols.id[i];
    if (messages.has(cols.type[i])) privateMessages += 1;
    if (polls.has(cols.type[i])) sendPoll(ctx, topics.of(id), String(id), nameOf(data, data.titles.get(id) ?? ""));
    const file = attached.get(id) ?? (data.photos.has(id) ? { id: String(id), filename: `gallery photo ${id}`, size: 0, shown: true } : undefined);
    if (file) push(files, cols.parent[i], { ...file, shown: file.shown && (cols.flags[i] & HIDDEN) === 0 });
  }
  listPrivateMessages(privateMessages, ctx.out);
  return files;
}

async function* readNodes(reopen, options, { prefix, data, marked }) {
  const { nodes } = data;
  const { cols } = nodes;
  nodes.finish();
  for (let at = 0; at < nodes.length; at += 1) if (!data.channels.has(cols.id[at]) && isIgnored(data, cols.user[at])) cols.flags[at] |= HIDDEN;
  const { boards, isInForum } = channelBoards(data);
  const guest = guestOf(data, boards, true);
  const closed = new ClosedBoards(boards, (id, asParent) => boards.get(id)?.shut !== true && guest.canRead(id, asParent));
  const places = new BoardPlaces(boards, closed, (id) => (isInForum(id) ? undefined : NOT_FORUM));
  const topics = new Topics(data, boards);
  const base = siteBase(options.oldSiteUrl);
  const ctx = newContext(options, data, places);
  const { members, out } = ctx;
  addStubs(data, (id) => topics.of(num(id)));
  const files = sortNodes(ctx, data, topics);
  const postTypes = oldTypes(data, "Post", OLD_POST_TYPE);
  const notPosts = typesNamed(data, "PrivateMessage", "Channel", "Attach", "Photo", "Redirect");

  for await (const { row } of rows(reopen(), new Set([`${prefix}text`]))) {
    const n = num(row.nodeid);
    const id = String(n);
    const at = nodes.find(n);
    if (at >= 0 && notPosts.has(cols.type[at])) continue;
    const path = topics.path(n);
    const topic = path ? topics.at(path.at(-1)) : undefined;
    sendPost(ctx, topic, {
      id,
      hidden: path !== null && (path.some((step) => (cols.flags[step] & HIDDEN) !== 0 || marked.post.has(String(cols.id[step]))) || saysHidden(row, OWN_COLUMNS)),
      createdAt: cols.time[at],
      editedAt: data.edits.get(id) ?? 0,
      author() {
        const user = cols.user[at];
        const name = nameOf(data, (user === 0 ? data.guestNames.get(n) : data.names.get(user)) ?? "");
        return user === 0 ? members.use(guestId(name), name || "Guest", out) : members.use(String(user), name, out);
      },
      render: () => withAddresses(convertVbulletinText(data.charset.fix(str(row.rawtext)), {
        codes: data.codes, base, isV5: true, html: boards.get(topic.boardId)?.html === true && str(row.htmlstate ?? "on") !== "off",
      }), data.addresses.get(n)),
      // A comment answers the reply it hangs under.
      replyTo: (rendered) => rendered.quoted ?? String(cols.parent[at]),
      ...filesOf(files.get(n) ?? [], (file) => (base === undefined ? undefined : `${base}/filedata/fetch?id=${file}`)),
      noFiles: topic !== undefined && !guest.canGetFiles(topic.boardId),
      oldPaths: [`/node/${id}`],
      // As with topics, a reply had another number before the upgrade.
      aliases: at >= 0 && isFrom(postTypes, cols, at) ? [`old:${cols.old[at]}`] : [],
    });
    const full = out.take();
    if (full) yield full;
  }
  yield* lastBatch(ctx, options, (id) => topics.of(num(id)));
}

/** Link and video posts keep their address in a table of its own. */
function withAddresses(rendered, addresses = []) {
  const extra = addresses.filter(({ url }) => IS_LINK.test(url) && !rendered.text.includes(url));
  if (extra.length === 0) return rendered;
  return {
    ...rendered, text: [rendered.text, ...extra.map(({ url }) => url)].filter(Boolean).join("\n"),
    embeds: [...rendered.embeds, ...extra.filter((a) => a.video).map(({ url }) => url)],
  };
}

/** Stream a vBulletin 3, 4, 5 or 6 export as bundle batches. */
export async function* readVbulletin(reopen, options = {}) {
  const first = await firstPass(reopen, options);
  yield* first.five ? readNodes(reopen, options, first) : readThreads(reopen, options, first);
}
