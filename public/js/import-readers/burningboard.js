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

// WoltLab Burning Board 3, 4, 5 and WoltLab Suite Forum 6 database export ->
// bundle batches. Same two-pass shape as mybb.js: everything small first, the
// post table second.
//
// Two families of tables, both with a number the installer picks:
//   wcf1_...        users, groups, rights, files (the framework)
//   wbb1_1_...      the forum in Burning Board 3 (1 = its first install)
//   wbb1_...        the forum from Burning Board 4 on
// Read from (2026-12-31):
//   https://github.com/WoltLab/WCF wcfsetup/setup/db/install.sql and lib/
//   https://github.com/WoltLab/com.woltlab.wcf.exporter WBB3xExporter, WBB4xExporter
//   https://github.com/mybb/merge-system boards/wbb3, wbb4 (forumperms.php)
// The forum package itself isn't public source, only the framework is.
//
// Posts are BBCode up to version 4. From WoltLab Suite 3 (Burning Board 5) on
// they are HTML with a few tags of its own: <woltlab-quote>, <woltlab-spoiler>
// and <woltlab-metacode data-name="...">, a BBCode in a coat.
//
// No password comes for a member the forum kept out: banned 1 (until banExpires,
// which came with version 4; empty is for good), and an activationCode other than
// 0, which gave them no group but the visitors'. Read 2026-12-31:
//   https://github.com/WoltLab/WCF/blob/5.5.0/wcfsetup/install/files/lib/system/WCF.class.php
//   https://github.com/WoltLab/WCF/blob/5.5.0/wcfsetup/install/files/lib/system/cronjob/UserBanCronjob.class.php
//   https://github.com/WoltLab/WCF/blob/5.5.0/wcfsetup/install/files/lib/data/user/User.class.php
//   https://github.com/WoltLab/com.woltlab.wcf.exporter WBB3xExporter (version 3)
import { AddonMarks, hideMarked, saysHidden } from "./addon-marks.js";
import { parseBbcode } from "./bbcode.js";
import { Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, isStillOn, MemberBook, num, siteBase, str, TopicOrderer } from "./common.js";
import { CustomCodes, withoutHidden } from "./hidden-text.js";
import { htmlToMarkup, readTag, visibleHtml } from "./html-text.js";
import { decodeEntities, renderTree, textOf } from "./markup.js";
import { BoardPlaces, OldCharset, sendPoll, sendPost, topicExtras, withoutCode } from "./mysql-forum.js";
import { ClosedBoards, columnsNeeded, isKept, listPrivateMessages, needColumns, needPermissionTables, SeenColumns } from "./privacy.js";
import { rows } from "./sql-dump.js";

const LABEL = "WoltLab Burning Board";
const WCF_TABLES = ["user", "group_option", "group_option_value", "user_group_option", "user_group_option_value", "acl_option", "acl_option_to_group", "object_type", "attachment", "file",
  "poll", "package", "bbcode", "option", "language", "language_item", "pm", "conversation_message"];
const WBB_TABLES = ["board", "board_to_group", "thread"];
const WCF_NAME = new RegExp(`^(.*?)wcf(\\d+)_(${WCF_TABLES.join("|")})$`);
const WBB_NAME = /^(.*?)wbb(\d+)_(?:(\d+)_)?([a-z_]+)$/;
const OWN_TABLES = new Set(["post", "thread", "board", "board_to_group", "thread_announcement", "thread_visit", "thread_subscription", "thread_similar", "post_cache", "post_hash", "post_report"]);
const POST_TYPE = "com.woltlab.wbb.post";
const BOARD_TYPE = "com.woltlab.wbb.board";
/** Its own add-ons follow its own rights; only WoltLab can use this name. */
const OWN_PACKAGE = "com.woltlab.";
const HTML_SINCE = 3;
const KIND_BOARD = 0;
const KIND_LINK = 2;

// ---------------------------------------------------------------- passwords

/** Types WoltLab writes in front of a hash as "type:hash" or "type:hash:salt"
 *  since 5.4; earlier ones for members imported from another forum. */
const KNOWN_TYPES = new Set(["argon2", "cryptmd5", "drupal8", "ipb2", "ipb3", "joomla1", "joomla2", "joomla3", "mybb1", "pbkdf2", "phpass", "phpbb3", "phpfox3", "smf1", "smf2", "smf21",
  "wbb2", "wcf1", "xf1", "xf12"]);
const SAME_AS = { bcrypt: "bcrypt", wcf2: "wcf2", doublebcrypt: "wcf2", vb3: "vbulletin-md5", vb4: "vbulletin-md5", vb5: "vbulletin-md5", vb5bcrypt: "vbulletin-bcrypt", vb5argon2: "vbulletin-argon2" };
const NO_SALT = new Set(["argon2", "bcrypt", "doublebcrypt", "wcf2", "phpass", "phpbb3", "pbkdf2", "vb5bcrypt", "vb5argon2", "wbb2"]);
const SALTED_HEX = /^[0-9a-f]{1,64}$/i;

