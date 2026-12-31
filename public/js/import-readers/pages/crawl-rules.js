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

// Which addresses of an old forum a guest-only crawl may ask for. It is a list
// of what is allowed, one per forum software: boards, topics, their pages and
// attached pictures. Everything else (signing in, posting, searching, profiles,
// private messages, "mark read") has no rule, so it is never asked for.
//
// The browser (crawl.js) reads links with it and the Worker (api/import/crawl.js)
// checks every address and every redirect with it again.

export const CRAWL_ENGINES = Object.freeze(["phpbb", "vbulletin", "smf", "invision", "xenforo", "mybb", "vanilla", "generic"]);
/** What robots.txt calls us. */
export const CRAWLER_NAME = "WemposForumRescue";
export const MAX_PAGES_PER_CALL = 6;

const MAX_ADDRESS = 2048;
const MAX_FOLDERS = 3;
const NUM = /^\d{1,10}$/;
const PICTURE = /\.(?:avif|bmp|gif|jpe?g|png|webp)$/i;

// ---- the rules ----
// path   what stands after the forum's folder, with ?word when the query starts with a bare word
// need   parameters it can't do without; the first one is the id, unless the path names it
// keep   parameters that make it another page; the rest is dropped (session ids, sorting, highlights)
// add    what makes the software show everything instead of last month

const topic = (path, rest = {}) => ({ kind: "topic", path, ...rest });
const board = (path, rest = {}) => ({ kind: "board", path, ...rest });
const image = (path, rest = {}) => ({ kind: "image", path, ...rest });
const index = (path) => ({ kind: "index", path });

const PAGE = { page: NUM };
const START = { start: NUM };
const EVERY_AGE = { vbulletin: { daysprune: "-1" }, mybb: { datecut: "9999" } };
// "Community settings"-like places of vBulletin 5, whose boards are bare words.
const VB5_BOARD = /^forum(?:\/(?!page\d|(?:help|search|member|members|settings|private|social-groups|blogs?|articles|contact-us)(?:\/|$))[a-z0-9_-]+){1,4}(?:\/page(?<page>\d+))?$/i;

