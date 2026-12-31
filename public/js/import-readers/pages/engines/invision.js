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

// Reads saved pages of Invision Power Board 1.3 (with InvisionFree and
// ZetaBoards), 2.x and its lo-fi pages, 3.x, and Invision Community 4 and 5,
// whatever the theme.
//
// Invision is paid software: none of its code was run or copied. What its pages
// look like comes from open-source tools that read them, on 2026-12-31:
// - 1.3: SprocketFish, drivers/jdmu_driver.py: https://github.com/Jamongkad/SprocketFish
// - 2.x: a saved post somebody asked help with: https://unixforum.org/viewtopic.php?t=137088
//   and pack_4pda_topic.py: https://github.com/Leostrange/4pda-mcp-server
// - 3.x: a reader's own script: https://github.com/jaredsohn/userscript (scripts/1/108922.user.js)
// - 4.x: forum-dl 0.3.0, extractors/invision.py (MIT): https://pypi.org/project/forum-dl/0.3.0/
// - 4.x and 5: forumscraper, reliq/invision (GPL-3.0): https://github.com/TUVIMEN/forumscraper
// - ZetaBoards: https://github.com/djm/zetaboards-backup, https://github.com/Sanqui/zetaboards-scrape
//   and https://wiki.archiveteam.org/index.php/Zetaboards
// Lo-fi pages, error pages, polls and the exact 3.x lists had no such source:
// they are written from memory and proven on made-up pages only.
//
// It leans on post ids, addresses, data- attributes and scripts' own variables.
// Class names are a first choice, words are never read.
//
// Beyond the shared contract: `signedIn` is left out when nothing on the page
// tells, `hidden: true` marks a topic only staff saw (its posts are memberOnly
// too), and a 1.3 category, which has ids of its own, gets the id "c1".
import { El } from "../html-tree.js";

export const id = "invision";

/** What every guest gets where a member has a secret hash (2.x and 3.x). */
const GUEST_HASH = "880ea6a14ea49e853634fbdc5015a024";
const MARK = /^(?:entry|elComment_|post_id_|post-|comment-|p-)(\d+)(?:_wrap)?$/;
const AUTHOR = [".cAuthorPane_author", ".ipsEntry__username", ".author.vcard", ".normalname", ".unreg", ".c_username", ".postname", '[id^="post-member-"]'];
const SIGNATURE = '.signature, [data-role="memberSignature"], .c_sig';
const EDITED = ".edit, .editby, [data-excludequote]";
const CRUMBS = '#navstrip, #breadcrumb, .breadcrumb, .ipsBreadcrumb, [data-role="breadcrumbList"], .ipbnav, #nav';
const WIDGET = "[data-blockid], .ipsWidget, #ipsLayout_sidebar, .ipsSideBlock, select, nav";
const HEADING = "h1, h2, h3, h4, th, caption, .maintitle, .category_block";
const ELSEWHERE = new Set(["activity", "announcement", "blog", "blogs", "calendar", "discover", "events", "files", "gallery", "leaderboard", "login", "logout", "members", "messenger", "modcp", "msg", "notifications", "online", "profile", "register", "search", "settings", "staff", "stats", "store", "tags", "user"]);

// ---- addresses ----

/** What an address points at: `{ topic, board, user, post, st, page, lofi }`,
 *  only what it names. `st` is how many posts (or topics) come before. */