/** Version 3 let an admin choose how to hash: wcf1e + c/m/s (crc32, md5, sha1)
 *  + salt on or off + a/b (salt after or before) + hash first or not. */
export function wcf1Scheme(options) {
  const get = (name, fallback) => options.get(name) ?? fallback;
  const method = { crc32: "c", md5: "m", sha1: "s" }[get("encryption_method", "sha1")];
  if (method === undefined) return undefined;
  const salted = get("encryption_enable_salting", "1") === "1" ? "1" : "0";
  const where = get("encryption_salt_position", "before") === "after" ? "a" : "b";
  const first = get("encryption_encrypt_before_salting", "1") === "1" ? "1" : "0";
  const name = `wcf1e${method}${salted}${where}${first}`;
  return name === "wcf1es1b1" ? "wcf1" : name;
}

/**
 * WoltLab's stored password, for sign-in with the old password later. E is the
 * hash an admin chose (crc32, md5 or sha1). Every formula is from
 * https://github.com/WoltLab/WCF lib/system/user/authentication/password/algorithm/
 * (one class per name below), read 2026-12-31.
 *   wcf1        sha1(salt + sha1(salt + sha1(password)))            version 3
 *   wcf1eXYPZ   E(salt + I); Y=0: I = E(password); Y=1: I = E(salt + W) with
 *               P=b, E(W + salt) with P=a; W = Z=1 ? E(password) : password
 *   wcf2        crypt(crypt(password, hash), hash), bcrypt twice    versions 4 to 5.3
 *   bcrypt      password_verify(password, hash)                     since 5.4
 *   argon2, phpass, phpbb3, pbkdf2 (algo:iterations:length:salt:hash)
 *   cryptmd5    crypt(password, salt)
 *   wbb2        md5(password) or sha1(password)
 *   ipb2        md5(md5(password) + salt)
 *   ipb3 mybb1  md5(md5(salt) + md5(password))
 *   joomla1-3   md5(password + salt)
 *   phpfox3     md5(md5(password) + md5(salt))
 *   smf1 smf2   sha1(lower(username) + password), kept as salt = the name
 *   smf21       bcrypt(lower(username) + password), salt = the name
 *   xf1         sha1(sha1(password) + salt) or sha256(sha256(password) + salt)
 *   xf12        bcrypt
 *   drupal8     its own phpass with sha512
 *   vb3 vb4 vb5, vb5Bcrypt, vb5Argon2: see vbulletin.js
 * Other forums' formulas get the scheme "wcf-<type>". "invalid:" is nobody's.
 */
export function woltlabPasswordHash(row, options = new Map()) {
  const stored = str(row.password);
  const salt = str(row.salt);
  if (stored === "" || /^invalid(?::|$)/i.test(stored)) return undefined;
  if (salt !== "" && SALTED_HEX.test(stored)) {
    const scheme = wcf1Scheme(options);
    return scheme === undefined ? undefined : { scheme, hash: stored, salt };
  }
  if (/^\$2[abxy]\$/.test(stored)) return { scheme: "wcf2", hash: stored };
  const cut = stored.indexOf(":");
  if (cut < 0) return undefined;
  const type = stored.slice(0, cut).toLowerCase();
  const rest = stored.slice(cut + 1);
  const own = Object.hasOwn(SAME_AS, type) ? SAME_AS[type] : /^wcf1(?:e[cms][01][ab][01])?$/.test(type) ? type : KNOWN_TYPES.has(type) ? `wcf-${type}` : undefined;
  if (own === undefined || rest === "") return undefined;
  if (NO_SALT.has(type)) return { scheme: own, hash: rest.replace(/:$/, "") };
  const at = rest.indexOf(":");
  return at < 0 || at === rest.length - 1 ? { scheme: own, hash: rest.replace(/:$/, "") } : { scheme: own, hash: rest.slice(0, at), salt: rest.slice(at + 1) };
}

// ------------------------------------------------------------------- rights

const EVERYONE = "1";
const GUESTS = "2";
const NEVER = -1;
const SEE = "canViewBoard";
const ENTER = "canEnterBoard";
const READ = "canReadThread";
const FILES = "canDownloadAttachment";
const GLOBAL = "user.board.";
/** What opens a board; every version from 3 on has all three. */
const DOORS = [SEE, ENTER, READ];

/** Who may read what stands in these: the exporters named above read them in
 *  3 as well as in 4 and later. In 4 and later NULL is a top board's parentID. */
const HIDING = ["isDeleted", "isDisabled"];
const forumColumns = (isV3) => ({
  have: { thread: HIDING, board: ["isInvisible", "parentID"], board_to_group: ["groupID", ...DOORS] },
  filled: { thread: ["threadID", "boardID"], board: ["boardID", ...(isV3 ? ["parentID"] : [])], board_to_group: ["boardID"] },
});
const POST_COLUMNS = { have: { post: HIDING }, filled: { post: ["postID", "threadID"] } };
const WCF_COLUMNS = {
  have: { acl_option_to_group: ["optionID", "groupID", "optionValue"] },
  filled: { acl_option_to_group: ["objectID"], ...Object.fromEntries(["", "user_"].flatMap((user) => [[`${user}group_option`, ["optionID", "optionName"]], [`${user}group_option_value`, ["groupID", "optionID", "optionValue"]]])) },
};
/** Boards of private threads: Suite 3.1 had them (https://woltlab.com/community/thread/283547-update-woltlab-suite-5-2-6-3-1-14),
 *  WBB4xExporter says "isPrivate ?? 0" as Burning Board 4 (framework 2) didn't. */