const RULES = {
  phpbb: [
    topic(/^viewtopic\.php$/, { need: { t: NUM }, keep: START }),
    board(/^viewforum\.php$/, { need: { f: NUM }, keep: START }),
    image(/^download\/file\.php$/, { need: { id: NUM }, keep: { mode: /^view$/ } }),
    image(/^download\.php$/, { need: { id: NUM } }),
    // The usual "SEO" add-ons: some-title-t12-15.html, topic12.html, board-f3.html
    topic(/^[^/?]*(?:-t|topic)(?<id>\d+)(?:-(?<start>\d+))?\.html$/),
    board(/^[^/?]*(?:-f|forum)(?<id>\d+)(?:-(?<start>\d+))?\.html$/),
  ],
  vbulletin: [
    topic(/^showthread\.php$/, { need: { t: NUM }, keep: PAGE }),
    topic(/^(?:showthread\.php\?|threads\/)(?<id>\d+)(?:-[^/]*)?(?:\/page(?<page>\d+))?\/?$/, { keep: PAGE }),
    board(/^forumdisplay\.php$/, { need: { f: NUM }, keep: PAGE, add: EVERY_AGE.vbulletin }),
    board(/^(?:forumdisplay\.php\?|forums\/)(?<id>\d+)(?:-[^/]*)?(?:\/page(?<page>\d+))?\/?$/, { keep: PAGE, add: EVERY_AGE.vbulletin }),
    image(/^attachment\.php$/, { need: { attachmentid: NUM } }),
    image(/^filedata\/fetch$/, { need: { id: NUM } }),
    topic(/^forum\/(?:[^/?]+\/){1,4}(?<id>\d+)-[^/?]+(?:\/page(?<page>\d+))?$/),
    board(VB5_BOARD),
    index(/^forum\.php$/),
  ],
  smf: [
    image(/^index\.php$/, { need: { attach: NUM, action: /^dlattach$/ }, keep: { topic: /^\d+(?:\.0)?$/, image: /^$/ } }),
    topic(/^index\.php$/, { need: { topic: /^(\d{1,10})(?:\.(\d{1,10}|msg\d+|new|from\d+))?$/ } }),
    board(/^index\.php$/, { need: { board: /^(\d{1,10})(?:\.(\d{1,10}))?$/ } }),
    topic(/^index\.php\/topic,(?<id>\d+)\.(?<start>\d+)\.html$/),
    board(/^index\.php\/board,(?<id>\d+)\.(?<start>\d+)\.html$/),
  ],
  invision: [
    topic(/^(?:index\.php(?:\?\/|\/))?topic\/(?<id>\d+)(?:-[^/]*)?(?:\/page\/(?<page>\d+))?\/?$/, { keep: PAGE }),
    topic(/^(?:index\.php(?:\?\/|\/))?topic\/(?<id>\d+)(?:-[^/]*)?\/page__st__(?<start>\d+)\/?$/),
    topic(/^index\.php$/, { need: { showtopic: NUM }, keep: { st: NUM } }),
    board(/^(?:index\.php(?:\?\/|\/))?forum\/(?<id>\d+)(?:-[^/]*)?(?:\/page\/(?<page>\d+))?\/?$/, { keep: PAGE }),
    board(/^(?:index\.php(?:\?\/|\/))?forum\/(?<id>\d+)(?:-[^/]*)?\/page__st__(?<start>\d+)\/?$/),
    board(/^index\.php$/, { need: { showforum: NUM }, keep: { st: NUM } }),
    image(/^applications\/core\/interface\/file\/attachment\.php$/, { need: { id: NUM }, keep: { key: /^[\w-]{1,64}$/ } }),
    image(/^index\.php$/, { need: { attach_id: NUM, app: /^core$/, module: /^attach$/, section: /^attach$/ } }),
    image(/^index\.php$/, { need: { id: NUM, act: /^attach$/i, type: /^post$/ } }),
  ],
  xenforo: [
    topic(/^(?:index\.php\?)?threads\/(?:[^/]*\.)?(?<id>\d+)(?:\/page-(?<page>\d+))?\/?$/, { keep: PAGE }),
    board(/^(?:index\.php\?)?(?:forums|categories)\/(?:[^/]*\.)?(?<id>\d+)(?:\/page-(?<page>\d+))?\/?$/, { keep: PAGE }),
    board(/^(?:index\.php\?)?forums\/(?<id>[a-z0-9_][a-z0-9_-]*)(?:\/page-(?<page>\d+))?\/?$/i, { keep: PAGE }),
    image(/^(?:index\.php\?)?attachments\/(?:[^/]*\.)?(?<id>\d+)\/?$/),
    index(/^index\.php\?forums\/?$/),
  ],
  mybb: [
    topic(/^showthread\.php$/, { need: { tid: NUM }, keep: PAGE }),
    topic(/^thread-(?<id>\d+)(?:-page-(?<page>\d+))?\.html$/),
    topic(/^Thread-(?<id>[^/?]+)$/, { keep: PAGE }),
    board(/^forumdisplay\.php$/, { need: { fid: NUM }, keep: PAGE, add: EVERY_AGE.mybb }),
    board(/^forum-(?<id>\d+)(?:-page-(?<page>\d+))?\.html$/, { add: EVERY_AGE.mybb }),
    board(/^Forum-(?<id>[^/?]+)$/, { keep: PAGE, add: EVERY_AGE.mybb }),
    image(/^attachment\.php$/, { need: { aid: NUM } }),
  ],
  vanilla: [ // bookmarking, closing and the like have a word where the number goes
    topic(/^discussion\/(?<id>\d{1,10})(?:\/(?!p\d+\/?$)[^/?]*)?(?:\/p(?<page>\d+))?\/?$/),
    board(/^categories\/(?<id>(?!(?:all|followed)(?:\/|$))[^/?]+)(?:\/p(?<page>\d+))?\/?$/),
    index(/^categories\/?$/),
  ],
};
// Forums we have no reader for: every shape above that says what it is, and a few more.
RULES.generic = [
  ...Object.entries(RULES).flatMap(([name, rules]) => (name === "vbulletin" ? rules.slice(0, 6) : rules)),
  topic(/^viewtopic\.php$/, { need: { id: NUM }, keep: { p: NUM } }), // PunBB, FluxBB
  board(/^viewforum\.php$/, { need: { id: NUM }, keep: { p: NUM } }),
  topic(/^(?:index\.php\?)?(?:thread|topic|discussion)\/(?<id>\d+)(?:-[^/]*)?\/?$/, { keep: { pageNo: NUM, page: NUM } }), // WoltLab and the like
  board(/^(?:index\.php\?)?(?:board|forum)\/(?<id>\d+)(?:-[^/]*)?\/?$/, { keep: { pageNo: NUM, page: NUM } }),
];
/** Front pages, also of a forum one folder down from the address the owner gave. */
const FRONT = [index(/^(?:index\.php)?$/), index(/^(?:forums?|foros?|community|boards?|bbs|phpbb\d?|smf|mybb|vb|vbulletin)\/?$/i), index(/^forum\.php$/)];