export function address(href, base = "") {
  const at = parts(href, base);
  if (!at) return {};
  const { q, path, hash } = at;
  const act = (q.act ?? "").toLowerCase();
  const kind = q.app === "forums" || q.module === "forums" ? q.section ?? q.controller : undefined;
  const out = {};
  const set = (name, value) => {
    const m = /^\d+/.exec(value ?? "");
    if (m) out[name] ??= name === "st" || name === "page" ? Number(m[0]) : m[0];
  };
  set("topic", q.showtopic ?? (act === "st" ? q.t : kind?.startsWith("topic") ? q.t ?? q.id : ""));
  set("board", q.showforum ?? (act === "sf" ? q.f : kind === "forums" ? q.f ?? q.id : ""));
  set("user", q.showuser ?? (act === "profile" ? q.mid : q.module === "members" && q.controller === "profile" ? q.id : ""));
  if (act === "findpost" || kind === "findpost") set("post", q.pid ?? q.p);
  if (q.view === "findpost") set("post", q.p);
  if (q.do?.toLowerCase() === "findcomment") set("post", q.comment);
  for (let i = 0; i < path.length; i += 1) {
    const next = path[i + 1] ?? "";
    const after = path.slice(i + 2);
    const name = path[i].toLowerCase();
    if ((name === "topic" || name === "forum") && /^\d+(?:-|$)/.test(next)) {
      set(name === "topic" ? "topic" : "board", next);
      if (/^\d+$/.test(next) && /^\d+$/.test(after[0] ?? "")) set("page", after[0]); // ZetaBoards
      if (after[0] === "page") set("page", after[1]);
      else if (after[0]?.startsWith("page-")) set("page", after[0].slice(5));
      else if (after[0]?.startsWith("page__")) {
        const pairs = after[0].split("__");
        for (let j = 1; j + 1 < pairs.length; j += 2) {
          if (pairs[j] === "st") set("st", pairs[j + 1]);
          if (["p", "pid", "gopid"].includes(pairs[j])) set("post", pairs[j + 1]);
        }
      }
    } else if ((name === "user" || name === "profile") && after.length === 0) set("user", next);
    else if (name === "single") set("post", q.p);
    else if (name === "lofiversion") {
      const m = /^([tf])(\d{1,12})(?:-(\d{1,9}))?\.html/.exec(path[path.length - 1]);
      out.lofi = true;
      if (m) set(m[1] === "t" ? "topic" : "board", m[2]);
      if (m) set("st", m[3]);
    }
  }
  if (!out.topic && !out.board && !out.post && !act && !q.app && /^\d+$/.test(q.c ?? "")) out.board = `c${q.c}`;
  if (out.topic || out.board) {
    set("st", q.st);
    set("page", q.page);
  }
  if (out.topic) {
    set("post", q.p);
    set("post", /^#(?:entry|comment-|post-|p)(\d+)$/.exec(hash)?.[1]);
    delete out.board;
  }
  return out;
}

function parts(href, base) {
  let url;
  try { url = new URL(href, base || "http://unknown.invalid/"); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const q = Object.create(null);
  let { pathname } = url;
  for (const pair of url.search.slice(1).split(/[&;?]/)) {
    const eq = pair.indexOf("=");
    if (eq > 0) q[pair.slice(0, eq).toLowerCase()] ??= pair.slice(eq + 1);
    else if (pair.startsWith("/") || pair.endsWith(".html")) pathname += `/${pair}`; // index.php?/topic/12-name/
  }
  return { q, path: pathname.split("/").filter(Boolean), hash: url.hash };
}

/** A page of the forum that is no board and no topic: messages, search, profiles. */
function elsewhere(url) {
  const at = url && parts(url, "");
  if (!at) return false;
  const act = (at.q.act ?? "").toLowerCase();
  if (act && !["st", "sf", "idx", "findpost"].includes(act)) return true;
  if ((at.q.app && at.q.app !== "forums") || at.q.showuser) return true;
  return at.path.some((name) => ELSEWHERE.has(name.toLowerCase()));
}

// ---- dates and numbers ----

const TIME = "\\d{1,2}[:.]\\d{2}(?::\\d{2})?(?![.\\d]*\\d)(?:\\s?(?:[ap]m\\b|[ap]\\.m\\.))?";
const DAYS = [
  "\\d{1,4}[./-]\\d{1,2}[./-]\\d{1,4}",
  "\\d{4}年\\d{1,2}月\\d{1,2}日",
  "\\p{L}{3,12}\\.?\\s\\d{1,2}(?:st|nd|rd|th)?,?\\s\\d{2,4}",
  "\\d{1,2}(?:st|nd|rd|th|\\.|º)?[\\s-](?:de\\s)?\\p{L}{3,12}\\.?[\\s-](?:de\\s)?\\d{2,4}",
];
const DATE_TIME = new RegExp(`(?<![\\p{L}\\d])(?:${DAYS.join("|")}|[\\p{L}'’]{3,16})[\\s,|@–-]{1,4}(?:\\p{L}{1,3}\\s)?${TIME}`, "iu");
const ONLY_DAY = new RegExp(`^(?:[^:]{2,40}:)?\\s*(${DAYS.join("|")})$`, "iu");
const HAS_TIME = new RegExp(`(?<![\\d.:])${TIME}`, "iu");
const flat = (s) => s.replace(/\s+/g, " ").trim();
const dateIn = (s) => (s.length < 400 ? DATE_TIME.exec(flat(s))?.[0] : undefined);
const count = (s) => (/^\d[\d.,\s'’]*$/.test(s) ? Number(s.replace(/\D/g, "")) : null);

// ---- the page as a list ----

/** The page's elements in order, each with where it starts and ends. */
class Sheet {
  constructor(page) {
    this.url = page.url ?? "";
    this.root = page.tree;
    this.els = [...this.root.walk()];
    this.from = new Map(this.els.map((el, i) => [el, i]));
    this.from.set(this.root, -1);
    this.to = new Map();
    for (let i = this.els.length - 1; i >= 0; i -= 1) {
      const kids = this.els[i].elements;
      this.to.set(this.els[i], kids.length > 0 ? this.to.get(kids[kids.length - 1]) : i + 1);
    }
    this.to.set(this.root, this.els.length);
    this.here = address(this.url);
    this.links = this.els.filter((el) => el.name === "a" && el.attrs.href !== undefined).map((el) => ({ el, at: this.from.get(el), ...address(el.attr("href"), this.url) }));
    this.linkOf = new Map(this.links.map((link) => [link.el, link]));
    this.scripts = this.root.all("script").map((el) => String(el.kids[0] ?? ""));
    this.title = flat(this.root.first("title")?.kids.join("") ?? "");
  }

  span(el) { return [this.from.get(el), this.to.get(el)]; }

  /** Every element in one that fits the selector, itself included. Kept, since each post asks again. */
  within(selector) {
    this.regions ??= new Map();
    if (!this.regions.has(selector)) this.regions.set(selector, new Set(this.root.all(selector).flatMap((el) => this.slice(this.span(el)))));
    return this.regions.get(selector);
  }

  /** The elements that carry a post's id, in page order. */
  get marks() {
    this.marked ??= this.els.flatMap((el, at) => {
      const post = (MARK.exec(el.id) ?? MARK.exec(el.name === "a" ? el.attr("name") : ""))?.[1];
      return post ? [{ at, id: post }] : [];
    });
    return this.marked;
  }

  /** The places made for names, best kind first. */
  get names() {
    this.named ??= AUTHOR.flatMap((selector) => this.root.all(selector).map((el) => ({ el, at: this.from.get(el) })));
    return this.named;
  }

  /** Everything inside a link to a member. A name can look like a day. */
  get people() {
    this.member ??= new Set(this.links.filter((a) => a.user).flatMap((a) => this.slice(this.span(a.el))));
    return this.member;
  }

  slice([from, to]) { return this.els.slice(Math.max(from, 0), to); }

  /** The first thing a script says about itself: /name = "(.*)"/. */
  said(pattern) {
    for (const script of this.scripts) {
      const m = pattern.exec(script);
      if (m) return m[1];
    }
    return undefined;
  }
}

const inside = (at, [from, to]) => at >= from && at < to;

/** The page's JSON-LD, 4.x and later: the topic, its trail and the site. */
function readLd(sheet) {
  const all = [];
  const add = (thing, deep) => {
    if (Array.isArray(thing)) for (const one of thing) add(one, deep);
    else if (thing && typeof thing === "object" && deep < 4) {
      all.push(thing);
      add(thing["@graph"], deep + 1);
      add(thing.mainEntity, deep + 1);
    }
  };
  sheet.root.all('script[type="application/ld+json"]').forEach((el) => {
    try { add(JSON.parse(String(el.kids[0] ?? "")), 0); } catch { /* cut off or broken: the page itself still tells */ }
  });
  const topic = all.find((o) => o["@type"] === "DiscussionForumPosting" || o["@type"] === "Question");
  const replies = [topic?.comment, topic?.acceptedAnswer, topic?.suggestedAnswer].flat().filter((o) => o && typeof o === "object");
  return {
    topic,
    trail: all.find((o) => o["@type"] === "BreadcrumbList")?.itemListElement ?? [],
    site: all.find((o) => o["@type"] === "WebSite")?.name,
    posts: new Map(replies.map((o) => [address(String(o["@id"] ?? o.url ?? ""), sheet.url).post, o])),
  };
}

// ---- posts ----

/** The messages of a page: `[{ id, el, span }]` in page order. */
function findBodies(sheet) {
  const { root } = sheet;
  const near = (el) => {
    for (let at = el; at; at = at.up) {
      const m = MARK.exec(at.id) ?? /^(\d+)$/.exec(at.attr("data-commentid"));
      if (m) return m[1];
    }
    return undefined;
  };
  const whole = (els) => els.map((el) => ({ id: near(el), el, span: sheet.span(el) }));
  const four = root.all('[data-role="commentContent"]').filter((el) => !el.closest('[data-role="recommendedComments"]') && ["", "forums"].includes(el.closest("[data-commentapp]")?.attr("data-commentapp") ?? ""));
  if (four.length > 0) return whole(four);
  const three = root.all('[itemprop="commentText"], .entry-content').filter((el) => el.closest('[id^="post_id_"]'));
  if (three.length > 0) return whole(three);
  const lofi = sheet.here.lofi || sheet.links.some((a) => a.lofi) ? root.all(".postcontent") : [];
  if (lofi.length > 0) return lofi.map((el) => ({ el, span: sheet.span(el) }));

  const before = (at) => sheet.marks.findLast((mark) => mark.at <= at)?.id;
  const zeta = root.all("td.c_post");
  if (zeta.length > 0) return zeta.map((el) => ({ id: before(sheet.from.get(el)), el, span: sheet.span(el) }));

  // 1.x and 2.x. In 1.3 every quote and code box ends the message's <div> and
  // starts a new one, so one message can be many pieces.
  const pieces = root.all(".postcolor").filter((el) => !el.up.closest('.postcolor, [id="QUOTE"], [id="CODE"]'));
  const groups = [];
  for (const el of pieces) {
    const own = MARK.exec(el.id)?.[1] ?? before(sheet.from.get(el));
    const last = groups[groups.length - 1];
    if (last && (own ? last.id === own : last.els[0].up === el.up)) last.els.push(el);
    else groups.push({ id: own, els: [el] });
  }
  if (groups.some((group) => !group.id)) {
    const told = root.comments.map((s) => /^\s*Begin Msg Number (\d+)/.exec(s)?.[1]).filter(Boolean);
    groups.forEach((group, i) => { group.id ??= told.length === groups.length ? told[i] : undefined; });
  }
  return groups.map(({ id: post, els }) => ({ id: post, ...join(sheet, els) }));
}

/** The pieces of one message, and all between them, as one element. */
function join(sheet, els) {
  if (els.length === 1) return { el: els[0], span: sheet.span(els[0]) };
  let up = els[0].up;
  while (!up.contains(els[els.length - 1])) up = up.up;
  const holds = (kid, el) => typeof kid !== "string" && kid.contains(el);
  const first = up.kids.findIndex((kid) => holds(kid, els[0]));
  const last = up.kids.findIndex((kid) => holds(kid, els[els.length - 1]));
  const el = new El("div", Object.create(null), up);
  el.kids = up.kids.slice(first, last + 1);
  return { el, span: [sheet.from.get(els[0]), sheet.to.get(els[els.length - 1])] };
}

/** The user link or bare name in `el`. */
function person(sheet, el) {
  const own = (el.name === "a" ? [el] : []).concat(el.all("a"));
  for (const a of own) {
    const user = sheet.linkOf.get(a)?.user;
    if (user && a.text) return user === "0" ? { name: a.text, guest: true } : { id: user, name: a.text };
  }
  const name = el.text;
  return name && name.length < 100 ? { name, guest: true } : null;
}

/** A name in a place made for names, outside the message. */
function namedIn(sheet, span, body) {
  for (const { el, at } of sheet.names) {
    const who = inside(at, span) && !inside(at, body) ? person(sheet, el) : null;
    if (who) return who;
  }
  return null;
}

/** The first user link between the post's start and its message. After the
 *  message come likers and editors, so nothing there counts. */
function linkedIn(sheet, [from], body) {
  const a = sheet.links.find((link) => link.user && link.at >= from && link.at < body[0] && link.el.text);
  return a ? person(sheet, a.el) : null;
}

/** Where each post starts and ends, its message included. */
function findSpans(sheet, bodies) {
  const starts = new Map();
  for (const mark of sheet.marks) if (!starts.has(mark.id)) starts.set(mark.id, mark.at);
  const boxes = bodies.map((body) => {
    let widest = null;
    for (let up = body.el.up; up; up = up.up) {
      const span = sheet.span(up);
      if (bodies.some((other) => other !== body && inside(other.span[0], span))) break;
      if (namedIn(sheet, span, body.span)) return span;
      widest = span;
    }
    // Alone on its page: the widest box is the page, so start at the post's own mark.
    if (widest && bodies.length === 1) return starts.has(body.id) ? [Math.min(starts.get(body.id), body.span[0]), widest[1]] : null;
    return widest && linkedIn(sheet, widest, body.span) ? widest : null;
  });
  if (boxes.every(Boolean)) return boxes;

  // No box around each post: rows of one table. A post runs from its mark to
  // the next one, or, where the name stands before the mark, from message to message.
  let table = bodies[0].el.up;
  while (table.up && !bodies.every((body) => inside(body.span[0], sheet.span(table)))) table = table.up;
  const [first, end] = sheet.span(table);
  const byMark = bodies.map((body, i) => [starts.get(body.id) ?? body.span[0], starts.get(bodies[i + 1]?.id) ?? end]);
  const byBody = bodies.map((body, i) => [i > 0 ? bodies[i - 1].span[1] : first, body.span[1]]);
  const all = (spans) => spans.every((span, i) => namedIn(sheet, span, bodies[i].span) ?? linkedIn(sheet, span, bodies[i].span));
  const rows = !all(byMark) && all(byBody) ? byBody : byMark;
  return boxes.map((box, i) => box ?? rows[i]);
}

function quoteData(el) {
  const holder = el.closest("[data-quotedata]");
  try { return JSON.parse(holder?.attr("data-quotedata") || "null") ?? {}; } catch { return {}; }
}

/** When a post was written, as good as the page says it. */
function writtenAt(sheet, span, body, post) {
  const other = sheet.within(`${SIGNATURE}, ${EDITED}, [data-role="joined"], .cAuthorPane_info`);
  const mine = sheet.slice(span).filter((el) => !inside(sheet.from.get(el), body) && !other.has(el));
  const link = post && mine.find((el) => el.name === "a" && (sheet.linkOf.get(el)?.post === post || el.attr("onclick").includes(`(${post})`)));
  const times = mine.filter((el) => el.name === "time" && el.attr("datetime"));
  const time = times.find((el) => link?.contains(el)) ?? times[0];
  if (time) return { iso: time.attr("datetime") };
  const abbr = mine.find((el) => el.name === "abbr" && /^\d{4}-\d\d-\d\dT/.test(el.attr("title")));
  if (abbr) return { iso: abbr.attr("title") };
  const told = mine.find((el) => el.matches(".postdate, .c_postinfo .left"))?.text;
  if (told) return { text: dateIn(told) ?? told };
  const found = [];
  for (const el of mine) {
    if (el.name === "script" || el.name === "style") continue;
    for (const kid of el.kids) {
      if (typeof kid !== "string" || !HAS_TIME.test(kid) || kid.length > 400) continue;
      const text = dateIn(kid) ?? (inside(body[0], sheet.span(el)) ? undefined : dateIn(el.text)) ?? (flat(kid).length < 60 ? flat(kid) : undefined);
      if (text) found.push({ text, at: sheet.from.get(el) });
    }
  }
  if (link) found.sort((a, b) => Math.abs(a.at - sheet.from.get(link)) - Math.abs(b.at - sheet.from.get(link)));
  const best = found.find((one) => one.at < body[0]) ?? found[0];
  return best && { text: best.text };
}

/** The day the author joined, when the author's box shows exactly one day. */
function joinedAt(sheet, span, body, name) {
  const other = sheet.within(SIGNATURE);
  const mine = sheet.slice(span).filter((el) => !inside(sheet.from.get(el), body) && !other.has(el));
  const time = mine.find((el) => el.name === "time" && el.closest('[data-role="joined"]'));
  if (time) return { iso: time.attr("datetime") };
  const days = mine.filter((el) => el.name !== "time" && !sheet.people.has(el)).flatMap((el) => el.kids).filter((kid) => typeof kid === "string" && kid.length < 100 && flat(kid) !== name).map((s) => ONLY_DAY.exec(flat(s))?.[1]).filter(Boolean);
  return days.length === 1 ? { text: days[0] } : undefined;
}

function numberOf(sheet, span, post) {
  for (const a of sheet.links) {
    if (!inside(a.at, span) || (a.post !== post && !a.el.attr("onclick").includes(`(${post})`))) continue;
    const m = /^(?:\D{0,30}#\s*)?(\d{1,7})$/.exec(a.el.text);
    if (m && m[1] !== post) return Number(m[1]);
  }
  return undefined;
}

const IMAGE = /\.(?:jpe?g|png|gif|webp|bmp)(?:$|[?#.])/i;

/** Files hung on a post. Many links and pictures can be one file. */
function findFiles(sheet, span) {
  const files = new Map();
  for (const el of sheet.slice(span)) {
    const at = el.name === "a" ? parts(el.attr("href"), sheet.url) : null;
    const thumb = el.name === "a" ? el.first("img") : null;
    const own = /^\d+$/.exec(el.attr("data-fileid"))?.[0] ?? (at && ((at.q.act?.toLowerCase() === "attach" && at.q.id) || at.q.attach_id || (at.path[at.path.length - 1] === "attachment.php" && at.q.id))) ?? undefined;
    const stored = el.name === "img" && /\/uploads\/(?:monthly_|post-)/.test(el.attr("src"));
    if (!own && !stored) continue;
    if (el.name === "img" && el.closest("a") && !own) continue; // its link says more
    let url;
    try { url = new URL(el.attr(el.name === "a" ? "href" : "src"), sheet.url || undefined).href; } catch { url = el.attr(el.name === "a" ? "href" : "src"); }
    if (!url) continue;
    const alt = (thumb ?? (el.name === "img" ? el : null))?.attr("alt") ?? "";
    const pictured = /\/uploads\//.test(thumb?.attr("src") ?? "") || el.name === "img" || IMAGE.test(url);
    const name = el.text || (IMAGE.test(alt) ? alt.slice(alt.lastIndexOf(":") + 1).trim() : "") || (pictured ? decodeLast(url) : "");
    const known = files.get(own ?? url);
    if (known) {
      known.name ||= name;
      known.image ||= pictured;
    } else files.set(own ?? url, { ...(own && { id: own }), name, url, image: pictured || IMAGE.test(name) });
  }
  return [...files.values()].map((file) => ({ ...file, image: file.image || IMAGE.test(file.name) }));
}

function decodeLast(url) {
  const last = url.split(/[?#]/)[0].split("/").pop();
  try { return decodeURIComponent(last); } catch { return last; }
}

function quotesIn(sheet, body) {
  const ids = [];
  for (const el of body.walk()) {
    const cited = el.attr("data-ipsquote-contentcommentid") || el.attr("data-cid");
    const back = el.name === "a" && (/[?&;](?:act|section)=findpost\b/i.test(el.attr("href")) || el.hasClass("snapback")) ? sheet.linkOf.get(el)?.post : "";
    for (const post of [cited, back]) if (/^\d+$/.test(post ?? "") && post !== "0" && !ids.includes(post)) ids.push(post);
  }
  return ids;
}

function readPosts(sheet, bodies, ld, page) {
  if (bodies.length === 0) return [];
  const spans = findSpans(sheet, bodies);
  return bodies.map((body, i) => {
    const span = spans[i];
    const said = quoteData(body.el);
    const told = ld.posts.get(body.id) ?? (i === 0 && page === 1 && !ld.posts.has(body.id) ? ld.topic : undefined);
    const toldBy = told?.author?.name && { id: address(String(told.author.url ?? ""), sheet.url).user, name: String(told.author.name) };
    const author = (said.username ? { ...(Number(said.userid) > 0 ? { id: String(said.userid) } : { guest: true }), name: String(said.username) } : null)
      ?? namedIn(sheet, span, body.span)
      ?? (toldBy ? { ...(toldBy.id ? { id: toldBy.id } : { guest: true }), name: toldBy.name } : null)
      ?? linkedIn(sheet, span, body.span);
    const joined = author && joinedAt(sheet, span, body.span, author.name);
    const at = writtenAt(sheet, span, body.span, body.id) ?? (Number(said.timestamp) > 0 ? { unix: Number(said.timestamp) } : undefined) ?? (told?.dateCreated && { iso: String(told.dateCreated) });
    const drop = body.el.all(`${SIGNATURE}, ${EDITED}, [id^="attach_wrap"], .attachwrap, .ipsAd`);
    const edit = drop.find((el) => el.matches(EDITED)) ?? sheet.slice(span).find((el) => el.matches(EDITED));
    const time = edit?.first("time")?.attr("datetime");
    const when = edit && !time ? dateIn(edit.text) : undefined;
    const files = findFiles(sheet, span);
    const quotes = quotesIn(sheet, body.el);
    // A post waiting for, or taken away by, a moderator: only staff saw it.
    const staff = body.el.closest('.ipsModerated, .moderated, .post1shaded, .post2shaded');
    const secret = staff ? [body.el] : body.el.all((el) => el.classes.some((name) => /^(?:hide|hidden)[-_]?(?:content|text|main|bbcode)$/i.test(name)));
    const number = body.id && numberOf(sheet, span, body.id);
    return {
      ...(body.id && { id: body.id }),
      ...(number && { number }),
      ...(author && { author: joined ? { ...author, joined } : author }),
      ...(at && { at }),
      ...((time || when) && { edited: time ? { iso: time } : { text: when } }),
      body: body.el,
      ...(drop.length > 0 && { drop }),
      ...(files.length > 0 && { attachments: files }),
      ...(quotes.length > 0 && { quotes }),
      ...(secret.length > 0 && { memberOnly: secret }),
    };
  });
}

/** Posts the page only leaves a stub of, put back where they stood. */
function withStubs(sheet, posts, bodies) {
  const seen = new Set(posts.map((post) => post.id));
  const all = posts.map((post, i) => ({ post, at: bodies[i].span[0] }));
  for (const el of sheet.els) {
    const m = /^(?:post_id_|elIgnoreComment_|elComment_)(\d+)$/.exec(el.id);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    const ignored = el.id.startsWith("elIgnore") || el.hasClass("post_ignore") || el.first('[id^="unhide_post_"]') !== null;
    const who = sheet.links.find((link) => link.user && el.contains(link.el) && link.el.text);
    all.push({ at: sheet.from.get(el), post: { id: m[1], ...(who && { author: person(sheet, who.el) }), ...(ignored ? { ignored: true } : { deleted: true }) } });
  }
  return all.sort((a, b) => a.at - b.at).map(({ post }) => post);
}

// ---- around the posts ----

/** The boards above this page, top first, and the site's name. */
function findTrail(sheet, ld, before) {
  const read = (el) => {
    const trail = { boards: [] };
    const span = sheet.span(el);
    for (const a of sheet.links) {
      if (!inside(a.at, span) || !a.el.text) continue;
      if (!a.board) trail.site ??= a.topic || a.user ? undefined : a.el.text;
      else if (!trail.boards.some((board) => board.id === a.board)) trail.boards.push({ id: a.board, name: a.el.text });
    }
    return trail;
  };
  let best = { boards: [] };
  for (const el of sheet.root.all(CRUMBS)) {
    const trail = read(el);
    if (trail.boards.length > best.boards.length || (best.site === undefined && best.boards.length === 0)) best = { ...trail, el };
  }
  if (best.boards.length > 0) return best;
  const told = ld.trail.map((one) => ({ id: address(String(one?.item?.["@id"] ?? one?.item ?? ""), sheet.url).board, name: String(one?.item?.name ?? one?.name ?? "") })).filter((one) => one.id && one.name);
  if (told.length > 0) return { ...best, boards: told };
  // A theme with a trail of its own: few links, first the forum, then boards.
  for (const [nth, a] of sheet.links.entries()) {
    if (a.at >= before) break;
    if (!a.board || a.el.closest(WIDGET)) continue;
    for (let up = a.el.up, i = 0; up && i < 4; up = up.up, i += 1) {
      const span = sheet.span(up);
      // Nine links around this one are enough to know: a page can hold thousands.
      const links = sheet.links.slice(Math.max(0, nth - 9), nth + 10).filter((link) => inside(link.at, span));
      if (links.length > 8) break;
      if (links.length > 1 && !/^(?:#|javascript:)/i.test(links[0].el.attr("href")) && !links[0].board && !links[0].topic && links[0].el.text) return { ...read(up), el: up };
    }
  }
  return best;
}

function findPages(sheet, own, bodies, ld) {
  const mine = sheet.links.filter((a) => (own.topic ? a.topic === own.topic : a.board === own.board) && !a.post && !bodies.some((body) => inside(a.at, body.span)) && !/[?&;_]view(?:=|__)/.test(a.el.attr("href")));
  const numbered = mine.map((a) => ({ ...a, n: Number(/^\[?(\d{1,6})\]?$/.exec(a.el.text)?.[1]), first: a.st || a.page > 1 ? a.st : 0 })).filter((a) => a.n > 0);
  const step = numbered.find((a) => a.n > 1 && a.st > 0);
  const size = step ? step.st / (step.n - 1) : 0;
  const active = sheet.els.find((el) => el.is("li", "span", "b", "a", "strong") && (el.matches(".pagecurrent, .ipsPagination_active, li.active") || (el.name === "b" && /^\[\d+\]$/.test(el.text)) || (el.name === "span" && el.closest(".cat-pages") && !el.closest("a"))) && /^\[?\d{1,6}\]?$/.test(el.text) && !bodies.some((body) => inside(sheet.from.get(el), body.span)));
  const current = active && Number(active.text.replace(/\D/g, ""));
  const { st, page } = sheet.here.lofi || own.topic === sheet.here.topic ? sheet.here : {};
  const fromSt = () => {
    if (size >= 1) return Math.floor(st / size) + 1;
    return Math.max(0, ...numbered.filter((a) => a.st === undefined || a.st < st).map((a) => a.n)) + 1;
  };
  const at = page ?? current ?? (st > 0 ? fromSt() : 1);
  const ends = mine.map((a) => a.page ?? (a.st > 0 && size >= 1 ? Math.floor(a.st / size) + 1 : 1));
  const box = Number(sheet.root.first(".ipsPagination[data-pages]")?.attr("data-pages") ?? /^\d+/.exec(sheet.root.first("#page-jump")?.text ?? "")?.[0]) || 0;
  return { page: at, pages: Math.max(at, box, Number(ld.topic?.pageEnd) || 0, ...ends, ...numbered.map((a) => a.n)) };
}

/** The topic's title: a place made for it when the page's own <title> agrees,
 *  else the longest line above the posts that the <title> starts or ends with. */
function findTitle(sheet, ld, before, not) {
  if (ld.topic?.headline) return flat(String(ld.topic.headline));
  const agrees = (text) => text !== "" && sheet.title.includes(text);
  // A topic can be called what its board is called: only a link to a board, or the site's name, is surely no title.
  const taken = (text, el) => not.includes(text) && (text === not[0] || sheet.links.some((a) => a.board && (el.contains(a.el) || a.el.contains(el))));
  const spots = ['[data-ips-hook="title"]', "h1.ipsType_pageTitle .ipsContained", "h1 .ipsType_break", "h1", ".main_topic_title", ".ipsType_pagetitle", ".maintitle b", ".maintitle", "#topic_viewer thead th", "#largetext a", "#largetext"];
  const texts = [];
  for (const spot of spots) {
    for (const el of sheet.root.all(spot)) {
      if (sheet.from.get(el) >= before) break;
      const text = el.text;
      if (text === "" || text.length > 300 || taken(text, el)) continue;
      if (agrees(text)) return text;
      texts.push(text);
    }
  }
  let best = "";
  for (const el of sheet.slice([0, before])) {
    const [from, to] = sheet.span(el);
    if (to - from > 12 || el.is("title", "script", "style")) continue; // a title holds little else
    const text = el.text;
    if (text.length > best.length && text.length < 300 && text !== sheet.title && !taken(text, el) && (sheet.title.startsWith(text) || sheet.title.endsWith(text))) best = text;
  }
  return best || texts[0] || flat(sheet.root.first('meta[property="og:title"]')?.attr("content") ?? "") || undefined;
}

/** What icons in `els` say. An icon's file or class name is the software's own. */
function flags(els) {
  const names = els.flatMap((el) => (el.name === "img" ? [el.attr("src").split(/[?#]/)[0].split("/").pop()] : el.is("i", "span", "li") ? el.classes : []));
  const has = (pattern) => names.some((name) => pattern.test(name));
  return {
    ...(has(/^[a-z]*_?pinned\b|^fa-thumb-?tack$|^ipsBadge_green$|^sticky\b/) && { pinned: true }),
    ...(has(/^(?:[a-z]+_)?(?:closed|locked|lock)\b|^fa-lock$/) && { locked: true }),
    ...(has(/^(?:[a-z]+_)?moved\b/) && { moved: true }),
    ...(has(/^fa-eye-slash$/) && { hidden: true }),
  };
}

function findPoll(sheet, before) {
  const box = sheet.root.first('[data-controller="core.front.core.poll"], [id^="poll_"], form[id^="poll"], form[action*="act=Poll"], form[action*="act=poll"]');
  if (!box || sheet.from.get(box) >= before) return undefined;
  return box.first("h2, h3, h4, thead, b, strong")?.text || undefined;
}

/** true or false, or undefined when the page has no sign of either. */
function whoSaved(sheet, bodies) {
  if (sheet.root.first("body")?.attrs["data-loggedin"] !== undefined) return true;
  let guest = false;
  for (const a of sheet.links) {
    const at = parts(a.el.attr("href"), sheet.url);
    if (!at || bodies.some((body) => inside(a.at, body.span)) || a.el.closest(SIGNATURE)) continue;
    const act = at.q.act?.toLowerCase();
    const last = at.path.map((s) => s.toLowerCase());
    if ((act === "login" && at.q.code === "03") || at.q.do === "logout" || last.includes("logout")) return true;
    if ((act === "login" && ["00", undefined].includes(at.q.code)) || act === "reg" || at.q.section === "register" || at.q.controller === "register" || (at.q.section === "login" && !at.q.do) || last.includes("login") || last.includes("register")) guest = true;
  }
  const member = sheet.said(/\bmemberID\s*:\s*(\d+)/) ?? sheet.said(/vars\[['"]member_id['"]\]\s*=\s*(?:parseInt\(\s*)?['"]?(\d+)/);
  const hash = sheet.said(/(?:ipb_md5_check\s*=|vars\[['"]secure_hash['"]\]\s*=)\s*['"]([0-9a-f]{32})['"]/);
  if (Number(member) > 0 || (hash && hash !== GUEST_HASH)) return true;
  return guest || member === "0" || hash === GUEST_HASH ? false : undefined;
}

// ---- lists ----

const isRow = (el) => el.attrs["data-rowid"] !== undefined || el.attrs["data-forumid"] !== undefined || el.id.startsWith("trow_")
  || (el.attrs["data-categoryid"] === undefined && el.hasClass("ipsData__item", "ipsDataItem", "cForumRow", "cForumGrid"))
  || (el.name === "tr" && el.elements.filter((cell) => cell.is("td", "th")).length >= 3);
const cellOf = (el, row) => { let at = el; while (at.up && at.up !== row) at = at.up; return at; };

/** The numbers in the cells after `cell`, up to the first that is none. */
function numbersAfter(row, cell) {
  const cells = row.elements.slice(row.elements.indexOf(cell) + 1);
  const found = [];
  for (const one of cells) {
    const items = one.all("li");
    const own = items.length > 1 ? items.map((li) => count(li.text.replace(/^\D+|\D+$/g, ""))) : [count(one.text)];
    if (own.some((n) => n === null)) {
      if (found.length > 0) break;
    } else found.push(...own);
  }
  return found;
}

function readLists(sheet, own, trail) {
  const boards = new Map();
  const topics = new Map();
  const rows = new Map();
  let head;
  for (const a of sheet.links) {
    if (!(a.board || a.topic) || !a.el.text || trail.el?.contains(a.el) || a.el.closest(WIDGET)) continue;
    const row = a.lofi ? a.el.closest("li") : a.el.closest(isRow);
    if (row) {
      if (!rows.has(row)) rows.set(row, { head, links: [] });
      rows.get(row).links.push(a);
    } else if (a.board && a.board !== own && !a.st && !(a.page > 1) && a.el.closest(HEADING)) {
      head = a.board;
      if (!boards.has(head)) boards.set(head, { id: head, name: a.el.text });
    }
  }
  for (const [row, { head: above, links }] of rows) {
    const plain = links.filter((a) => !a.st && !(a.page > 1) && !a.post && !/[?&;_](?:view|do)(?:=|__)/.test(a.el.attr("href")));
    const main = plain.find((a) => a.el.attr("aria-hidden") !== "true") ?? plain[0];
    if (!main) continue;
    if (main.topic) {
      if (own && !topics.has(row.attr("data-rowid") || main.topic)) {
        const topic = readTopicRow(sheet, row, main, own);
        topics.set(topic.id, topic);
      }
      continue;
    }
    const outer = main.lofi ? rows.get(row.up?.closest("li"))?.links[0].board : undefined;
    const parentId = outer ?? above ?? own;
    const cells = numbersAfter(row, cellOf(main.el, row));
    if (cells.length === 0 && row.hasClass("forum") && row.beside()) cells.push(...row.beside().elements.slice(-2).map((cell) => count(/[\d.,]+$/.exec(cell.text)?.[0] ?? "")).filter((n) => n !== null));
    if (main.board !== own && !boards.has(main.board)) boards.set(main.board, { id: main.board, name: main.el.text, ...(parentId && { parentId }), ...(cells.length >= 2 && { topicCount: cells[0], postCount: cells[0] + cells[1] }) });
    if (main.lofi) continue;
    for (const a of plain.slice(1)) if (a.board && a.board !== own && !boards.has(a.board)) boards.set(a.board, { id: a.board, name: a.el.text, parentId: main.board });
  }
  return { boards: [...boards.values()], topics: [...topics.values()] };
}

function readTopicRow(sheet, row, main, own) {
  const cell = cellOf(main.el, row);
  const { moved, ...marks } = flags([...row.walk()]);
  const own4 = /^\d+$/.exec(row.attr("data-rowid"))?.[0];
  const id4 = own4 ?? main.topic;
  const asked = [...row.walk()].find((el) => /who_?posted\s*\(/i.test(`${el.attr("href")} ${el.attr("onclick")}`));
  const stat = row.first('[data-stattype="forums_comments"]');
  const shown = stat?.first(".ipsDataItem_stats_number") ?? stat?.elements[0] ?? asked ?? row.first(".c_cat-replies");
  const replies = main.lofi ? count(/\d[\d.,]*/.exec(row.text.slice(main.el.text.length))?.[0] ?? "") : shown ? count(shown.text.replace(/\s*\p{L}{3,}\s*$/u, "")) : numbersAfter(row, cell)[0];
  const starter = sheet.links.find((a) => a.user && a.at > main.at && cell.contains(a.el) && a.el.text)?.el;
  const next = row.name === "tr" && !starter ? cell.beside() : null;
  const who = starter ? person(sheet, starter) : next && next.text && count(next.text) === null && next.text.length < 60 ? person(sheet, next) : null;
  const last = sheet.links.find((a) => a.post && row.contains(a.el));
  return {
    id: id4,
    title: main.el.text,
    boardId: own,
    ...(replies >= 0 && replies !== null && { postCount: replies + 1 }),
    ...marks,
    ...((moved || (own4 && own4 !== main.topic)) && { movedTo: main.topic }),
    ...(row.hasClass("moderated", "ipsModerated") && { hidden: true }),
    ...(who && !main.lofi && { author: who }),
    ...(last && { lastPostId: last.post }),
  };
}

// ---- the page ----

/** 0 to 1: is this a page of Invision? */
export function detect(page) {
  const { tree } = page;
  const saw = (selector, worth) => (tree.first(selector) ? worth : 0);
  const script = tree.all("script").some((el) => /\bipb_(?:var|input)_\w+|\bipb\.vars\[|\bipsSettings\s*=/.test(String(el.kids[0] ?? "")));
  const score = (script ? 0.7 : 0)
    + saw('#ipbwrapper, #ipboard_body, [data-controller="core.front.core.app"]', 0.5)
    + saw('a[href*="showtopic="], a[href*="showforum="], a[href*="act=idx"]', 0.4)
    + saw("[data-commentapp], [data-pageapp]", 0.6)
    + saw('.postcolor, [id^="post_id_"], [id^="elComment_"], [id^="post-member-"]', 0.4)
    + saw('a[href*="lofiversion/index.php"]', 0.6)
    + (tree.first('#topic_viewer, a[href*=".zetaboards.com"], table.cat_head, [id="top_info"]') && tree.first("td.c_post, td.c_forum, td.c_cat-title") ? 0.8 : 0)
    + (/\/lofiversion\/|[?&;]show(?:topic|forum)=/.test(page.url ?? "") ? 0.5 : 0);
  return Math.min(1, Math.round(score * 10) / 10);
}

export function read(page) {
  if (detect(page) < 0.4) return null;
  const sheet = new Sheet(page);
  const ld = readLd(sheet);
  const away = elsewhere(sheet.url);
  const bodies = away ? [] : findBodies(sheet);
  const before = bodies[0]?.span[0] ?? sheet.els.length;
  const trail = findTrail(sheet, ld, before);
  const signedIn = whoSaved(sheet, bodies);
  const siteName = ld.site ?? (sheet.root.first('meta[property="og:site_name"]')?.attr("content") || trail.site);
  const zone = findZone(sheet, bodies);
  const facts = { engine: id, kind: "other", ...(signedIn !== undefined && { signedIn }), ...(siteName && { siteName: String(siteName) }), ...(zone && { zone }) };
  if (away) return facts;

  const own = ownIds(sheet, bodies);
  if (own.topic && (bodies.length > 0 || sheet.root.first(".post_ignore"))) return { ...facts, ...topicFacts(sheet, ld, bodies, trail, own, before) };
  if (own.topic || bodies.length > 0) return wall(sheet) ? { ...facts, ...closed(sheet, own) } : facts;

  const lists = readLists(sheet, own.board, trail);
  const empty = lists.boards.length === 0 && lists.topics.length === 0;
  if (empty && wall(sheet)) return { ...facts, ...closed(sheet, own) };
  if (!own.board) return empty ? facts : { ...facts, kind: "index", boards: lists.boards };
  const parents = trail.boards.filter((board) => board.id !== own.board);
  const name = trail.boards.find((board) => board.id === own.board)?.name ?? findTitle(sheet, {}, sheet.els.length, [siteName ?? "", ...parents.map((board) => board.name)]);
  return { ...facts, kind: "board", board: { id: own.board, ...(name && { name }) }, ...(parents.length > 0 && { parents }), ...(lists.topics.length > 0 && { topics: lists.topics }), ...(lists.boards.length > 0 && { boards: lists.boards }) };
}

function topicFacts(sheet, ld, bodies, trail, own, before) {
  const { page, pages } = findPages(sheet, own, bodies, ld);
  const boardId = trail.boards[trail.boards.length - 1]?.id ?? own.inBoard;
  const name = trail.boards.find((board) => board.id === boardId)?.name ?? sheet.links.find((a) => a.board === boardId && a.el.text)?.el.text;
  const title = findTitle(sheet, ld, before, [trail.site ?? "", ...trail.boards.map((board) => board.name)]);
  const head = sheet.slice([0, before]).filter((el) => el.is("img", "i", "span", "li") && el.closest("h1, .ipsPageHeader, .maintitle, .topic_controls, .topic_buttons, table") && !el.closest(WIDGET) && !el.closest('article, .post_block, [id^="elComment_"]'));
  const { pinned, locked, hidden } = flags(head);
  const said = (ld.topic?.interactionStatistic ? [ld.topic.interactionStatistic].flat() : []).find((one) => /(?:Comment|Reply)Action$/.test(String(one?.interactionType?.["@type"] ?? one?.interactionType ?? "")));
  const replies = Number(said?.userInteractionCount);
  const poll = findPoll(sheet, before);
  let posts = readPosts(sheet, bodies, ld, page);
  if (bodies.every((body) => !body.id)) {
    const first = sheet.here.st ?? (page === 1 ? 0 : undefined);
    if (first !== undefined) posts = posts.map((post, i) => ({ ...post, number: first + i + 1 }));
  }
  if (hidden) posts = posts.map((post) => ({ ...post, memberOnly: [post.body] }));
  const parents = trail.boards.filter((board) => board.id !== boardId);
  return {
    kind: "topic",
    ...(boardId && { board: { id: boardId, ...(name && { name }) } }),
    ...(parents.length > 0 && { parents }),
    topic: { id: own.topic, ...(title && { title }), page, pages, ...(Number.isInteger(replies) && { postCount: replies + 1 }), ...(pinned && { pinned }), ...(locked && { locked }), ...(hidden && { hidden }), ...(poll && { poll }) },
    posts: withStubs(sheet, posts, bodies),
  };
}

/** Which topic or board the page itself is. */
function ownIds(sheet, bodies) {
  const body = sheet.root.first("body");
  const pageId = body?.attr("data-pageapp") === "forums" && /^\d+$/.test(body.attr("data-pageid")) ? body.attr("data-pageid") : undefined;
  const kind = body?.attr("data-pagecontroller");
  const canonical = address(sheet.root.first('link[rel="canonical"]')?.attr("href") || "http://unknown.invalid/", sheet.url);
  const input = (name) => /^[1-9]\d*$/.exec(sheet.said(new RegExp(`\\bipb_input_${name}\\s*=\\s*["'](\\d*)["']`)) ?? "")?.[0];
  const outside = sheet.links.filter((a) => !bodies.some((one) => inside(a.at, one.span)));
  const posts = new Set(bodies.map((one) => one.id).filter(Boolean));
  const linked = outside.find((a) => a.topic && a.post && posts.has(a.post))?.topic ?? (bodies.length > 0 ? sheet.root.all('input[name="t"]').map((el) => el.attr("value")).find((v) => /^[1-9]\d*$/.test(v)) ?? pagedTopic(sheet, bodies) : undefined);
  const lofi = sheet.root.first("#largetext a") ? address(sheet.root.first("#largetext a").attr("href"), sheet.url) : {};
  // The buttons to answer, to quote and to start a topic name both ids.
  const buttons = outside.map((a) => parts(a.el.attr("href"), sheet.url)?.q ?? {}).filter((q) => q.act?.toLowerCase() === "post" || q.section === "post");
  const real = (value) => /^[1-9]\d*$/.test(value ?? "");
  const button = bodies.length > 0 ? buttons.find((q) => real(q.t) && (q.p ? posts.has(q.p) : true)) : buttons.find((q) => real(q.f) && !q.t);
  const said = bodies.length > 0 ? String(quoteData(bodies[0].el).contentid ?? "") : "";
  const { here } = sheet;
  const topic = here.topic ?? (kind === "topic" ? pageId : undefined) ?? canonical.topic ?? (/^[1-9]\d*$/.test(said) ? said : undefined) ?? (here.board ? undefined : input("t") ?? lofi.topic ?? button?.t ?? linked);
  const board = topic ? undefined : here.board ?? (kind === "forums" ? pageId : undefined) ?? canonical.board ?? input("f") ?? lofi.board ?? button?.f;
  const reply = buttons.find((q) => q.t === topic && real(q.f));
  return { topic, board, inBoard: topic && (input("f") ?? reply?.f) };
}

/** The topic that the links to other pages of it name (1.3, no address). */
function pagedTopic(sheet, bodies) {
  return sheet.links.find((a) => a.topic && !a.post && a.at < bodies[0].span[0] && /^\[?\d+\]?$/.test(a.el.text))?.topic;
}

/** A page that shows an error or a sign-in form in place of what was asked. */
function wall(sheet) {
  if (sheet.root.first('select[name="sort_key"], select[name="sort_by"], select[name="prune_day"]')) return false;
  return sheet.root.first('#elError, .errorwrap, .message.error, input[name="f_password"], input[type="password"]') !== null
    || (sheet.root.first('input[name="CODE"][value="01"]') !== null && sheet.root.first('input[name="act"][value="Login"]') !== null);
}

function closed(sheet, own) {
  const what = own.topic ? { what: "topic", id: own.topic } : own.board ? { what: "board", id: own.board } : sheet.url && isIndex(sheet.url) ? { what: "site" } : undefined;
  return { kind: "closed", ...(what && { closed: what }) };
}

function isIndex(url) {
  const at = parts(url, "");
  return at !== null && Object.keys(at.q).every((name) => name === "s" || name === "act") && !at.path.some((name) => /\d/.test(name) && !name.startsWith("~") && at.path.indexOf(name) === at.path.length - 1);
}

function findZone(sheet, bodies) {
  for (const el of sheet.els) {
    for (const kid of el.kids) {
      if (typeof kid !== "string" || !/\b(?:GMT|UTC)\b/.test(kid) || el.is("script", "style", "option") || bodies.some((body) => inside(sheet.from.get(el), body.span))) continue;
      const text = el.text;
      if (text.length < 120) return text;
      if (flat(kid).length < 120) return flat(kid);
    }
  }
  return undefined;
}