const PRIVATE_SINCE = 3;
const PRIVATE_THREADS = { have: { board: ["isPrivate"] } };

/**
 * A visitor is in the groups "Everyone" (1) and "Guests" (2), which every
 * install has under these numbers (WCF install.sql). A right is set per group
 * and board and passed down to the boards under it; where neither group has a
 * setting, the group's right for the whole forum counts. Between the two
 * groups WoltLab's open code lets a yes win (CategoryPermissionHandler); the
 * forum's own code can't be read, so here a no on the board wins: a board too
 * few can be fixed, a leak can't. "Never" (-1) in the global rights beats all.
 */
export class WoltlabGuest {
  /** board id -> right -> group id -> 0 or 1 */
  boards = new Map();
  /** right -> what the two groups say for the whole forum */
  everywhere = new Map();
  known = new Set();
  parentOf;
  constructor(parentOf) {
    this.parentOf = parentOf;
  }

  setBoard(boardId, right, groupId, value) {
    this.known.add(right);
    if (groupId !== EVERYONE && groupId !== GUESTS) return;
    const rights = this.boards.get(boardId) ?? new Map();
    this.boards.set(boardId, rights);
    rights.set(right, { ...rights.get(right), [groupId]: value });
  }

  /** Something is set here that can't be read in full. */
  close(boardId) {
    this.setBoard(boardId, SEE, GUESTS, 0);
  }

  setEverywhere(right, value) {
    this.known.add(right);
    this.everywhere.set(right, [...(this.everywhere.get(right) ?? []), value]);
  }

  allowed(boardId, right) {
    const answers = [EVERYONE, GUESTS].map((group) => this.nearest(boardId, right, group)).filter((v) => v !== undefined);
    if (answers.length > 0) return !answers.includes(0);
    const all = this.everywhere.get(right) ?? [];
    return all.some((v) => v > 0) && !all.includes(NEVER);
  }

  nearest(boardId, right, group) {
    const seen = new Set();
    for (let id = boardId; id !== undefined && !seen.has(id); id = this.parentOf(id)) {
      const own = this.boards.get(id)?.get(right)?.[group];
      if (own !== undefined) return own;
      seen.add(id);
    }
    return undefined;
  }

  canRead(boardId, asParent) {
    const needed = [SEE, ...(this.known.has(ENTER) ? [ENTER] : []), ...(asParent ? [] : [READ])];
    return needed.every((right) => this.allowed(boardId, right));
  }

  canGetFiles(boardId) {
    return !this.known.has(FILES) || this.allowed(boardId, FILES);
  }
}

// --------------------------------------------------------------------- text

/** Old names for [code=x]. */
const CODE_LANGUAGES = new Set(["PHP", "JAVA", "CSS", "HTML", "XML", "TPL", "JS", "C", "MYSQL"]);
const RAW_TAGS = new Set(["CODE", "TT", ...CODE_LANGUAGES]);
const VIDEO_TAGS = new Set(["YOUTUBE", "MYVIDEO", "MYSPACE", "GOOGLEVIDEO", "CLIPFISH", "SEVENLOAD"]);
const OWN_CODES = [...CODE_LANGUAGES, ...VIDEO_TAGS, "TT", "KBD", "MARK", "USER", "GROUP", "WSM", "WSMG", "WSP", "WSE", "WSA", "H1", "H2", "H3", "H4", "H5", "H6"];
const STANDARD = new Set([...OWN_CODES, "B", "I", "U", "S", "SUB", "SUP", "IMG", "QUOTE", "CODE", "LIST", "URL", "EMAIL", "ATTACH", "COLOR", "SIZE", "FONT", "ALIGN", "TABLE", "TR", "TD",
  "MEDIA", "SPOILER", "HTML"]);
const IS_LINK = /^https?:\/\//i;

function newCodes() {
  const codes = new CustomCodes();
  for (const tag of OWN_CODES) codes.set(tag, "text");
  return codes;
}

/** A row of the bbcode table. htmlOpen is `span class="x"`, without the "<". */
function addCode(codes, row) {
  const tag = str(row.bbcodeTag);
  if (tag === "" || STANDARD.has(tag.toUpperCase())) return;
  const open = str(row.htmlOpen);
  const html = open === "" ? "{text}" : `<${open}>{text}</${str(row.htmlClose) || open.split(/\s/)[0]}>`;
  const byProgram = str(row.className) !== "" && num(row.originIsSystem) !== 1;
  codes.addXenforo({ bb_code_id: tag, replace_html: html, bb_code_mode: byProgram ? "callback" : "replace", active: num(row.disabled) === 1 ? 0 : 1 });
}