/** Nothing under these, whatever a rule says. (A board may be called "calendar": /forums/calendar/.) */
const CLOSED_DOORS = /(?:^|(?<!forums|categories)\/)(?:admin(?:cp)?|login|logout|lost-password|register|ucp|usercp|account|member(?:list|s)?|profile|user|private|conversations|messenger|search|posting|newreply|newthread|editpost|report|moderat(?:e|ion|or)|modcp|mcp|cron|misc|calendar|avatars?|profilepics?)(?:\.php|\/|$)/i;
/** A parameter that makes the software do something. A rule that wants one says so. */
const DOES = new Set(["action", "act", "do", "mode", "app", "module", "section", "controller", "sa", "area", "view", "markread", "mark", "watch", "unwatch", "bookmark", "hash", "securitytoken", "_xftoken", "csrfkey", "my_post_key"]);
/** `view=` only picks where to land, `mode=` how to show it: the plain address is the same page. */
const HARMLESS = { view: /^(?:next|previous|print|unread|newpost|getnewpost|findpost|getlastpost)$/i, mode: /^(?:linear|threaded|hybrid)$/i };

// ---- reading an address ----

function readQuery(search) {
  const pieces = search.replace(/^\?/, "").split(/[&;]/).filter(Boolean);
  const bare = pieces.length > 0 && !pieces[0].includes("=") && /[-/.\d]/.test(pieces[0]) ? pieces.shift() : "";
  const query = new Map(pieces.map((piece) => {
    const at = piece.indexOf("=");
    return at < 0 ? [piece, ""] : [piece.slice(0, at), piece.slice(at + 1)];
  }));
  return { bare, query };
}

