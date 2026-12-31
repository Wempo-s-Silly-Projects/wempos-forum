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

// Reads saved MyBB pages, 1.2 to 1.8, in any theme. A theme can change nearly
// everything, so this leans on what the software needs to work: the ids its own
// scripts look for (pid_12, post_12, tid_3, cat_1_e) and the addresses links
// go to. Words on the page are never needed; themes and languages change them.
import { El } from "../html-tree.js";

export const id = "mybb";

const clean = (s) => s.replace(/\s+/g, " ").trim();
const isEl = (node) => typeof node !== "string";
const digits = (s) => (/^\d{1,10}$/.test(s ?? "") ? s.replace(/^0+(?=\d)/, "") : undefined);
const toNumber = (s) => { const m = /\d[\d.,\u00a0' ]*/.exec(s); return m ? Number(m[0].replace(/\D/g, "")) : undefined; };
/** Leaves out what isn't known. */
const known = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const unique = (list) => [...new Set(list)];

// ---- addresses ----

const VIEWS = { "showthread.php": "topic", "forumdisplay.php": "board", "printthread.php": "print" };
/** thread-9.html, thread-9-page-2.html, thread-9-post-12.html, thread-9-lastpost.html; the archive's thread-9-2.html. */
const PRETTY = /^(thread|forum|user|post)-(\d{1,10})(?:-(page|post)-(\d{1,10})|-(\d{1,10})|-([a-z]+))?\.html$/i;
/** What address plugins make of them: Thread-Some-title, Forum-Name, User-Name. */
const NAMED = /^(thread|forum|user)-./i;
const TO = { thread: "topic", forum: "board", user: "user", post: "topic" };

/** Where a link goes: { to, tid, fid, pid, uid, aid, page, action, at, name }. `at` is
 *  the post in its #pid12, `name` whom it would add to a list of friends. */
export function readLink(href) {
  const [address, hash = ""] = href.replace(/%3F/i, "?").split("#", 2);
  const mark = address.indexOf("?");
  const path = mark < 0 ? address : address.slice(0, mark);
  const query = mark < 0 ? "" : address.slice(mark + 1);
  const lite = /(^|\/)archive\/index\.php(\/|$)/.test(path);
  const get = new URLSearchParams(query);
  const file = lite && /^[a-z]+-\d/.test(query) ? query.split("&")[0] : path.slice(path.lastIndexOf("/") + 1);
  const link = {
    file, lite, action: get.get("action") ?? undefined, mode: get.get("mode") ?? undefined, at: digits(/^pid(\d+)$/.exec(hash)?.[1]),
    tid: digits(get.get("tid")), fid: digits(get.get("fid")), pid: digits(get.get("pid")), uid: digits(get.get("uid")),
    aid: digits(get.get("aid") ?? get.get("thumbnail")), page: digits(get.get("page")), name: get.get("add_username") ?? undefined, sorted: get.has("sortby") || get.has("datecut"),
  };
  const pretty = PRETTY.exec(file);
  if (pretty) {
    const [, what, number, part, n, litePage, action] = pretty;
    link.to = TO[what.toLowerCase()];
    link[{ thread: "tid", forum: "fid", user: "uid", post: "pid" }[what.toLowerCase()]] = digits(number);
    if (part === "post") link.pid = digits(n);
    if (part === "page" || litePage) link.page = digits(n ?? litePage);
    link.action ??= action;
  } else if (VIEWS[file]) link.to = VIEWS[file];
  else if (file === "member.php") link.to = link.action === "profile" ? "user" : undefined;
  else if ((file === "index.php" || file === "") && query === "" && /[/.]/.test(path) && !/:\/\/$/.test(path)) link.to = "index";
  else if (NAMED.test(file)) link.to = TO[NAMED.exec(file)[1].toLowerCase()];
  return link;
}

// ---- dates ----

const TIME = /(?:^|\D)(?:[01]?\d|2[0-4])[:.h][0-5]\d(?!\d)/;
const DATE = /\d{1,4}\s?[-./]\s?\d{1,2}\s?[-./]\s?\d{2,4}|(?:19|20)\d\d/;

/** MyBB puts the full date in the title of "Yesterday" and "3 hours ago". */
const spoken = (el) => el.name === "span" && /\d/.test(el.attr("title")) && el.elements.length === 0;
const ownText = (el) => clean(el.kids.map((kid) => (typeof kid === "string" ? kid : spoken(kid) ? kid.attr("title") : " ")).join(""));
const datedText = (el) => el.kids.map((kid) => (typeof kid === "string" ? kid : spoken(kid) ? kid.attr("title") : datedText(kid))).join("");

/** How much a text looks like the date of a post: 0 to 3. */
function dateScore(s) {
  if (s.length < 4 || s.length > 60) return 0;
  if (TIME.test(s)) return DATE.test(s) ? 3 : 2;
  return DATE.test(s) && /\d.*\d.*\d/.test(s) && s.length < 25 ? 1 : 0;
}
const trimDate = (s) => s.replace(/^[^\d\p{L}]+/u, "").replace(/^[^\d:]{1,30}:\s+/, "");

/** The date in "last changed: 04-24-2015 01:04 PM by Ida.", in the shape the post's own date has. */
function dateIn(text, like) {
  const s = clean(text).slice(0, 400);
  const shape = (like.match(/\d+|\p{L}+|\s+|./gsu) ?? []).map((bit) => (/^\d/.test(bit) ? "\\d{1,4}" : /^\p{L}/u.test(bit) ? "\\p{L}+" : /^\s/.test(bit) ? "\\s+" : bit === "," ? ",?" : bit.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"))).join("");
  const found = (DATE.test(like) && new RegExp(shape, "u").exec(s))
    || /\d{1,4}[-./]\d{1,2}[-./]\d{2,4},?\s+\d{1,2}[:.]\d\d(?:\s?[ap]\.?m\b\.?)?/i.exec(s)
    || /[\p{L}\d.]+,?\s+\d{1,2}[:.]\d\d(?:\s?[ap]\.?m\b\.?)?/iu.exec(s);
  return found ? { text: found[0] } : undefined;
}

// ---- which part of the page belongs to what ----

/** Every marked element is one thing's (a post's, a row's). `climb` gives the
 *  largest element around it that holds nothing of another thing. */
class Territory {
  constructor() { this.owner = new Map(); }

  mark(el, key) {
    for (let at = el; at; at = at.up) {
      const now = this.owner.get(at);
      if (now === key || now === null) return;
      this.owner.set(at, now === undefined ? key : null); // null: shared
    }
  }

  climb(el) {
    const key = this.owner.get(el);
    let at = el;
    while (at.up && this.owner.get(at.up) === key && key) at = at.up;
    return at;
  }
}

/** Elements in page order without the ones in `skip` and what is in them. */
function* outside(roots, skip) {
  for (const root of roots) {
    const stack = [root];
    while (stack.length > 0) {
      const el = stack.pop();
      if (skip.has(el)) continue;
      yield el;
      for (let i = el.kids.length - 1; i >= 0; i -= 1) if (isEl(el.kids[i])) stack.push(el.kids[i]);
    }
  }
}

/** The names and classes from an element up to its post: the same place in every post. */
function spot(el, roots) {
  const steps = [];
  for (let at = el; at && steps.length < 6; at = at.up) {
    steps.push([at.name, ...at.classes.filter((c) => !/\d/.test(c))].join("."));
    if (roots.includes(at)) break;
  }
  return steps.join("<");
}
function commonest(list) {
  const counts = new Map();
  for (const x of list) if (x !== undefined) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// ---- the page ----

const CRUMBS = '.navigation, [class*="breadcrumb"], [class*="crumb"], [id*="breadcrumb"], [class*="navigat"]';
const HIDDEN_POST = ["unapproved_post", "trow_shaded", "deleted_post", "deleted_post_hidden", "trow_deleted"];
const MARKER = /^(post_|pid_?)([1-9]\d{0,9})$/;

class Page {
  constructor(page) {
    this.tree = page.tree;
    this.base = page.url;
    this.address = readLink(page.url);
    this.bodies = new Set(this.tree.all((el) => /^pid_\d+$/.test(el.id)));
    this.links = this.tree.all("a").filter((a) => a.attrs.href !== undefined).map((el) => ({ el, inPost: this.inPost(el), ...readLink(el.attr("href")) }));
    this.linkOf = new Map(this.links.map((link) => [link.el, link]));
    this.outer = this.links.filter((link) => !link.inPost);
  }

  /** Written by a member, so no proof of anything. */
  inPost(el) { return el.closest((up) => this.bodies.has(up) || up.hasClass("signature")) !== null; }

  absolute(href) { return URL.canParse(href, this.base || undefined) ? new URL(href, this.base || undefined).href : href; }

  /** A page with no sign of either counts as signed in: private when unsure. */
  get signedIn() {
    if (this.outer.some((l) => l.file === "member.php" && l.action === "logout")) return true;
    return !this.outer.some((l) => l.file === "member.php" && (l.action === "login" || l.action === "register"))
      && !this.tree.all('input[value="do_login"]').some((el) => !this.inPost(el));
  }

  /** The way here: { site, boards, active, el }. */
  get crumbs() {
    if (this.way) return this.way;
    const holds = (el, to) => this.outer.some((l) => l.to === to && el.contains(l.el));
    const named = this.tree.all(CRUMBS).filter((el) => !this.inPost(el) && !/popup/.test(el.id));
    const first = this.outer.find((l) => l.to === "board" && l.el.text && !l.sorted);
    let around = first?.el.up ?? null;
    for (let i = 0; i < 4 && around && !holds(around, "index"); i += 1) around = around.up;
    const el = named.findLast((nav) => holds(nav, "board") && holds(nav, "index")) ?? named.find((nav) => holds(nav, "board"))
      ?? named.find((nav) => holds(nav, "index")) ?? (named.length === 0 && around && holds(around, "index") && around.name !== "body" ? around : null) ?? named[0];
    if (!el) return (this.way = { boards: [] });
    const popup = (at) => at.closest((up) => up === el || /pagination/.test(up.attr("class")) || /popup/.test(up.id)) !== el;
    const steps = this.outer.filter((l) => el.contains(l.el) && l.el.text && !popup(l.el));
    const boards = [];
    for (const l of steps) if (l.to === "board" && !boards.some((b) => (l.fid ? b.id === l.fid : b.name === l.el.text))) boards.push({ id: l.fid, name: l.el.text });
    // The last step is no link: what is left after the last one that is.
    const last = steps.findLast((l) => l.to === "board" || l.to === "index")?.el;
    let after = "";
    let passed = !last;
    for (const at of [el, ...el.walk()]) {
      if (at === last) passed = true;
      else if (passed && !popup(at) && !at.closest("a, script") && !(last && at.contains(last))) after ||= [">", "/", "»", "›", "-", "|", "•"].includes(ownText(at)) ? "" : ownText(at) && at.text;
    }
    const active = el.all('.active, [class*="active"]').findLast((at) => at.text && !popup(at) && !holds(at, "board"))?.text ?? after;
    return (this.way = { el, site: steps.find((l) => l.to === "index")?.el.text, boards, active: active || undefined });
  }

  get title() { return this.tree.first("title")?.text ?? ""; }

  get siteName() {
    const logo = this.outer.find((l) => l.to === "index" && l.el.first("img")?.attr("alt"));
    return this.crumbs.site ?? (logo ? clean(logo.el.first("img").attr("alt")) : undefined);
  }

  /** The page's own clock beside the moment it was saved gives its time zone. */
  get now() {
    const clock = this.tree.first('[id*="current_time"]');
    if (clock) return dateScore(ownText(clock)) === 3 ? { text: trimDate(ownText(clock)) } : undefined;
    for (const el of this.tree.walk()) {
      if (el === this.crumbs.el || this.bodies.has(el)) return undefined;
      if (el.elements.length <= 1 && !el.first("a") && dateScore(ownText(el)) === 3 && !el.closest("a, option")) return { text: trimDate(ownText(el)) };
    }
    return undefined;
  }

  /** Which page of how many, by the links to the other pages. */
  pages(to, key, own) {
    const skip = (el) => el.closest('[id*="breadcrumb"], [id^="tid_"]') !== null;
    // The link to page 1 has no number in its address.
    const others = this.outer.filter((l) => l.to === to && (l.page || (l.el.text === "1" && !l.action && !l.pid && !l.at)) && (l[key] === own || l[key] === undefined) && !skip(l.el) && (to === "topic" || !this.rowOf?.(l.el)));
    const numbers = others.map((l) => Number(l.page ?? 1));
    let current;
    let box = others[0]?.el.up;
    for (let i = 0; i < 5 && box && current === undefined && others.length > 0; i += 1, box = box.up) {
      const here = box.all((el) => /^\D{0,2}\d{1,6}\D{0,2}$/.test(ownText(el)) && el.elements.length === 0).find((el) => {
        const link = this.linkOf.get(el.closest("a"));
        return !link || (link.to !== "topic" && link.to !== "board" && link.file === "");
      });
      if (here) current = toNumber(ownText(here));
    }
    const asked = this.address.to === to ? Number(this.address.page ?? (this.address.pid || this.address.action || !this.base ? NaN : 1)) : NaN;
    current ??= others.length === 0 ? 1 : asked || undefined;
    return { page: current, pages: Math.max(current ?? 1, ...numbers) };
  }
}

// ---- posts ----

const NAME_SPOTS = ['[id^="username"]', ".largetext", '[class*="username"]', '[class*="user_name"]', '[class*="author"] strong', "h1, h2, h3, h4, h5, h6", "strong, b", '[style*="bold"], [style*="font-weight"]'];
const MENU = '[id$="_popup"], [class*="popup"], [class*="dropdown-menu"]';
const EDITED = '[id^="edited_by_"], .edited_post, .post_edit';

/** The posts of a page: [{ pid, roots, body }], roots being all that is theirs. */
function findPosts(page) {
  const land = new Territory();
  const marks = new Map();
  for (const el of page.tree.walk()) {
    const pid = (MARKER.exec(el.id) ?? (el.name === "a" ? MARKER.exec(el.attr("name")) : null))?.[2];
    if (!pid || (page.inPost(el) && !page.bodies.has(el))) continue;
    if (!marks.has(pid)) marks.set(pid, []);
    marks.get(pid).push(el);
    land.mark(el, pid);
  }
  // Around the posts: a page with one post has nothing else to end it.
  for (const l of page.outer) if (["nextnewest", "nextoldest"].includes(l.action) || ["printthread.php", "sendthread.php"].includes(l.file) || l.to === "board") land.mark(l.el, "page");
  for (const el of page.tree.all('select, form, input[name="tid"]')) if (!el.closest((up) => land.owner.get(up) > 0)) land.mark(el, "page");
  return [...marks].map(([pid, els]) => {
    const roots = unique(els.map((el) => land.climb(el)));
    const last = roots[roots.length - 1];
    // Before 1.6 a post is a few rows of the page's one table.
    if (last.name === "tr") for (let row = last.beside(); row && !land.owner.has(row); row = row.beside()) roots.push(row);
    return { pid, roots, body: els.find((el) => el.id === `pid_${pid}`) };
  });
}

function readAttachments(page, roots, body) {
  const found = new Map();
  const drop = [];
  for (const el of outside(roots, new Set())) {
    const link = el.name === "img" ? readLink(el.attr("src")) : page.linkOf.get(el);
    if (link?.file !== "attachment.php" || !link.aid) continue;
    const picture = el.name === "img" || el.first("img") !== null;
    const says = el.name === "img" ? /^[^\n\r]*?:\s*([^\n\r]+)/.exec(el.attr("title"))?.[1] ?? "" : el.text;
    const known = found.get(link.aid);
    const name = clean(says) || known?.name || "";
    found.set(link.aid, { id: link.aid, name, url: known?.url ?? page.absolute(el.attr(el.name === "img" ? "src" : "href")), image: picture || (known?.image ?? false) });
    if (!body?.contains(el) || drop.some((box) => box.contains(el))) continue;
    let box = el;
    while (box.up !== body) box = box.up;
    if (box !== el && ["div", "fieldset", "table"].includes(box.name) && box.first("legend, strong, b, h1, h2, h3, h4, h5, h6") && body.elements.at(-1) === box) drop.push(box);
    else if (!picture) drop.push(takeOut(el));
  }
  return { attachments: [...found.values()], drop };
}

/** An attachment put in the text: its icon, its link and "(1 KB, 3 downloads)", taken together. */
function takeOut(a) {
  const { up } = a;
  let from = up.kids.indexOf(a);
  let to = from + 1;
  const note = typeof up.kids[to] === "string" ? /^\s*\([^()]{0,200}\)/.exec(up.kids[to])?.[0] : undefined;
  if (note) {
    up.kids.splice(to, 1, note, up.kids[to].slice(note.length));
    to += 1;
  }
  if (typeof up.kids[from - 1] === "string" && up.kids[from - 1].trim() === "" && up.kids[from - 2]?.name === "img") from -= 2;
  else if (up.kids[from - 1]?.name === "img") from -= 1;
  const box = new El("span", Object.create(null), up);
  box.kids = up.kids.slice(from, to);
  for (const kid of box.kids) if (isEl(kid)) kid.up = box;
  up.kids.splice(from, to - from, box);
  return box;
}

function readPosts(page, signedIn) {
  const posts = findPosts(page).map((post) => {
    const { roots } = post;
    const body = post.body ?? [...outside(roots, new Set())].find((el) => el.hasClass("post_body", "post_message"));
    const edits = [...outside(roots, new Set([body]))].filter((el) => el.matches(EDITED));
    const before = [];
    const els = [];
    let seen = false;
    for (const el of outside(roots, new Set([...edits, ...(body?.elements ?? [])]))) {
      if (el === body) seen = true;
      if (el === body || el.closest((up) => up.hasClass("signature"))) continue;
      els.push(el);
      if (!seen) before.push(el);
    }
    const users = [];
    for (const el of els) {
      const link = page.linkOf.get(el);
      if (link?.to !== "user") continue;
      // MyBB 1.2 has no mark on "last changed at … by …"; it stands under the text.
      if (!before.includes(el) && TIME.test(ownText(el.up))) edits.push(el.up);
      else users.push(link);
    }
    return { ...post, body, edits, els, users };
  });

  // "View profile" goes to many people, a name to one.
  const goesTo = new Map();
  for (const post of posts) for (const l of post.users) if (l.el.text) goesTo.set(l.el.text, (goesTo.get(l.el.text) ?? new Set()).add(l.uid ?? l.file));
  const isName = (l) => l.el.text && goesTo.get(l.el.text).size === 1 && !l.el.closest(MENU);
  for (const post of posts) {
    post.nameLink = post.users.find(isName);
    post.dates = post.els.filter((el) => !el.closest("a") && !post.edits.includes(el) && dateScore(ownText(el)) > 0);
    const best = Math.max(0, ...post.dates.map((el) => dateScore(ownText(el))));
    post.dated = post.dates.find((el) => el.hasClass("post_date")) ?? post.dates.find((el) => dateScore(ownText(el)) === best);
  }
  const nameSpot = commonest(posts.map((p) => p.nameLink && spot(p.nameLink.el.up, p.roots)));
  const dateSpot = commonest(posts.map((p) => p.dated && spot(p.dated, p.roots)));

  const hidden = new Set(page.tree.all('[id^="deleted_post_"]').map((el) => el.id.slice("deleted_post_".length)));
  const ignored = new Set(page.tree.all('[id^="ignored_post_"]').map((el) => el.id.slice("ignored_post_".length)));
  return posts.map((post) => {
    const { pid, roots, els, users } = post;
    const number = els.map((el) => page.linkOf.get(el)).find((l) => l?.at === pid && /\d/.test(l.el.text));
    const uid = users.find((l) => l.uid > 0)?.uid ?? els.map((el) => page.linkOf.get(el)).find((l) => l?.uid > 0 && l.to !== "user")?.uid;
    const plain = (el) => el.text && !el.closest(MENU) && el.text.length <= 120 && !el.all("a").some((a) => page.linkOf.get(a)?.at) && !page.linkOf.get(el.closest("a"))?.at;
    const befriend = els.map((el) => page.linkOf.get(el)?.name).find(Boolean);
    // A name with a quote in it breaks off in that link.
    const whole = befriend && els.find((el) => plain(el) && el.text.length < befriend.length + 40 && el.text.startsWith(clean(befriend)));
    const nameEl = post.nameLink?.el ?? (befriend ? whole ?? { text: clean(befriend) } : undefined) ?? (nameSpot && els.find((el) => plain(el) && spot(el, roots) === nameSpot))
      ?? NAME_SPOTS.map((where) => els.find((el) => el.matches(where) && plain(el))).find(Boolean);
    const dated = post.dates.find((el) => spot(el, roots) === dateSpot) ?? post.dated;
    const at = dated ? { text: trimDate(ownText(dated)) } : {};
    const edit = post.edits.map((el) => dateIn(datedText(el), at.text ?? "")).find(Boolean);
    const joined = els.flatMap((el) => el.kids.filter((kid) => typeof kid === "string")).map((s) => /:\s*(\p{L}{2,12}\.? \d{4}|\d{1,4}[-./]\d{1,2}[-./]\d{2,4})\s*$/u.exec(s)?.[1]).find(Boolean);
    const { attachments, drop } = readAttachments(page, roots, post.body);
    const { body } = post;
    if (body) for (const el of body.all(`${EDITED}, .signature, [id^="post_meta_"]`)) drop.push(el);
    const quotes = body ? unique(body.all("a").filter((a) => a.hasClass("quick_jump") || a.closest("cite, .quote_header")).map((a) => page.linkOf.get(a)?.at).filter(Boolean)) : [];
    const members = signedIn && body ? body.all((el) => /(^|[\s_-])(hidden|hide|unlock(ed)?|lock(ed)?)[_-]?(content|text|tag|box)?([\s_-]|$)/i.test(el.attr("class")) && !/spoiler/i.test(el.attr("class"))) : [];
    const isHidden = hidden.has(pid) || [...roots, ...els].some((el) => el.hasClass(...HIDDEN_POST)) || (!body && !ignored.has(pid));
    return known({
      id: pid,
      number: number ? toNumber(number.el.text) : undefined,
      author: known({ id: uid, name: nameEl?.text ?? "", guest: !uid && users.every((l) => l.uid === "0") ? true : undefined, joined: joined ? { text: joined } : undefined }),
      at, edited: edit,
      body: body ?? new El("div", Object.create(null), null),
      drop: drop.length > 0 ? drop : undefined,
      attachments: attachments.length > 0 ? attachments : undefined,
      quotes: quotes.length > 0 ? quotes : undefined,
      deleted: isHidden ? true : undefined,
      ignored: !body && ignored.has(pid) ? true : undefined,
      memberOnly: members.length > 0 ? members : undefined,
    });
  });
}

// ---- a topic page ----

function readPoll(page) {
  const HEAD = '.thead, [class*="header"], th, legend';
  const signs = [page.tree.first('[class*="pollbar"], img[src*="pollbar"]'), page.tree.first('form[action*="polls"]'),
    page.outer.find((l) => /^polls\.php$/.test(l.file) && l.action === "showresults")?.el];
  for (const sign of signs) {
    const box = sign?.closest((up) => up.first(HEAD) !== null);
    if (!box || box.first('[id^="pid_"]')) continue;
    const head = box.first(HEAD);
    const line = (head.first("strong, b")?.text ?? (ownText(head) || head.text)).replace(/^[^\s:]{1,20}\s?:\s+/, "");
    if (line) return line;
  }
  return undefined;
}

function topicId(page, posts) {
  const here = new Set(posts.map((post) => post.id));
  const own = page.outer.filter((l) => l.tid);
  return commonest(own.filter((l) => l.to === "topic" && here.has(l.at)).map((l) => l.tid))
    ?? own.find((l) => ["printthread.php", "sendthread.php", "newreply.php", "usercp2.php", "ratethread.php"].includes(l.file))?.tid
    ?? digits(page.tree.first('input[name="tid"]')?.attr("value")) ?? page.address.tid;
}

/** The board a page belongs to, when the way here has no number in it. */
const boardId = (page) => page.outer.find((l) => l.fid && (l.file === "newthread.php" || (l.file === "misc.php" && l.action === "markread")))?.fid
  ?? digits(page.tree.first('form[action*="forumdisplay.php"] input[name="fid"]')?.attr("value"))
  ?? page.outer.find((l) => (l.sorted || l.lite) && l.fid)?.fid;

function readTopic(page, facts, posts) {
  const way = page.crumbs;
  const boards = way.boards.map((b) => ({ ...b }));
  const board = boards.pop();
  if (board) board.id ??= boardId(page);
  const tid = topicId(page, posts);
  const threaded = unique(page.outer.filter((l) => l.mode === "threaded" && l.pid && l.tid === tid && !l.at).map((l) => l.pid));
  const single = posts.length === 1 && (threaded.length > 0 || page.address.mode === "threaded");
  const replies = /visible_replies\s*=\s*"(\d+)"/.exec(page.tree.all("script").map((el) => el.kids[0] ?? "").find((s) => s.includes("visible_replies")) ?? "")?.[1];
  const closed = page.outer.some((l) => l.file === "newreply.php" && l.tid === tid && (/closed/.test(l.el.attr("class")) || /closed\.\w+$/.test(l.el.first("img")?.attr("src") ?? "")));
  return {
    ...facts, kind: "topic",
    ...known({ board: board?.id ? board : undefined, parents: board?.id ? boards.filter((b) => b.id) : undefined }),
    topic: known({
      id: tid, title: way.active ?? page.title, ...(single ? {} : page.pages("topic", "tid", tid)),
      postCount: replies ? Number(replies) + 1 : undefined,
      locked: closed || undefined, poll: readPoll(page),
    }),
    posts,
  };
}

// ---- lists of topics and boards ----

function readRows(page, own) {
  let titles = page.tree.all((el) => /^tid_\d+$/.test(el.id)).map((el) => page.linkOf.get(el.name === "a" ? el : (el.first("a") ?? el.closest("a")))).filter(Boolean);
  if (titles.length === 0) {
    titles = page.outer.filter((l) => l.to === "topic" && l.tid && !l.page && !l.action && !l.pid && l.el.text && !page.crumbs.el?.contains(l.el));
    titles = titles.filter((l) => page.outer.some((other) => other.tid === l.tid && other.action === "whoposted"));
  }
  const land = new Territory();
  for (const l of titles) land.mark(l.el, `t${l.tid}`);
  // Around the topics: a list of one has nothing else to end it.
  for (const l of page.outer) if (l.to === "board" || ["announcements.php", "newthread.php"].includes(l.file)) land.mark(l.el, "page");
  const rows = titles.map((l) => ({ l, row: l.el.closest("tr") ?? land.climb(l.el) }));
  page.rowOf = (el) => rows.some(({ row }) => row.contains(el));
  // Two groups under headings of their own: the pinned ones come first.
  const heads = page.tree.all(".trow_sep");
  const order = heads.length > 0 ? [...page.tree.walk()] : [];
  const groupOf = (row) => { const at = order.indexOf(row); return heads.findLast((head) => order.indexOf(head) < at); };
  const groups = heads.length > 0 ? unique(rows.map(({ row }) => groupOf(row))) : [];
  // "Started by" before a name: the same words before each.
  const label = rows.map(({ row }) => row.first(".author")).filter((el) => el && page.linkOf.get(el.first("a"))?.to === "user").map((el) => el.kids[0]).find((kid) => typeof kid === "string" && kid.trim())?.trim() ?? "";
  const seen = new Set();
  return rows.flatMap(({ l, row }) => {
    if (seen.has(l.tid)) return [];
    seen.add(l.tid);
    const links = page.outer.filter((other) => row.contains(other.el));
    const who = links.find((other) => other.action === "whoposted" || /whoposted\(/i.test(other.el.attr("href")))?.el.text;
    const moved = who === "-" || (who === undefined && row.all((el) => el.elements.length === 0).some((el) => el.text === "-"));
    let last = links.find((other) => other.action === "lastpost")?.el;
    while (last && last !== row && !last.up.contains(l.el)) last = last.up;
    const user = links.find((other) => other.to === "user" && other.el.text && !last?.contains(other.el));
    const by = row.first(".author");
    const says = by && (ownText(by) || by.elements.find((el) => el.text && !el.first("a"))?.text || "");
    const guest = says && clean(says.startsWith(label) ? says.slice(label.length) : says).replace(/[,\s]+$/, "");
    const has = (what) => [row, ...row.walk()].some((el) => what.test(el.attr("class")) || (el.name === "img" && what.test(el.attr("src"))));
    return [known({
      id: l.tid, title: l.el.text, boardId: moved ? undefined : own,
      postCount: who && /\d/.test(who) ? toNumber(who) + 1 : undefined,
      pinned: !moved && (has(/(^|[\s_])sticky/) || (groups.length > 1 && groupOf(row) === groups[0])) ? true : undefined,
      locked: !moved && has(/(close|lock)(d_?)?folder/) ? true : undefined,
      movedTo: moved ? l.tid : undefined,
      author: user ? known({ id: user.uid, name: user.el.text }) : guest ? { name: guest, guest: true } : undefined,
      deleted: row.hasClass(...HIDDEN_POST) || row.all("td, div").some((el) => el.hasClass(...HIDDEN_POST)) ? true : undefined,
    })];
  });
}

/** Topics and posts of the board `head` links to: the two numbers beside it. */
function readCounts(page, head, row) {
  const parts = (els) => els.filter((el) => !page.outer.some((l) => l.to === "topic" && el.contains(l.el))).map((el) => toNumber(el.text)).filter((n) => n !== undefined);
  for (let at = head; at !== row && at.up; at = at.up) {
    const found = parts(at.up.elements.filter((el) => el !== at));
    if (found.length === 2) return { topicCount: found[0], postCount: found[1] };
  }
  const both = row.first('[class*="stat"], [class*="count"]')?.text.match(/\d[\d.,]*/g) ?? [];
  return both.length === 2 ? { topicCount: toNumber(both[0]), postCount: toNumber(both[1]) } : {};
}

function readBoards(page, own) {
  const way = page.crumbs.el;
  const above = own ? page.crumbs.boards.map((b) => b.id) : [];
  const links = page.outer.filter((l) => l.to === "board" && !l.lite && l.fid && l.fid !== own && !above.includes(l.fid) && l.el.text && !l.page && !l.sorted && !l.action && !(way?.contains(l.el) && way.name !== "body") && !l.el.closest("select"));
  const loud = links.filter((l) => l.el.closest("strong, b, h1, h2, h3, h4, h5, h6, thead") || l.el.first("strong, b"));
  const land = new Territory();
  for (const l of loud.length > 0 ? loud : links) land.mark(l.el, `f${l.fid}`);
  const boards = new Map();
  const heads = new Map();
  for (const l of links) {
    const row = l.el.closest("tr");
    const head = heads.get(row) ?? links.find((other) => loud.includes(other) && other !== l && land.climb(other.el).contains(l.el));
    if (row && !head) heads.set(row, l);
    if (boards.has(l.fid)) continue;
    const box = l.el.closest((el) => /^cat_\d+_e$/.test(el.id))?.id.slice(4, -2);
    const parentId = head ? head.fid : own ?? (box !== l.fid ? box : undefined);
    boards.set(l.fid, known({ id: l.fid, name: l.el.text, parentId, ...(head ? {} : readCounts(page, l.el, row ?? land.climb(l.el))) }));
  }
  return [...boards.values()];
}

function readBoard(page, facts, own) {
  const topics = readRows(page, own);
  const boards = readBoards(page, own);
  const listed = page.tree.first('select[name="sortby"], select[name="datecut"]') !== null || page.outer.some((l) => l.sorted);
  if (topics.length === 0 && boards.length === 0 && !listed && boardId(page) !== own) return null;
  const { boards: way, active } = page.crumbs;
  const paging = page.pages("board", "fid", own);
  return known({
    ...facts, kind: "board",
    board: known({ id: own, name: active ?? way.find((b) => b.id === own)?.name ?? "", ...paging }),
    parents: way.filter((b) => b.id && b.id !== own),
    topics, boards: boards.length > 0 ? boards : undefined,
    // No topics for a guest: an empty board, or one whose topics aren't for guests.
    closed: listed && topics.length === 0 && !facts.signedIn ? { what: "board", id: own } : undefined,
  });
}

// ---- the light pages ----

/** Guests are nobody's profile, or number 0's. */
const person = (link, name) => known({ id: link?.uid > 0 ? link.uid : undefined, name, guest: !link || link.uid === "0" ? true : undefined });

/** archive/index.php: no theme, no post numbers. */
function readLite(page, facts) {
  const { tree } = page;
  const link = (el) => page.linkOf.get(el);
  const full = tree.first("#fullversion a");
  const target = full ? link(full) : page.address;
  // A refused page calls itself the front page.
  const own = target.to && (target.to !== "index" || !page.address.tid && !page.address.fid) ? target : page.address;
  const nav = tree.first(".navigation");
  const way = page.outer.filter((l) => l.to === "board" && nav?.contains(l.el)).map((l) => ({ id: l.fid, name: l.el.text }));
  const box = tree.first(".multipage");
  const numbers = page.outer.filter((l) => l.page && box?.contains(l.el)).map((l) => Number(l.page));
  const page1 = toNumber(box?.all("strong").at(-1)?.text ?? "") ?? 1;
  const paging = { page: page1, pages: Math.max(page1, ...numbers) };
  const site = { siteName: tree.first("h1 a")?.text };
  if (own.to === "topic" && own.tid) {
    const posts = tree.all(".post").map((el) => {
      const who = el.first(".author") ?? el.first("h2");
      const user = who?.first("a") ? link(who.first("a")) : undefined;
      return { author: person(user, who?.text ?? ""), at: { text: el.first(".dateline")?.text ?? "" }, body: el.first(".message") ?? el };
    });
    if (posts.length === 0) return { ...facts, ...site, kind: "closed", closed: { what: "topic", id: own.tid } };
    const board = way.pop();
    return known({ ...facts, ...site, kind: "topic", board, parents: way, topic: { id: own.tid, title: full?.text ?? nav?.text ?? "", ...paging }, posts });
  }
  const boardsIn = (list, parentId) => list.elements.filter((el) => el.name === "li").flatMap((li) => {
    const l = link(li.first("a"));
    return [...(l?.fid ? [known({ id: l.fid, name: l.el.text, parentId })] : []), ...li.elements.filter((el) => el.is("ol", "ul")).flatMap((el) => boardsIn(el, l?.fid ?? parentId))];
  });
  const boards = tree.all(".forumlist ul, .forumlist ol").filter((el) => !el.closest("li")).flatMap((el) => boardsIn(el, own.fid));
  if (own.to === "board" && own.fid) {
    const lists = tree.all(".threadlist");
    if (!tree.first(".listing")) return { ...facts, ...site, kind: "closed", closed: { what: "board", id: own.fid } };
    const topics = lists.flatMap((list, i) => list.all("li").flatMap((li) => {
      const l = link(li.first("a"));
      const replies = toNumber(li.first(".replycount")?.text ?? "");
      return l?.tid ? [known({ id: l.tid, title: l.el.text, boardId: own.fid, postCount: replies === undefined ? undefined : replies + 1, pinned: lists.length > 1 && i === 0 ? true : undefined })] : [];
    }));
    return known({ ...facts, ...site, kind: "board", board: { id: own.fid, name: full?.text ?? "", ...paging }, parents: way, topics, boards: boards.length > 0 ? boards : undefined });
  }
  return { ...facts, ...site, kind: boards.length > 0 ? "index" : "other", ...(boards.length > 0 ? { boards } : {}) };
}

/** printthread.php: posts are strong "subject", " - name - ", strong "date", the text, <hr>. */
function readPrint(page, facts) {
  const hr = page.tree.first("hr");
  if (!hr) return null;
  const nodes = hr.up.kids.filter((node) => isEl(node) || node.trim() !== "");
  const headAt = (i) => {
    if (nodes[i]?.name !== "strong") return null;
    const end = nodes.findIndex((node, j) => j > i + 1 && j < i + 8 && node.name === "strong"
      && (DATE.test(ownText(node)) || (nodes[j + 1]?.name === "strong" && TIME.test(ownText(nodes[j + 1])))));
    if (end < 0) return null;
    const between = nodes.slice(i + 1, end);
    const name = clean(between.map((node) => (isEl(node) ? node.text : node)).join("")).replace(/^- | -$/g, "");
    const user = between.find((node) => page.linkOf.get(node)?.to === "user");
    const time = nodes[end + 1]?.name === "strong" ? nodes[end + 1] : null;
    return { author: person(page.linkOf.get(user), name), at: { text: clean(`${ownText(nodes[end])} ${time ? ownText(time) : ""}`) }, from: end + (time ? 2 : 1) };
  };
  const posts = [];
  for (let i = nodes.indexOf(hr) + 1, head = headAt(i); head; head = headAt(i)) {
    let end = head.from;
    while (end < nodes.length && !(nodes[end].name === "hr" && (headAt(end + 1) || nodes.slice(end + 1).every((node) => node.name === "br")))) end += 1;
    const body = new El("div", Object.create(null), null);
    body.kids = hr.up.kids.slice(hr.up.kids.indexOf(nodes[head.from - 1]) + 1, end < nodes.length ? hr.up.kids.indexOf(nodes[end]) : undefined);
    while (body.kids.length > 0 && (body.kids[0].name === "br" || (!isEl(body.kids[0]) && !body.kids[0].trim()))) body.kids.shift();
    while (body.kids.length > 0 && (body.kids.at(-1).name === "br" || (!isEl(body.kids.at(-1)) && !body.kids.at(-1).trim()))) body.kids.pop();
    for (const kid of body.kids) if (isEl(kid)) kid.up = body;
    posts.push({ author: head.author, at: head.at, body });
    i = end + 1;
  }
  if (posts.length === 0) return null;
  // "+--- Forum: Cakes (<i>http://…/forumdisplay.php?fid=4</i>)"
  const steps = page.tree.all("i, em").filter((el) => !posts.some((post) => post.body.contains(el))).map((el) => {
    const beside = el.up.kids[el.up.kids.indexOf(el) - 1];
    return { ...readLink(el.text), name: clean(typeof beside === "string" ? beside : "").replace(/^\+-+ ?[^:]*:\s*/, "").replace(/ ?\($/, "") };
  });
  const way = steps.filter((s) => s.to === "board" && s.fid).map((s) => ({ id: s.fid, name: s.name }));
  const topic = steps.find((s) => s.to === "topic" && s.tid);
  const board = way.pop();
  const box = page.tree.first(".multipage");
  const current = toNumber(box?.first("strong")?.text ?? "") ?? 1;
  const pages = Math.max(current, ...page.outer.filter((l) => l.page && box?.contains(l.el)).map((l) => Number(l.page)));
  return known({ ...facts, kind: "topic", board, parents: way, topic: known({ id: topic?.tid ?? page.address.tid, title: topic?.name || page.title, page: current, pages }), posts });
}

// ---- what kind of page ----

/** Pages that show posts too, or none: private messages first of all. */
const OTHER = new Set(["private", "announcements", "newreply", "newthread", "editpost", "search", "usercp", "usercp2", "modcp", "moderation", "member", "memberlist", "portal", "calendar", "misc", "polls", "stats", "online", "showteam", "reputation", "warnings", "report", "sendthread", "ratethread", "attachment", "contact", "managegroup", "syndication", "rss"].map((name) => `${name}.php`));

export function detect({ url, tree }) {
  const links = tree.all("a").slice(0, 3000).map((a) => readLink(a.attr("href")));
  const has = (test) => (links.some(test) ? 1 : 0);
  const scripts = tree.all("script").some((el) => /my_post_key|MyBB\b|use_xmlhttprequest/.test(el.kids[0] ?? "") || /jscripts\/(general|thread|jeditable|prototype)/.test(el.attr("src")));
  const score = 0.35 * has((l) => l.to === "topic" && l.tid) + 0.35 * has((l) => l.to === "board" && l.fid) + 0.2 * has((l) => l.to === "user" && l.uid)
    + (tree.first('[id^="pid_"], [id^="tid_"], [id^="mark_read_"]') ? 0.3 : 0) + (scripts ? 0.4 : 0)
    + (tree.first('a[href*="mybb.com"], a[href*="mybboard.net"], a[href*="mybboard.com"]') ? 0.4 : 0)
    + (tree.first('input[name="my_post_key"], link[href*="css.php?stylesheet="], link[href*="cache/themes/"]') ? 0.3 : 0)
    + (tree.first('link[href*="/archive/screen.css"]') && tree.first("#fullversion") ? 0.4 : 0)
    + (tree.all("em, i").some((el) => el.kids.length === 1 && readLink(el.text).to === "topic") ? 0.3 : 0)
    + (["topic", "board", "print"].includes(readLink(url).to) && has((l) => l.file === "member.php" && l.action) ? 0.3 : 0);
  return Math.min(1, score);
}

export function read(source) {
  if (detect(source) < 0.3) return null;
  const page = new Page(source);
  const { tree } = page;
  const { signedIn } = page;
  const lite = page.address.lite || tree.first('link[href*="/archive/screen.css"]') !== null;
  let { address } = page;
  const base = known({ engine: id, kind: "other", signedIn, siteName: page.siteName, clock: page.now?.text });
  if (lite) return readLite(page, base);
  // The topic after this one: without posts it says nothing about this one.
  if (OTHER.has(address.file) || (page.bodies.size === 0 && /^next(newest|oldest)$/.test(address.action))) return base;
  // A login wall keeps the address it stands in front of.
  const wall = tree.all('input[name="url"]').map((el) => readLink(el.attr("value"))).find((l) => l.to && l.to !== "index");
  if (!address.to && wall) address = page.address = wall;
  if (address.to === "print" || (!address.to && !page.bodies.size && tree.first("hr") && tree.all("em").some((el) => readLink(el.text).to === "topic"))) {
    return readPrint(page, base) ?? { ...base, kind: "closed", closed: known({ what: "topic", id: address.tid }) };
  }
  const isPm = page.outer.some((l) => l.file === "private.php" && /[?&]pmid=/.test(l.el.attr("href")));
  if (isPm) return base;
  if (tree.first('input[name="pwverify"]')) {
    const board = address.fid ?? digits(/fid=(\d+)/.exec(tree.first('input[name="pwverify"]').closest("form")?.attr("action") ?? "")?.[1]) ?? page.crumbs.boards.at(-1)?.id;
    return { ...base, kind: "closed", closed: address.to === "topic" && address.tid ? { what: "topic", id: address.tid } : known({ what: "board", id: board }) };
  }
  if (address.to !== "board" && address.to !== "index") {
    const posts = readPosts(page, signedIn);
    if (posts.length > 0) return readTopic(page, base, posts);
    if (address.to === "topic") return { ...base, kind: "closed", closed: known({ what: "topic", id: address.tid }) };
  }
  const own = address.to === "board" ? address.fid ?? boardId(page) : address.to === "index" ? undefined : boardId(page);
  if (own) return readBoard(page, base, own) ?? { ...base, kind: "closed", closed: { what: "board", id: own } };
  if (address.to && address.to !== "index") return base;
  const boards = readBoards(page);
  if (boards.length > 0) return { ...base, kind: "index", siteName: base.siteName ?? (page.crumbs.active || page.title), boards };
  return address.to === "index" ? { ...base, kind: "closed", closed: { what: "site" } } : base;
}