/** Where a quote points: [quote='Sam','…postID=12#post12'], or data-link. */
function quotedPost(nodes) {
  for (const n of nodes) {
    if (typeof n === "string") continue;
    if (n.tag === "P") {
      const inside = quotedPost(n.children);
      if (inside !== undefined) return inside;
    }
    if (n.tag !== "QUOTE") continue;
    const link = Object.entries(n.attrs).map(([k, v]) => `${k}=${v}`).join("&");
    const m = /(?:^|[?&=/])postid=(\d{1,15})|#post(\d{1,15})/i.exec(link);
    if (m) return m[1] ?? m[2];
  }
  return undefined;
}

/** WoltLab's own tags -> the ones markup.js knows. */
function tidy(nodes) {
  return nodes.flatMap((n) => {
    if (typeof n === "string") return [n];
    const { tag } = n;
    const first = n.value.split(",")[0].replace(/^'|'$/g, "");
    if (CODE_LANGUAGES.has(tag)) return [{ tag: "CODE", value: "", attrs: { lang: tag === "MYSQL" ? "sql" : tag.toLowerCase() }, children: n.children }];
    if (tag === "CODE") return [{ ...n, value: /^\d*$/.test(first) ? "" : first }];
    if (tag === "TT" || tag === "KBD") return [{ ...n, tag: "ICODE" }];
    if (VIDEO_TAGS.has(tag)) {
      const id = first || textOf(n.children).trim();
      return [{ tag: "MEDIA", value: tag.toLowerCase(), attrs: { id, ...(IS_LINK.test(id) ? { url: id } : {}) }, children: [] }];
    }
    if (tag === "MEDIA") {
      const url = textOf(n.children).trim();
      return [{ tag, value: "media", attrs: IS_LINK.test(url) ? { url } : { id: url }, children: [] }];
    }
    // Embeds of its own media library: the file isn't in the database.
    if (/^WS[A-Z]{1,2}$/.test(tag)) return [{ tag: "MEDIA", value: "woltlab", attrs: { id: `${tag.toLowerCase()} ${n.value || textOf(n.children)}`.trim() }, children: [] }];
    const children = tidy(n.children);
    if (/^H[1-6]$/.test(tag)) return [{ ...n, tag: "HEADING", value: tag[1], children }];
    // [url='x','_blank'] and [size=14] read the same with one value.
    return [{ ...n, children }];
  });
}

const DEEPEST = 100;
/** WoltLab's own codes may sit deeper: a flattened [hide] would show its text. */
const DEEPEST_CODE = 400;
const HTML_TAGS = {
  p: "P", div: "P", strong: "B", b: "B", em: "I", i: "I", u: "U", ins: "U", s: "S", del: "S", strike: "S", a: "URL", ul: "LIST", ol: "LIST", li: "LI", blockquote: "QUOTE", "woltlab-quote": "QUOTE",
  "woltlab-spoiler": "SPOILER", pre: "CODE", kbd: "ICODE", code: "ICODE", tt: "ICODE", table: "TABLE", tr: "TR", td: "TD", th: "TH", h1: "H1", h2: "H2", h3: "H3", h4: "H4", h5: "H5", h6: "H6",
};
const NO_END = new Set(["img", "br", "hr", "input", "wbr", "col", "source", "embed"]);
/** Only group rows; a table's rows have to be its own children. */
const ROW_GROUPS = new Set(["tbody", "thead", "tfoot"]);

/** data-attributes="WyJhIiwxXQ==": a list, as JSON, as base64. */
function metaAttributes(encoded) {
  try {
    const list = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))));
    return Array.isArray(list) ? list.map((v) => (v === null || typeof v === "object" ? "" : String(v))) : [];
  } catch {
    return [];
  }
}

function elementFor(tag) {
  const attr = (name) => tag.attrs.get(name) ?? "";
  const el = { tag: HTML_TAGS[tag.name] ?? "SPAN", value: "", attrs: {}, children: [] };
  if (tag.name === "woltlab-metacode") {
    const list = metaAttributes(attr("data-attributes"));
    return { ...el, tag: attr("data-name").toUpperCase() || "SPAN", value: list[0] ?? "" };
  }
  if (tag.name === "woltlab-quote") return { ...el, attrs: { author: attr("data-author"), link: attr("data-link") } };
  if (tag.name === "a") return { ...el, attrs: { url: attr("href") } };
  if (tag.name === "ol") return { ...el, value: "1" };
  if (tag.name === "pre") return { ...el, attrs: { lang: attr("data-highlighter") } };
  if (tag.name === "img") {
    if (/(?:^|\s)smiley(?:\s|$)/.test(attr("class"))) return attr("alt");
    if (attr("data-attachment-id") !== "") return { ...el, tag: "ATTACH", value: attr("data-attachment-id") };
    return { ...el, tag: "IMG", attrs: { src: attr("src") || attr("data-src") } };
  }
  return el;
}