const isDoing = (name, value) => DOES.has(name.toLowerCase().replace(/(?:\[|%5b).*$/i, "")) && !HARMLESS[name]?.test(value);

/** The parameters `rule` leaves in, or null when one it needs isn't there or one asks for more than reading. */
function keptBy(rule, query) {
  const { need = {}, keep = {} } = rule;
  const wanted = { ...need, ...keep };
  for (const name of Object.keys(need)) if (!need[name].test(query.get(name) ?? "")) return null;
  for (const [name, value] of query) if (!(name in wanted) && isDoing(name, value)) return null;
  return Object.keys(wanted).filter((name) => query.has(name) && wanted[name].test(query.get(name))).map((name) => [name, query.get(name)]);
}

const SMF_PLACE = /^(\d+)(?:\.(\d+))?/;
const whole = (value, usual) => String(Number(value ?? usual));

/** What the match says: whose page it is, where in it, and the address in its one shape. */
function describe(rule, groups, path, kept) {
  const [first] = Object.keys(rule.need ?? {});
  let params = kept;
  let id = groups.id ?? kept.find(([name]) => name === first)?.[1] ?? "";
  let place = groups.page ?? groups.start;
  let isFirst = place !== undefined && Number(place) <= (groups.page === undefined ? 0 : 1);
  if (["topic", "board"].includes(first) && rule.kind === first) { // SMF: topic=12.15
    const [, number, start = "0"] = SMF_PLACE.exec(id);
    [id, place, isFirst] = [number, start, Number(start) === 0];
    params = [[first, `${number}.${start}`]];
  }
  params = params.filter(([name, value]) => {
    if (!["page", "pageNo", "p", "start", "st"].includes(name) || rule.need?.[name]) return true;
    place = whole(value);
    isFirst = Number(value) <= (["start", "st"].includes(name) ? 0 : 1);
    return !isFirst;
  });
  const shown = isFirst ? path.replace(/\/page-?\/?[01]\/?$|\/page__st__0\/?$/, "/").replace(/\/p[01]\/?$/, "").replace(/-page-[01](?=\.html$)|-0(?=\.html$)/, "") : path;
  const search = [...params, ...Object.entries(rule.add ?? {})].map(([name, value]) => (value === "" ? name : `${name}=${value}`)).join(rule.kind === "image" ? ";" : "&");
  return { id, place: isFirst || place === undefined ? "" : whole(place), address: shown + (search && (shown.includes("?") ? "&" : "?") + search) };
}

function match(rules, path, query) {
  for (const rule of rules) {
    const found = rule.path.exec(path);
    const kept = found && keptBy(rule, query);
    if (kept) return { kind: rule.kind, ...describe(rule, found.groups ?? {}, path, kept) };
  }
  return null;
}

/**
 * A link of the old forum at `base` ("https://old.example/forum/"): its kind,
 * whose page it is, and its address in the one shape we ask for. Null for
 * anything a crawl may not open.
 *   { kind: "index"|"board"|"topic"|"image", id, place, root, key, url }
 * place: "" on a first page, else the page number or the first post's place.
 * root: folders between the base and the forum. key: the same for every
 * spelling of the same page.
 */
export function readAddress(link, engine, base) {
  const home = URL.parse(base);
  const url = typeof link === "string" && link.length <= MAX_ADDRESS ? URL.parse(link) : null;
  if (!url || !home || !isInside(url, home) || !Object.hasOwn(RULES, engine)) return null;
  const path = url.pathname.slice(home.pathname.length);
  if (/%(?:2f|5c|00)|\/\//i.test(url.pathname) || CLOSED_DOORS.test(path)) return null;
  const { bare, query } = readQuery(url.search);
  if (CLOSED_DOORS.test(bare)) return null;
  const answer = (root, { kind, id, place, address }) => ({
    kind, id, place, root, key: kind === "index" ? `index:${root}${address}` : `${kind}:${root}${id}:${place}`, url: home.origin + home.pathname + root + address,
  });

  const folders = path.split("/");
  const deepest = Math.min(MAX_FOLDERS, folders.length - 1);
  for (let depth = 0; depth <= deepest; depth += 1) {
    const root = folders.slice(0, depth).map((name) => `${name}/`).join("");
    const rest = path.slice(root.length) + (bare && `?${bare}`);
    const found = match(RULES[engine], rest, query);
    if (found) return answer(root, found);
    const isPlainFolder = depth > 0 && rest === "";
    const front = isPlainFolder || bare || [...query].some(([name]) => !/^(?:s|sid|phpsessid)$/i.test(name)) ? null : FRONT.some((rule) => rule.path.test(rest));
    if (front) return answer(root, { kind: "index", id: "", place: "", address: rest.replace(/^index\.php$/, "") });
  }
  if (PICTURE.test(path) && !bare) return { kind: "image", id: path, place: "", root: "", key: `image:${path}`, url: home.origin + url.pathname };
  return null;
}

/** On the same host, in the same folder, and nothing odd about it. */
function isInside(url, home) {
  return ["http:", "https:"].includes(url.protocol) && url.hostname === home.hostname && !url.port && !url.username && !url.password
    && (url.pathname.startsWith(home.pathname) || `${url.pathname}/` === home.pathname);
}

/** Same host, whatever the folder. */
export const isSameHost = (link, base) => URL.parse(link)?.hostname === URL.parse(base)?.hostname;

export const crawlable = (url, engine, base) => readAddress(url, engine, base) !== null;

// ---- robots.txt (RFC 9309) ----

const MAX_RULES = 500;

/** Our group's rules, or everybody's: { rules: [[allowed, path]], delay (seconds), cut } */
export function readRobots(text) {
  const groups = [];
  let group = null;
  let naming = false;
  for (const line of text.split(/\r\n|\r|\n/)) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).split("#", 1)[0].trim();
    if (name === "user-agent") {
      if (!naming) groups.push(group = { names: [], rules: [], delay: 0 });
      group.names.push(value.toLowerCase());
      naming = true;
    } else if (group && ["allow", "disallow", "crawl-delay"].includes(name)) {
      naming = false;
      if (name === "crawl-delay") group.delay = Math.max(group.delay, Number(value) || 0);
      else if (value) group.rules.push([name === "allow", value]);
    }
  }
  const own = groups.filter(({ names }) => names.some((name) => name.split("/")[0] === CRAWLER_NAME.toLowerCase()));
  const ours = own.length ? own : groups.filter(({ names }) => names.includes("*"));
  const rules = ours.flatMap((one) => one.rules);
  return { rules: rules.slice(0, MAX_RULES), delay: Math.max(0, ...ours.map(({ delay }) => delay)), cut: rules.length > MAX_RULES };
}

/** Does `pattern` (with * and $) fit the start of `path`? Goes left to right, once. */
function fits(pattern, path) {
  const isWhole = pattern.endsWith("$");
  const parts = (isWhole ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const [i, part] of parts.slice(1).entries()) {
    if (isWhole && i === parts.length - 2) return path.length - part.length >= at && path.endsWith(part);
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return !isWhole || at === path.length;
}

/** The longest rule that fits wins, and "allow" wins a draw. */
export function robotsAllow(rules, address) {
  const url = new URL(address);
  const path = url.pathname + url.search;
  let [allowed, longest] = [true, -1];
  for (const [isAllow, pattern] of rules) {
    if (pattern.length < longest || (pattern.length === longest && !isAllow) || !fits(pattern, path)) continue;
    [allowed, longest] = [isAllow, pattern.length];
  }
  return allowed;
}

// ---- the Worker's answer: frames ----
// Each page is 4 bytes (the length of the head, big end first), the head as
// JSON, and head.size bytes of the page just as it came.

/** The first bytes of one page's frame. */
export function frameHead(head) {
  const json = new TextEncoder().encode(JSON.stringify(head));
  const out = new Uint8Array(4 + json.length);
  new DataView(out.buffer).setUint32(0, json.length);
  out.set(json, 4);
  return out;
}

const MAX_HEAD = 64 * 1024;
const MAX_FRAME = 4 * 1024 * 1024;

/** Reads a stream of frames: { head, bytes } one by one. A cut-off end is left out. */
export async function* readFrames(stream) {
  const reader = stream.getReader();
  let held = new Uint8Array(0);
  const has = async (size) => {
    const parts = [held];
    let length = held.length;
    while (length < size) {
      const { done, value } = await reader.read();
      if (done) return false;
      parts.push(value);
      length += value.length;
    }
    if (parts.length > 1) {
      held = new Uint8Array(length);
      let at = 0;
      for (const part of parts) {
        held.set(part, at);
        at += part.length;
      }
    }
    return true;
  };
  const take = (size) => {
    const out = held.slice(0, size);
    held = held.subarray(size);
    return out;
  };
  try {
    while (await has(4)) {
      const headSize = new DataView(take(4).buffer).getUint32(0);
      if (headSize > MAX_HEAD || !(await has(headSize))) return;
      const head = JSON.parse(new TextDecoder().decode(take(headSize)));
      const size = Number(head.size) || 0;
      if (size > MAX_FRAME || !(await has(size))) return;
      yield { head, bytes: take(size) };
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