/** Visible HTML -> the tree markup.js renders. A scan, one tag at a time. */
export function htmlTree(html) {
  const root = { tag: "", name: "", children: [] };
  const stack = [root];
  const top = () => stack.at(-1);
  let raw = 0;
  const addText = (s) => {
    if (s === "") return;
    const text = decodeEntities(raw > 0 ? s : s.replace(/\s*\n\s*/g, " "));
    // Between two blocks a space is only how the HTML was laid out.
    if (raw > 0 || text.trim() !== "" || !["", "LIST", "TABLE", "TR"].includes(top().tag)) top().children.push(text);
  };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    addText(html.slice(i, lt < 0 ? html.length : lt));
    if (lt < 0) break;
    const tag = readTag(html, lt);
    if (typeof tag === "string") {
      addText("<");
      i = lt + 1;
      continue;
    }
    i = tag.end;
    if (tag.closing) {
      const depth = stack.findLastIndex((s) => s.name === tag.name);
      if (depth <= 0) continue;
      raw -= stack.slice(depth).filter((s) => s.tag === "CODE").length;
      stack.length = depth;
    } else if (tag.name === "br") {
      top().children.push("\n");
    } else if (!ROW_GROUPS.has(tag.name)) {
      const el = elementFor(tag);
      if (typeof el === "string") {
        if (el !== "") top().children.push(el);
        continue;
      }
      if (stack.length > (tag.name === "woltlab-metacode" ? DEEPEST_CODE : DEEPEST)) continue;
      top().children.push(el);
      if (NO_END.has(tag.name)) continue;
      stack.push(Object.assign(el, { name: tag.name }));
      if (el.tag === "CODE") raw += 1;
    }
  }
  return root.children;
}

/** One post -> forum markup. `html`: the post says it holds HTML. `isSuite`:
 *  from WoltLab Suite 3 on, where that is its own kind of HTML. */
export function convertWoltlabText(text, options = {}) {
  const codes = options.codes ?? newCodes();
  let hidden;
  let parsed;
  if (options.html && options.isSuite) {
    const page = visibleHtml(text.replace(/\r\n?/g, "\n"));
    hidden = page.hidden;
    parsed = htmlTree(page.text);
  } else {
    const code = withoutCode(text.replace(/\r\n?/g, "\n"), options.html ? RAW_TAGS : new Set());
    const page = options.html ? visibleHtml(code.text) : { text: code.text, hidden: [] };
    hidden = page.hidden;
    const source = code.back(options.html ? decodeEntities(htmlToMarkup(page.text)) : page.text);
    parsed = parseBbcode(source, { codes, raw: RAW_TAGS });
  }
  const { tree, count, files } = withoutHidden(parsed, codes);
  for (const part of hidden) for (const m of part.matchAll(/\[attach(?:='?(\d+)[^\][]*)?\](\d*)|data-attachment-id="(\d+)"/gi)) files.add(m[1] ?? (m[2] || m[3]) ?? "");
  const hiddenFiles = new Set([...files].map((name) => /^\s*'?(\d+)'?(?:,|\s*$)/.exec(name)?.[1] ?? name));
  const quoted = quotedPost(tree);
  return { ...renderTree(tidy(tree)), hiddenParts: count + hidden.length, hiddenFiles, ...(quoted !== undefined ? { quoted } : {}) };
}

// --------------------------------------------------------------- first pass

const isOn = (v) => num(v) !== 0;
const id0 = (v) => (str(v) === "0" ? "" : str(v));

const newWcf = () => ({
  users: [], optionNames: new Map(), optionValues: [], aclOptions: new Map(), aclRows: [], types: new Map(), attachments: [], files: new Map(), polls: [], packages: [], major: 0,
  codes: newCodes(), options: new Map(), charset: new OldCharset(), titles: new Map(), defaultLanguage: "", privateMessages: 0,
});
const newWbb = () => ({ boards: new Map(), groupRows: [], threads: new Map(), stubs: [] });

function collectOptionValue(c, row) {
  const group = str(row.groupID);
  if (group === EVERYONE || group === GUESTS) c.optionValues.push([str(row.optionID), num(row.optionValue)]);
}

/** Burning Board 3 calls it without the "wbb_". */
const POSTS_PER_PAGE = /^(?:wbb_)?thread_posts_per_page$/i;

const WCF_COLLECT = {
  user(c, row) {
    c.charset.hear(str(row.username));
    c.users.push({
      id: str(row.userID), name: str(row.username), joined: num(row.registrationDate), password: str(row.password), salt: str(row.salt),
      isBanned: isOn(row.banned), banEnds: num(row.banExpires), waits: num(row.activationCode) !== 0,
    });
  },
  group_option: (c, row) => c.optionNames.set(str(row.optionID), str(row.optionName)),
  user_group_option: (c, row) => c.optionNames.set(str(row.optionID), str(row.optionName)),
  group_option_value: collectOptionValue,
  user_group_option_value: collectOptionValue,
  acl_option: (c, row) => c.aclOptions.set(str(row.optionID), { type: str(row.objectTypeID), name: str(row.optionName) }),
  acl_option_to_group: (c, row) => c.aclRows.push([str(row.optionID), str(row.objectID), row.groupID === null ? null : str(row.groupID), num(row.optionValue)]),
  object_type: (c, row) => c.types.set(str(row.objectTypeID), str(row.objectType)),
  attachment: (c, row) => c.attachments.push({
    // 1.0 calls it a message, 1.1 a container, 2.0 and later an object.
    id: str(row.attachmentID), postId: str(row.objectID ?? row.containerID ?? row.messageID), type: str(row.objectTypeID ?? row.containerType ?? row.messageType),
    filename: str(row.filename ?? row.attachmentName), size: num(row.filesize ?? row.attachmentSize), mime: str(row.fileType), fileId: str(row.fileID),
  }),
  file: (c, row) => c.files.set(str(row.fileID), { filename: str(row.filename), size: num(row.fileSize), mime: str(row.mimeType) }),
  poll: (c, row) => c.polls.push({ id: str(row.pollID), postId: str(row.objectID ?? row.messageID), type: str(row.objectTypeID ?? row.messageType), question: str(row.question) }),
  package(c, row) {
    const id = str(row.package);
    if (id === "com.woltlab.wcf") c.major = parseInt(str(row.packageVersion), 10) || 0;
    if (id !== "" && !id.startsWith(OWN_PACKAGE)) c.packages.push({ id, name: str(row.packageName) || id });
  },
  bbcode: (c, row) => addCode(c.codes, row),
  option(c, row) {
    const name = str(row.optionName);
    if (name.startsWith("encryption_")) c.options.set(name, str(row.optionValue));
    if (POSTS_PER_PAGE.test(name)) c.perPage = str(row.optionValue);
  },
  language(c, row) {
    if (c.defaultLanguage === "" || num(row.isDefault) === 1) {
      c.defaultLanguage = str(row.languageID);
      c.charset.declare(str(row.languageEncoding) || "utf-8");
    }
  },
  language_item(c, row) {
    const name = str(row.languageItem);
    if (!name.startsWith("wbb.board.board")) return;
    const own = num(row.languageUseCustomValue) === 1 ? str(row.languageCustomItemValue) : "";
    c.titles.set(name, new Map([...(c.titles.get(name) ?? []), [str(row.languageID), own || str(row.languageItemValue)]]));
  },
  pm: (c) => { c.privateMessages += 1; },
  conversation_message: (c) => { c.privateMessages += 1; },
};

/** Columns WoltLab doesn't have, that a plugin added to hide things. Their
 *  names are written likeThis, and addon-marks.js reads like_this. */
const snake = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const OWN_COLUMNS = new Set(["is_deleted", "is_disabled"]);

class PluginColumns {
  names = [];
  constructor(columns = []) {
    this.names = columns.map((c) => [c, snake(c)]).filter(([, s]) => !OWN_COLUMNS.has(s) && (saysHidden({ [s]: 1 }) || saysHidden({ [s]: 0 })));
  }

  hide(row) {
    return this.names.some(([name, s]) => row[name] !== undefined && saysHidden({ [s]: row[name] }));
  }
}

const isHiddenRow = (row, columns) => isKept(row.isDeleted) || isKept(row.isDisabled) || (columns?.hide(row) ?? false);

const WBB_COLLECT = {
  board(c, row) {
    const id = str(row.boardID);
    const kind = num(row.boardType);
    c.boards.set(id, {
      id, name: str(row.title), parentId: id0(row.parentID), holdsTopics: kind === KIND_BOARD, isLink: kind === KIND_LINK, takesNoPosts: isOn(row.isClosed),
      // Private: only the author and the staff see a topic. Invisible: left out of every list, and nothing public says a link still opened it.
      shut: isKept(row.isPrivate) || isKept(row.isInvisible) || str(row.password) !== "",
    });
  },
  board_to_group: (c, row) => c.groupRows.push(row),
  thread(c, row, columns) {
    const id = str(row.threadID);
    if (id0(row.movedThreadID) !== "") {
      c.stubs.push([id, str(row.movedThreadID)]);
      return;
    }
    c.threads.set(id, {
      id, boardId: str(row.boardID), title: str(row.topic), firstPostId: str(row.firstPostID), pinned: isOn(row.isSticky) || isOn(row.isAnnouncement), locked: isOn(row.isClosed),
      hidden: isHiddenRow(row, columns),
    });
  },
};

/** { lead, n, instance, suffix } of a wbb table; instance only in version 3. */
function wbbName(table) {
  const m = WBB_NAME.exec(table);
  return m ? { prefix: table.slice(0, table.length - m[4].length), lead: m[1], n: m[2], isV3: m[3] !== undefined, suffix: m[4] } : null;
}

/** The first install whose tables are all there; `given` is the owner's choice. */
function findForum(tables, given) {
  const found = [...tables].map(wbbName).filter((t) => t?.suffix === "post" && (given === undefined || t.prefix === given) &&
    ["board", "thread"].every((s) => tables.has(t.prefix + s)) && tables.has(`${t.lead}wcf${t.n}_user`));
  const [first] = found.sort((a, b) => a.prefix.length - b.prefix.length || (a.prefix < b.prefix ? -1 : 1));
  if (!first) throw new Error(`This backup doesn't have the ${LABEL} tables (wbb1_post, wbb1_thread, wbb1_board, wcf1_user, or wbb1_1_… in version 3). Is it the right file?`);
  const wcf = `${first.lead}wcf${first.n}_`;
  const needed = first.isV3 ? [`${first.prefix}board_to_group`, `${wcf}group_option`, `${wcf}group_option_value`]
    : [`${wcf}acl_option`, `${wcf}acl_option_to_group`, `${wcf}object_type`, `${wcf}user_group_option`, `${wcf}user_group_option_value`];
  needPermissionTables(tables, "", needed, LABEL);
  return { ...first, wcf };
}

async function firstPass(reopen, options) {
  const tables = new Map();
  const seen = new SeenColumns();
  const buckets = new Map();
  const bucket = (prefix, make) => {
    const c = buckets.get(prefix) ?? make();
    buckets.set(prefix, c);
    return c;
  };
  const marks = new AddonMarks({ topic: ["thread_id"], post: ["post_id"], known: OWN_TABLES });
  const wbbTable = (t) => {
    const name = wbbName(t);
    return name && WBB_TABLES.includes(name.suffix) ? name : null;
  };
  const want = (t) => WCF_NAME.test(t) || wbbTable(t) !== null || marks.wants(t);
  const onCreateTable = (t, columns) => {
    tables.set(t, new PluginColumns(columns));
    marks.create(t, columns.map(snake));
  };
  for await (const { table, row } of rows(reopen(), want, { onCreateTable, onColumns: seen.hear })) {
    if (!tables.has(table)) tables.set(table, new PluginColumns());
    if (marks.wants(table)) marks.add(table, Object.fromEntries(Object.entries(row).map(([k, v]) => [snake(k), v])));
    const wcf = WCF_NAME.exec(table);
    const wbb = wcf ? null : wbbTable(table);
    if (wcf) WCF_COLLECT[wcf[3]](bucket(table.slice(0, -wcf[3].length), newWcf), row);
    else if (wbb) WBB_COLLECT[wbb.suffix](bucket(wbb.prefix, newWbb), row, tables.get(table));
  }
  const where = findForum(new Set(tables.keys()), options.prefix);
  const forum = buckets.get(where.prefix) ?? newWbb();
  const base = buckets.get(where.wcf) ?? newWcf();
  needColumns(seen, where.prefix, forumColumns(where.isV3), LABEL);
  needColumns(seen, where.wcf, WCF_COLUMNS, LABEL);
  if (!where.isV3 && (base.major === 0 || base.major >= PRIVATE_SINCE)) needColumns(seen, where.prefix, PRIVATE_THREADS, LABEL);
  needDoors(base);
  options.onAddons?.(tables.has(`${where.wcf}package`) ? base.packages : null);
  for (const t of forum.threads.values()) base.charset.hear(t.title);
  hideMarked(forum.threads, new Set([...marks.marked("topic", where.prefix), ...marks.marked("topic", where.wcf)]));
  const markedPosts = new Set([...marks.marked("post", where.prefix), ...marks.marked("post", where.wcf)]);
  return { ...where, forum, base, markedPosts, columns: tables.get(`${where.prefix}post`) };
}

/** The three rights must be known by name, for the whole forum and, where a
 *  board has settings of its own, for boards; else those settings say nothing. */
function needDoors({ optionNames, aclOptions, aclRows, types }) {
  const names = new Set(optionNames.values());
  const ofBoards = new Set([...aclOptions.values()].filter(({ type }) => types.get(type) === BOARD_TYPE).map(({ name }) => name));
  const lost = DOORS.filter((right) => !names.has(GLOBAL + right) || (aclRows.length > 0 && !ofBoards.has(right)));
  if (lost.length === 0) return;
  throw new Error(`This backup doesn't say what the ${LABEL} rights ${lost.join(", ")} are set to, so private boards can't be told from public ones. Export the whole database, structure and data, and try again.`);
}

// ------------------------------------------------------ putting it together

function guestOf({ forum, base, isV3 }, boards) {
  const guest = new WoltlabGuest((id) => boards.get(id)?.parentId);
  if (isV3) {
    for (const row of forum.groupRows) {
      if (row.groupID === null || DOORS.some((right) => row[right] === null)) guest.close(str(row.boardID));
      for (const [right, value] of Object.entries(row)) {
        // -1: not set here.
        if (right.startsWith("can") && value !== null && num(value) !== NEVER) guest.setBoard(str(row.boardID), right, str(row.groupID), num(value));
      }
    }
  } else {
    for (const [optionId, boardId, groupId, value] of base.aclRows) {
      const option = base.aclOptions.get(optionId);
      const type = base.types.get(option?.type);
      // Whose setting, or what it's about, is lost: it may have shut this board.
      if (groupId === null || !option?.name || !type) guest.close(boardId);
      else if (type === BOARD_TYPE) guest.setBoard(boardId, option.name, groupId, value === 1 ? 1 : 0);
    }
  }
  for (const [optionId, value] of base.optionValues) {
    const name = base.optionNames.get(optionId) ?? "";
    if (name.startsWith(GLOBAL)) guest.setEverywhere(name.slice(GLOBAL.length), value);
  }
  for (const name of base.optionNames.values()) if (name.startsWith(GLOBAL)) guest.known.add(name.slice(GLOBAL.length));
  return guest;
}

function membersOf(base, now) {
  const members = new MemberBook();
  for (const u of base.users) {
    const name = base.charset.fix(u.name);
    const isOut = u.waits || (u.isBanned && isStillOn(u.banEnds, now));
    const passwordHash = isOut ? undefined : woltlabPasswordHash(u, base.options);
    members.add({ sourceId: u.id, displayName: name, sourceUsername: name, ...(u.joined > 0 ? { joinedAt: u.joined } : {}), ...(passwordHash ? { passwordHash } : {}) });
  }
  base.users = [];
  return members;
}

/** Files and polls of posts, by post. Avatars and the rest stay out. */
function ofPosts(base, list) {
  const out = new Map();
  for (const item of list) {
    const type = base.types.get(item.type) ?? item.type;
    if ((type !== POST_TYPE && type !== "post") || id0(item.postId) === "") continue;
    out.set(item.postId, [...(out.get(item.postId) ?? []), item]);
  }
  return out;
}

function boardName({ base }, title) {
  const names = base.titles.get(title);
  return base.charset.fix(names?.get(base.defaultLanguage) ?? [...(names?.values() ?? [])][0] ?? title);
}

const topicPath = (isV3, id) => (isV3 ? `/index.php?page=Thread&threadID=${id}` : `/index.php?thread/${id}/`);
const postPath = (isV3, id) => (isV3 ? `/index.php?page=Thread&postID=${id}#post${id}` : `/index.php?thread/&postID=${id}#post${id}`);

/** Stream a Burning Board 3 to WoltLab Suite Forum 6 export as bundle batches. */
export async function* readBurningboard(reopen, options = {}) {
  const found = await firstPass(reopen, options);
  const { prefix, isV3, forum, base, markedPosts, columns } = found;
  const boards = new Map([...forum.boards].map(([id, b]) => [id, { ...b, name: boardName(found, b.name) }]));
  for (const t of forum.threads.values()) Object.assign(t, { title: base.charset.fix(t.title), oldPaths: [topicPath(isV3, t.id)] });
  for (const [stub, target] of forum.stubs) {
    const topic = forum.threads.get(target);
    if (topic) topic.aliases = [...(topic.aliases ?? []), stub];
  }
  const guest = guestOf(found, boards);
  const closed = new ClosedBoards(boards, (id, asParent) => boards.get(id)?.shut !== true && guest.canRead(id, asParent));
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  out.perPage(base.perPage);
  const places = new BoardPlaces(boards, closed);
  const members = membersOf(base, clockOf(options));
  const orderer = new TopicOrderer();
  const ctx = { out, places, orderer, members };
  places.all(out);
  listPrivateMessages(base.privateMessages, out);
  const attachments = ofPosts(base, base.attachments);
  const polls = ofPosts(base, base.polls);
  const site = siteBase(options.oldSiteUrl);
  const fileUrl = (id) => (site === undefined ? undefined : `${site}/index.php?${isV3 ? `page=Attachment&attachmentID=${id}` : `attachment/${id}/`}`);
  // The version tells BBCode with HTML allowed from the suite's own HTML.
  const isSuite = !isV3 && base.major >= HTML_SINCE;

  for await (const { row } of rows(reopen(), new Set([`${prefix}post`]), { onColumns: columnsNeeded(prefix, POST_COLUMNS, LABEL) })) {
    const id = str(row.postID);
    const topic = forum.threads.get(str(row.threadID));
    const hidden = isHiddenRow(row, columns) || markedPosts.has(id);
    for (const poll of polls.get(id) ?? []) sendPoll(ctx, topic && { ...topic, hidden: topic.hidden || hidden }, id, base.charset.fix(poll.question));
    sendPost(ctx, topic, {
      id,
      hidden,
      createdAt: num(row.time),
      editedAt: num(row.lastEditTime),
      author() {
        const name = base.charset.fix(str(row.username));
        return id0(row.userID) === "" ? members.use(guestId(name), name || "Guest", out) : members.use(str(row.userID), name, out);
      },
      render: () => convertWoltlabText(base.charset.fix(str(row.message)), { codes: base.codes, html: isOn(row.enableHtml), isSuite }),
      replyTo: (rendered) => rendered.quoted,
      files: (attachments.get(id) ?? []).map((a) => {
        const file = base.files.get(a.fileId) ?? a; // 6.1 moved the names to a table of files
        return { id: a.id, filename: file.filename, size: file.size, mime: file.mime, url: fileUrl(a.id) };
      }),
      noFiles: topic !== undefined && !guest.canGetFiles(topic.boardId),
      oldPaths: [postPath(isV3, id)],
    });
    const full = out.take();
    if (full) yield full;
  }
  const late = orderer.finish((id) => {
    const topic = forum.threads.get(id);
    return { title: topic?.title ?? "", extras: topic ? topicExtras(topic, boards) : {} };
  });
  late.forEach((p) => out.post(p));
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}
