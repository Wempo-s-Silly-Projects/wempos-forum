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

// Saved phpBB pages (2.0, 3.0, 3.1 to 3.3), any theme, as Facts.
//
// A theme may rename every class, but the links have to work: posts have an
// anchor (#p123, in 2.0 #123), members viewprofile&u=, topics viewtopic&t=,
// boards viewforum&f=. Those carry the reading. Class names are only the
// quick way in; where they're missing the page itself shows the pattern,
// because every post on it is built the same way.
//
// phpBB marks links that people typed with class="postlink". They're never
// taken for the forum's own.

import { El, parseHtml } from "../html-tree.js";

const TYPED = ".postlink, .postlink-local, blockquote, .quotecontent, .quote, .codebox, .code, .signature";
const typedMemo = new WeakMap();
/** Is `el` in something a person typed? */
function isTyped(el) {
  if (!el) return false;
  let known = typedMemo.get(el);
  if (known === undefined) typedMemo.set(el, known = isTyped(el.up) || el.matches(TYPED));
  return known;
}
const NAMED_BODIES = ["content", "postbody", "post-content", "post_content", "postcontent", "post-body", "post_body", "entry-content", "post-text", "posttext", "post-message", "message"];
const SIGNATURE_LINE = /^_{15,}$/;
const CLOCK = /(?<![\d.])\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?![\d.]\d|\d)(?:\s?[ap]\.?m\b\.?)?/i;
const DATE = /\b(?:19|20)\d\d\b|\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/;

const digits = (s) => /^\d{1,15}$/.test(s ?? "");
const flat = (s) => s.replace(/\s+/g, " ").trim();
const amount = (s) => { const n = flat(s).replace(/(?<=\d)[., ](?=\d{3})/g, ""); return /^\d{1,9}$/.test(n) ? Number(n) : null; };
const isDate = (s) => CLOCK.test(s) || DATE.test(s);
/** "row bg1 p1234" and "row bg2 p99" are one kind of row. */
const kind = (el) => `${el.name}.${el.classes.filter((c) => !/\d/.test(c)).join(".")}`;

// ---- links ----

/** Addresses of the usual "pretty link" add-ons, by their last part:
 *  topic123.html, some-title-t123-10.html, general-f4/, post456.html ... */
const PRETTY = [
  ["viewtopic", "t", /(?:^|[-_/])(?:t|f?topic|viewtopic|about|sutra)-?(\d+)(?:-s?(\d+))?(?:\.html?|\/)?$/i],
  ["viewforum", "f", /(?:^|[-_/])(?:f|forum|viewforum)-?(\d+)(?:-s?(\d+))?(?:\.html?|\/)?$/i],
  ["viewtopic", "p", /(?:^|[-_/])(?:p|post|ptopic|postp)-?(\d+)(?:\.html?|\/)?$/i],
  ["memberlist", "u", /(?:^|[-_/])(?:u|member|user)-?(\d+)(?:\.html?|\/)?$/i],
];

/** What a link on the forum points at: { script, q: Map, hash }, or null. */
export function readLink(href, base = "") {
  let s = href.trim();
  if (s === "" || /^(?:#|javascript:|mailto:|data:|tel:)/i.test(s)) return null;
  try {
    const url = new URL(s, base || "http://forum.invalid/");
    if (!/^(?:https?|file):$/.test(url.protocol)) return null;
    const home = base ? new URL(base).hostname : "forum.invalid";
    const bare = (host) => host.replace(/^www\./, "");
    if (base && bare(url.hostname) !== bare(home)) return null;
    s = url.pathname + url.search + url.hash;
  } catch { return null; }
  const at = s.indexOf("#");
  const hash = at < 0 ? "" : s.slice(at + 1);
  let path = at < 0 ? s : s.slice(0, at);
  if (!path.includes("?")) path = path.replace(/%3f/i, "?").replace(/%26/g, "&").replace(/%3d/gi, "=");
  const q = new Map();
  // "@" and a last ".html" are what wget makes of a page on disk.
  const m = /([a-z_]+)(?:\.\w{2,5})?[?@]([^?]*)$/i.exec(path);
  if (m) {
    for (const pair of m[2].split(/[&;]/)) {
      const eq = pair.indexOf("=");
      if (eq > 0 && !q.has(pair.slice(0, eq))) q.set(pair.slice(0, eq), pair.slice(eq + 1).replace(/^(\d+)\.html?$/i, "$1"));
    }
    return { script: m[1].toLowerCase(), q, hash };
  }
  const script = /(?:^|\/)([a-z_]+)\.(?:php\d?|html?)$/i.exec(path)?.[1].toLowerCase();
  if (script && (base || script !== "index" || !/^[a-z]+:|^\/\//i.test(href.trim()))) return { script, q, hash };
  for (const [name, key, shape] of PRETTY) {
    const found = shape.exec(path);
    if (!found) continue;
    q.set(key, found[1]);
    if (found[2]) q.set("start", found[2]);
    return { script: name, q, hash };
  }
  // Without an address of its own the page can't say which site is home.
  if (!base && /^[a-z]+:|^\/\//i.test(href.trim())) return null;
  return { script: path.endsWith("/") ? "index" : "", q, hash };
}

const isProfile = (link) => (link.script === "memberlist" || link.script === "profile") && digits(link.q.get("u")) && !["email", "contact"].includes(link.q.get("mode"));

/** The page's forum links in page order, without what people typed. */
function linksOf(root, base) {
  const links = [];
  for (const el of root.all("a[href]")) {
    if (isTyped(el)) continue;
    const link = readLink(el.attr("href"), base);
    if (link) links.push({ el, ...link });
  }
  return links;
}

// ---- detect ----

export function detect(page) {
  const root = page.tree ?? parseHtml(page.html);
  let score = 0;
  const words = root.comments.join(" ").slice(0, 4000) + root.all("meta").map((el) => el.attr("content")).join(" ");
  if (/phpbb/i.test(words) || root.first(`#phpbb, #phpbb_alert, a[href*="phpbb.com"]`)) score += 0.4;
  const seen = new Set();
  for (const { script, q } of linksOf(root, page.url)) {
    if (script === "viewtopic" && (digits(q.get("t")) || digits(q.get("p")))) seen.add("topic");
    else if (script === "viewforum" && digits(q.get("f"))) seen.add("forum");
    else if (["memberlist", "profile"].includes(script) && q.get("mode") === "viewprofile") seen.add("member");
    else if ((script === "ucp" || script === "posting" || script === "privmsg") && (q.has("mode") || q.has("folder"))) seen.add("ucp");
  }
  score += seen.size * 0.2;
  const here = readLink(page.url ?? "", page.url);
  if (((score > 0) && ["viewtopic", "viewforum"].includes(here?.script)) || /^view(?:topic|forum)/.test(here?.q.get("redirect") ?? "")) score += 0.3;
  if (seen.size > 0 && here?.script === "viewtopic" && here.q.get("view") === "print") score += 0.3;
  return Math.min(1, score);
}

// ---- the parts of any page ----

/** Was a member signed in? The way in is only shown to guests, the way out,
 *  "your posts" and "edit" only to members. A page with neither (the print
 *  view) says nothing, so it counts as a member's: unknown is private. */
function isSignedIn(root, links) {
  if (links.some(({ script, q }) =>
    (script === "ucp" && q.get("mode") === "logout")
    || (script === "login" && q.has("logout"))
    || (script === "search" && q.get("search_id") === "egosearch")
    || (script === "posting" && ["edit", "delete", "soft_delete"].includes(q.get("mode"))))) return true;
  // A link in somebody's post is no sign of who saved the page.
  const inWords = (el) => el.closest(".content, .postbody, .signature, blockquote, .quotecontent") !== null;
  const guest = links.some(({ el, script, q }) => !inWords(el) && ((script === "ucp" && ["login", "register", "sendpassword"].includes(q.get("mode"))) || (script === "login" && !q.has("logout")) || (script === "profile" && ["register", "sendpassword"].includes(q.get("mode")))));
  return !guest && !root.all(`input[type="password"]`).some((el) => el.closest("form")?.first(`input[name="username"]`));
}

/** "All times are UTC + 1 hour [ DST ]", in the page's own words. */
function zoneOf(root, inPost) {
  let zone;
  for (const el of root.walk()) {
    const line = el.kids.find((kid) => typeof kid === "string" && /\b(?:UTC|GMT)\b/.test(kid));
    if (!line || el.closest("option, head, script, style") || inPost(el)) continue;
    // "All times are <span>UTC</span>"
    let at = el;
    while (at.up && at.text.length < 15 && at.up.text.length < 90) at = at.up;
    zone = at === el ? flat(line) : at.text;
  }
  return zone;
}

/** Fonts whose pictures are spelled out as words. */
const ICON_FONT = /^material-(?:symbols|icons)/;

/** Rows of viewforum links with nothing but arrows between them: the way from
 *  the index down to here. */
function trailsOf(root, links) {
  const boards = new Map(links.filter((l) => l.script === "viewforum" && digits(l.q.get("f")) && !l.q.has("start") && !l.q.has("mark") && !l.q.has("hash") && !l.q.has("watch")).map((l) => [l.el, l]));
  const trails = [];
  let trail = null;
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node === "string") {
      if (/[\p{L}\d]/u.test(node)) trail = null;
      continue;
    }
    if (["script", "style", "select", "title", "noscript"].includes(node.name) || [node.id, ...node.classes].some((c) => c?.startsWith("jumpbox"))) continue;
    if (node.classes.some((c) => ICON_FONT.test(c))) continue; // <span class="material-icons">chevron_right</span>
    const link = boards.get(node);
    if (link) {
      const name = node.text;
      if (name === "") continue;
      if (!trail) trails.push(trail = []);
      const id = link.q.get("f");
      if (trail.at(-1)?.id !== id) trail.push({ id, name, el: node });
      continue;
    }
    for (let i = node.kids.length - 1; i >= 0; i -= 1) stack.push(node.kids[i]);
  }
  // The box to jump to another board lists them all.
  return trails.filter((t) => t.length < 9 && !t.some((x) => x.name.startsWith("↳")));
}

/** The way that ends at board `id`; its name alone stands in a heading too. */
const trailTo = (trails, id) => trails.filter((t) => t.at(-1).id === id).sort((a, b) => b.length - a.length)[0];

/** A board's name: some themes only link it as "Return to “General Talk”" and
 *  "↳ General Talk". */
function nameOf(links, id, said) {
  const quoted = /^[^“”„«"]+[“„«"](.+)[”“»"]$/.exec(said)?.[1];
  if (!quoted) return said;
  return links.some((l) => l.script === "viewforum" && l.q.get("f") === id && l.el.text !== said && l.el.text.endsWith(quoted)) || /[“„«]/.test(said) ? quoted : said;
}

const plain = (trail) => trail.map(({ id, name }) => ({ id, name }));

function siteNameOf(root, title, page) {
  const doc = root.first("title")?.text ?? "";
  if (doc === "") return undefined;
  // "Lab Forum - View topic - The topic's name"
  if (title && doc.endsWith(` - ${title}`)) return doc.slice(0, -title.length - 3).split(/ (?:-|::|•|~|»|›|\|) /)[0];
  for (const el of root.all("h1")) if (el.text !== "" && el.text !== title && (doc.startsWith(el.text) || (doc.endsWith(el.text) && page.kind !== "index"))) return el.text;
  const front = /^(.{1,100}?) (?:::|•) /.exec(doc) ?? (title && doc.endsWith(title) ? OLD_TITLE.exec(doc) : null);
  if (front) return front[1];
  if (title && doc.startsWith(title)) return /(?:^| )- ([^-].*)$/.exec(doc.slice(title.length))?.[1].replace(/^.* \d+ - /, "") || undefined;
  return page.kind === "index" ? doc.replace(/ - [^-]*$/, "") || undefined : undefined;
}

/** Page x of y, from the numbered links: "3" leads to start=20, so ten a page.
 *  The number without a link is the page itself. */
function pagesOf(own, start, inPost) {
  const numbered = [];
  let size = 0; let far = 0;
  for (const link of own) {
    if (inPost(link.el) || link.q.has("p") || link.q.has("view")) continue;
    const at = Number(link.q.get("start") ?? 0);
    far = Math.max(far, at);
    const n = amount(link.el.text);
    if (n === null || n < 1 || (n > 1) !== (at > 0)) continue;
    numbered.push({ el: link.el, n });
    if (n > 1 && at % (n - 1) === 0) size = at / (n - 1);
  }
  if (numbered.length === 0) return far === 0 && !start ? { page: 1, pages: 1 } : {};
  const linked = new Set(numbered.map((x) => x.n));
  const last = Math.max(...linked);
  let page = start !== null && size > 0 ? start / size + 1 : start === 0 ? 1 : undefined;
  for (const { el } of numbered) {
    if (page) break;
    const box = el.up?.is("li") ? el.up.up : el.up;
    const bare = box.all((x) => x.elements.length === 0 && !x.closest("a")).map((x) => amount(x.text));
    page = bare.find((n) => n > 0 && n <= last + 1 && !linked.has(n));
  }
  if (!Number.isInteger(page)) return {};
  if (size === 0 && start > 0 && page > 1) size = start / (page - 1);
  return { page, pages: Math.max(last, page), size };
}

/** "13 posts • Page 1 of 2": the number that fits the pages. */
function countOf(root, { page, pages, size }, onPage, inPost) {
  if (!page || !pages) return undefined;
  const fits = (n) => (pages === 1 ? n === onPage : Math.ceil(n / size) === pages && (page < pages || n === (pages - 1) * size + onPage));
  for (const el of root.walk()) {
    if (!el.is("div", "td", "li", "p", "span", "tr", "ul") || inPost(el)) continue;
    const s = el.text;
    if (s.length > 160 || s.length < 5) continue;
    const all = s.match(/\d+/g)?.map(Number) ?? [];
    if (all.length < 3 && pages === 1) continue;
    for (const n of [page, pages]) all.splice(all.indexOf(n), all.includes(n) ? 1 : 0);
    const n = all[0];
    if (n !== undefined && fits(n) && (s.includes(`${page}`) && s.includes(`${pages}`)) && !isDate(s)) return n;
  }
  return undefined;
}

// ---- posts ----

/** The posts' ids and the first element that names each, in page order.
 *  `loose`: only their buttons were found, which may stand anywhere in them. */
function markersOf(root, links) {
  const permalinks = new Map(links.filter((l) => l.script === "viewtopic" && digits(l.q.get("p")) && [`p${l.q.get("p")}`, l.q.get("p")].includes(l.hash)).map((l) => [l.el, l.q.get("p")]));
  const found = { p: new Map(), number: new Map(), link: new Map() };
  const parts = new Map();
  const note = (map, id, el) => { if (!map.has(id)) map.set(id, el); };
  for (const el of root.walk()) {
    const [, what, id] = /^(p|post_content|profile|)(\d+)$/.exec(el.id || (el.is("a") ? el.attr("name") : "")) ?? [];
    if (id !== undefined && (what !== "" || el.is("a")) && !isTyped(el)) {
      note(what === "p" ? found.p : what === "" ? found.number : parts, id, el);
      if (what === "p") note(parts, id, el);
    }
    if (permalinks.has(el)) note(found.link, permalinks.get(el), el);
  }
  let best = found.p.size > 0 ? found.p : found.number;
  let loose = false;
  if (best.size === 0) {
    // No anchors: then the posts' own buttons. Permalinks alone may be a list
    // of notifications.
    const buttons = new Map();
    for (const l of links) if (l.script === "posting" && digits(l.q.get("p"))) note(buttons, l.q.get("p"), found.link.get(l.q.get("p")) ?? l.el);
    best = buttons;
    loose = found.link.size === 0;
  }
  return Object.assign([...best].map(([id, el]) => ({ id, el: best === found.p ? parts.get(id) : el })).sort((a, b) => order(a.el, b.el)), { loose });
}

/** Page order of two elements. */
function order(a, b) {
  const up = (el) => { const way = []; for (let at = el; at; at = at.up) way.unshift(at); return way; };
  const [x, y] = [up(a), up(b)];
  let i = 0;
  while (i < x.length && x[i] === y[i]) i += 1;
  if (i >= x.length) return -1;
  if (i >= y.length) return 1;
  return x[i - 1].kids.indexOf(x[i]) - x[i - 1].kids.indexOf(y[i]);
}

/** Cuts the page into posts: per post the elements that belong to it, which
 *  in old themes are several table rows. */
function regionsOf(root, links, markers) {
  // What never is in a post: the way back to the board, the reply button ...
  const outside = new Set();
  const mark = (el) => { for (let at = el; at; at = at.up) outside.add(at); };
  for (const { el, script, q } of links) {
    if (el.closest(`.content, .postbody`)?.closest(`[id^="p"]`)) continue;
    if (script === "viewforum" || script === "index" || (script === "posting" && ["reply", "post", "newtopic"].includes(q.get("mode"))) || (script === "viewtopic" && (q.has("view") || (q.has("t") && !q.has("p") && q.has("start"))))) mark(el);
  }
  for (const el of root.all(`form, h1, input[type="password"], select`)) if (!isTyped(el) && !el.first(`[id^="p"], a[name]`)) mark(el);
  const inside = new Map(); // element -> how many posts start in it
  for (const { el } of markers) for (let at = el; at; at = at.up) inside.set(at, (inside.get(at) ?? 0) + 1);
  const tops = markers.map(({ el }) => {
    let at = el;
    while (at.up && inside.get(at.up) === 1 && !outside.has(at.up) && !at.up.is("body", "html")) at = at.up;
    return at;
  });
  return tops.map((top) => {
    const parts = [top];
    if (markers.some(({ el }) => el === top) && /^p\d/.test(top.id) && top.is("div", "li", "article", "section", "table")) return parts;
    for (let next = top.beside(); next && !inside.has(next) && !outside.has(next); next = next.beside()) parts.push(next);
    return parts;
  }).map((parts, i, all) => {
    // What stands before every button is its post's head.
    if (!markers.loose) return parts;
    const heads = (n) => { const found = []; for (let at = tops[n].beside(-1); at && kind(at) === kind(tops[0].beside(-1) ?? at) && found.length < 3; at = at.beside(-1)) found.unshift(at); return found; };
    const count = Math.min(...tops.map((_, n) => heads(n).length));
    if (count === 0) return parts;
    const next = i + 1 < all.length ? new Set(heads(i + 1).slice(-count)) : new Set();
    return [...heads(i).slice(-count), ...parts.filter((part) => !next.has(part))];
  });
}

/** Everything in a post in page order, as { node, el, path }: `path` is alike
 *  for the same spot of another post. Stays out of `skip` and of nests that no
 *  theme has. */
function streamOf(region, skip = []) {
  const out = [];
  const go = (el, path, deep) => {
    if (deep > 60 || skip.includes(el) || ["script", "style", "noscript"].includes(el.name)) return;
    const here = `${path}>${kind(el)}`;
    out.push({ node: el, el, path: here });
    for (const kid of el.kids) {
      if (typeof kid !== "string") go(kid, here, deep + 1);
      else if (/\S/.test(kid)) out.push({ node: kid, el, path: `${here}>#` });
    }
  };
  for (const part of region) go(part, "", 0);
  return out;
}

/** "Posted: <time> Post subject: x", "Last edited by x on <time>". */
const isTimeLine = (s) => { const at = s.length < 250 ? CLOCK.exec(s) : null; return at !== null && at.index < 76; };
/** Of two texts at one spot: the longer one, but no line about a time. */
const beats = (a, b) => (isTimeLine(a) === isTimeLine(b) ? a.length > b.length : isTimeLine(a) ? b.length < 25 && a.length > b.length : a.length > 25 || a.length > b.length);

/** The element whose kids are the message, for every post, and the elements of
 *  the page it stands for: by a known class if that fits all posts, else by the
 *  spot whose texts differ the most. */
function bodiesOf(regions, markers, links) {
  const busy = new Set(); // elements that hold a post's own buttons
  const dirty = (el) => { for (let at = el; at; at = at.up) busy.add(at); };
  for (const l of links) if (l.script === "posting" || l.script === "search" || l.script === "privmsg" || l.script === "report" || (isProfile(l) && !l.el.closest(".notice")) || (l.script === "viewtopic" && l.q.has("p"))) dirty(l.el);
  for (const { el } of markers) dirty(el);
  const clean = (el) => !busy.has(el) && !isTyped(el);
  const finds = (region, test) => { for (const part of region) { if (test(part)) return part; const el = part.first(test); if (el) return el; } return null; };
  const whole = (el) => (el && !el.is("div", "td", "section", "article") && clean(el.up) ? el.up : el);
  const ignored = (region) => finds(region, (el) => el.is("a") && /[?&]view=show\b/.test(el.attr("href")) && !isTyped(el)) !== null;

  for (const name of NAMED_BODIES) {
    const bodies = regions.map((region) => whole(finds(region, (el) => el.hasClass(name) && clean(el))));
    if (bodies.every((el, i) => el || ignored(regions[i]))) return bodies.map((el) => ({ el, parts: el ? [el] : [] }));
  }
  if (markers.loose) {
    // The message lies open between one post's buttons and the next head.
    return regions.map((region) => {
      const from = region.findIndex((part) => busy.has(part) && markers.some(({ el }) => part.contains(el)));
      const after = region.slice(from + 1).filter((part) => !busy.has(part));
      const end = after.findIndex((part) => part.is("h1", "h2", "h3"));
      const parts = end < 0 ? after : after.slice(0, end);
      const el = new El("div", Object.create(null), region[0].up);
      el.kids = parts;
      return { el, parts };
    });
  }
  const spots = new Map();
  regions.forEach((region, i) => {
    for (const { node, el, path } of streamOf(region)) {
      if (typeof node === "string" || !clean(el) || !el.is("div", "td", "section", "article", "p", "span", "dd")) continue;
      if (!spots.has(path)) spots.set(path, []);
      const spot = spots.get(path);
      if (!spot[i]) spot[i] = el;
      else if (!spot[i].contains(el) && beats(el.text, spot[i].text)) spot[i] = el;
    }
  });
  const known = ".codebox, .codetitle, .code, .quote, blockquote, .postlink, .smilies, .attachbox";
  const worth = (spot) => {
    const texts = spot.map((el) => el.text);
    const once = new Set(texts);
    const long = [...once].reduce((sum, s) => sum + Math.min(400, s.length), 0) * (once.size / texts.length);
    // A line that has a time in every post is the date, "last edited" or the
    // day they joined; one with a file size is the attachments.
    const most = (test) => spot.filter(test).length > spot.length / 2;
    return long * (spot.some((el) => el.first(known)) ? 4 : 1) * (most((el) => isTimeLine(el.text)) ? 0.1 : 1) * (most((el) => /\d ?(?:bytes|[KM]i?B)\b/i.test(el.text)) ? 0.2 : 1) * (texts.filter((s) => /^[^:]{2,20}: ?\S/.test(s) && s.length < 90).length > texts.length / 2 ? 0.3 : 1);
  };
  let best = null; let most = 0;
  for (const spot of spots.values()) {
    if (Array.from(spot, Boolean).filter(Boolean).length < regions.length) continue;
    const n = worth(spot);
    // The outer one of two that say the same.
    if (n > most) { most = n; best = spot; }
  }
  return regions.map((_, i) => ({ el: best?.[i] ?? null, parts: best?.[i] ? [best[i]] : [] }));
}

/** A copy of `el` that ends before the node `stop`. Copies share their kids
 *  with the page. */
function until(el, stop) {
  const copy = new El(el.name, el.attrs, el.up);
  for (const kid of el.kids) {
    if (kid === stop) break;
    if (typeof kid !== "string" && typeof stop !== "string" && kid.contains(stop)) { copy.kids.push(until(kid, stop)); break; }
    copy.kids.push(kid);
  }
  return copy;
}

/** 2.0 and subsilver2 write the signature into the message's own cell, after
 *  a line of underscores between two <br>. The last such line counts. */
function withoutSignature(body) {
  let stop = null;
  const look = (el) => {
    el.kids.forEach((kid, i) => {
      if (typeof kid !== "string") { if (!isTyped(kid)) look(kid); return; }
      const [before, after] = [el.kids[i - 1], el.kids[i + 1]];
      if (SIGNATURE_LINE.test(kid.trim()) && before?.name === "br" && after?.name === "br") stop = before;
    });
  };
  look(body);
  return stop ? until(body, stop) : body;
}

/** The date in a line like "Posted: Tue Dec 16, 2014 2:53 am   Post subject: x". */
function dateIn(s) {
  let text = s.replace(/^[\s»•|·,-]+/, "");
  const label = /^[^\d:]{2,40}: +(?=\S)/.exec(flat(text));
  text = flat(text).slice(label ? label[0].length : 0);
  text = text.replace(/^\[ ?/, "").replace(/ ?\]$/, "");
  const clock = CLOCK.exec(text);
  if (clock) {
    const before = text.slice(0, clock.index);
    if (/[\p{L}\d]/u.test(before)) return text.slice(0, clock.index + clock[0].length);
  }
  const date = DATE.exec(text);
  return date ? text.slice(0, Math.max(date.index + date[0].length, clock ? clock.index + clock[0].length : 0)) : text;
}

/** A pattern for dates that look like this one: "Tue Dec 16, 2014 2:53 am". */
function shapeOf(date) {
  const parts = date.match(/\p{L}+|\d+|\s+|[^\p{L}\d\s]/gu) ?? [];
  if (parts.length > 24) return null;
  return parts.map((p) => (/^\d/.test(p) ? "\\d{1,4}" : /^\s/.test(p) ? "\\s+" : /^\p{L}/u.test(p) ? (/^[ap]m$/i.test(p) ? "[AaPp][Mm]" : "\\p{L}{1,12}") : p.replace(/[$^\\.*+?()[\]{}|/]/, "\\$&"))).join("");
}

function datesOf(regions, bodies, markers, links) {
  const own = new Map();
  for (const l of links) if (l.script === "viewtopic" && l.q.has("p") && !own.has(l.q.get("p"))) own.set(l.q.get("p"), l.el);
  const ways = new Map();
  const picks = regions.map((region, i) => {
    const stream = streamOf(region, bodies[i].parts);
    const time = stream.find(({ el, node }) => node === el && el.is("time") && el.attr("datetime") !== "" && !isTyped(el));
    if (time) {
      // Some themes write the page's own wording into the attribute.
      const [text, iso] = [time.el.text, time.el.attr("datetime")];
      return /^\d{4}-\d\d-\d\dT/.test(iso) ? { text, iso } : { text: isDate(iso) ? iso : text };
    }
    const from = Math.max(0, stream.findIndex(({ node }) => node === (own.get(markers[i].id) ?? markers[i].el)));
    let best = null; let near = Infinity;
    stream.forEach(({ node, el, path }, n) => {
      if (typeof node !== "string" || !isDate(node) || isTyped(el) || el.closest(`a, h1, h2, h3, h4, [id^="profile"], .postprofile, .profile, .notice`)) return;
      // The day somebody joined has no clock in 2.0, and mostly a label.
      const far = (n >= from ? n - from : (from - n) * 2) + (CLOCK.test(node) ? 0 : 1000) + (/^\s*[^\d:]{2,40}: *\S/.test(node) ? 500 : 0);
      if (far < near) { near = far; best = { node, path }; }
    });
    if (!best) return null;
    ways.set(best.path, (ways.get(best.path) ?? 0) + 1);
    return { text: dateIn(best.node) };
  });
  // "20 minutes ago" has no clock: it stands where the others have theirs.
  return picks.map((pick, i) => {
    if (pick) return pick;
    for (const way of ways.keys()) {
      const spot = streamOf(regions[i], bodies[i].parts).findLast(({ node, path }) => typeof node === "string" && path === way && /\p{L}/u.test(node));
      if (spot) return { text: dateIn(spot.node) };
    }
    // Every post on the page may be that fresh.
    const line = streamOf(regions[i], bodies[i].parts).find(({ node }) => typeof node === "string" && /^\s*»?[^»:]*\d+ \p{L}+/u.test(node) && node.includes("»"));
    return line ? { text: dateIn(line.node) } : null;
  });
}

/** The line "Last edited by X on <date>, edited 2 times in total." */
function editsOf(regions, bodies, dates) {
  const shapes = [...new Set(dates.filter(Boolean).map((d) => shapeOf(d.text)).filter(Boolean))].map((s) => new RegExp(`(?<![\\p{L}\\d])${s}(?![\\p{L}\\d])`, "u"));
  return regions.map((region, i) => {
    const { el: body, parts } = bodies[i];
    if (!body) return null;
    const stream = streamOf(region);
    const from = stream.findIndex(({ node }) => parts.includes(node));
    for (let n = from + 1; n < stream.length; n += 1) {
      const { node, el } = stream[n];
      if (typeof node === "string" || isTyped(node) || node.closest(`.postprofile, [id^="profile"], [id^="sig"], a`) || !node.is("div", "span", "p", "em", "i", "small", "td")) continue;
      // Inside the message's cell only the last line can be it (2.0).
      if (parts.some((part) => part.contains(el)) && !el.classes.some((c) => /edit|notice/i.test(c)) && !(el.up === body && el === body.elements.at(-1) && body.elements.length > 1 && !el.hasClass("postbody"))) continue;
      const s = el.text;
      if (s.length > 400 || el.first("table, div div div")) continue;
      for (const shape of shapes) {
        const m = shape.exec(s);
        // "bumped by" has a date too, but no count after it.
        if (m && m.index > 5 && /\d/.test(s.slice(m.index + m[0].length))) return { el, at: { text: m[0] } };
      }
    }
    return null;
  });
}

function authorsOf(regions, bodies, markers, links) {
  const profiles = links.filter((l) => isProfile(l));
  const byEl = new Map(links.map((l) => [l.el, l]));
  // "Profile" under every name is a button, not a name.
  const texts = new Map();
  for (const l of profiles) { const s = l.el.text; if (s) texts.set(s, (texts.get(s) ?? new Set()).add(l.q.get("u"))); }
  const names = (s) => s !== "" && (texts.get(s)?.size ?? 0) < 2;
  const streams = regions.map((region, i) => streamOf(region, bodies[i].parts).filter(({ el }) => !isTyped(el)));
  const ways = new Set();
  const named = streams.map((stream, i) => {
    const spots = stream.filter(({ node, el }) => node === el && byEl.has(el) && isProfile(byEl.get(el)));
    // A link under the text may be a button that says "Profile": the last resort.
    const [body] = bodies[i].parts;
    const over = (el) => !body || order(el, body) < 0;
    const text = spots.filter(({ el }) => names(el.text) && !el.first("img, .icon, .sr-only"));
    const spot = spots.find(({ el }) => names(el.text) && el.hasClass("username", "username-coloured")) ?? text.find(({ el }) => over(el));
    if (spot) ways.add(spot.path.slice(0, spot.path.lastIndexOf(">")));
    const id = byEl.get((spot ?? spots[0])?.el)?.q.get("u");
    return { name: spot?.el.text, id: id === "1" && !spot ? undefined : id, under: text[0]?.el.text };
  });
  // Guests see profile links here at all?
  const linked = profiles.length > 0;
  return named.map(({ name, id, under }, i) => {
    if (!name) {
      const pick = (test) => streams[i].find(({ node, el, path }) => node === el && test(el, path) && el.text !== "" && el.text.length < 80 && !isDate(el.text))?.el.text;
      const marker = markers[i].el;
      const beside = marker.is("a") && digits(marker.id || marker.attr("name")) ? marker.up.text : "";
      name = pick((el) => el.hasClass("username", "username-coloured"))
        ?? pick((el) => el.hasClass("postauthor", "name", "post-author", "author-name") && !el.first('a[href*="posting."]'))
        ?? pick((el) => el.is("strong", "b") && el.up?.hasClass("author"))
        ?? (beside !== "" && beside.length < 60 ? beside : undefined)
        ?? pick((el, path) => ways.has(path) && names(el.text))
        ?? (markers.loose ? pick((el) => el.is("h1", "h2", "h3", "h4", "h5", "h6")) : undefined)
        ?? pick((el) => el.is("strong", "b") && el.up?.is("dt", "td", "p") && !/:$/.test(el.text))
        ?? under
        ?? pick((el) => el.elements.length === 0 && !/:$/.test(el.text) && el.closest(`.postprofile, [id^="profile"]`) !== null);
    }
    const author = { name: name ?? "" };
    if (id) author.id = id;
    else if (linked && name) author.guest = true;
    return author;
  });
}

/** Files at a post, and the boxes in its text that show them. */
function filesOf(region, inBody, base) {
  const files = new Map(); const boxes = [];
  for (const { node, el } of streamOf(region)) {
    if (node !== el || !el.is("a", "img")) continue;
    const address = el.attr(el.is("a") ? "href" : "src");
    if (!/download(?:\/file)?\.php\?(?:[^#]*&)?id=\d/.test(address) || el.matches(".postlink")) continue;
    const id = /[?&]id=(\d+)/.exec(address)[1];
    const file = files.get(id) ?? files.set(id, { id, name: "", url: address, image: false }).get(id);
    if (el.is("img")) { file.image = true; file.name ||= flat(el.attr("alt")); } else if (el.text !== "") file.name = el.text;
    try { file.url = base ? new URL(address.replace(/([?&])(?:sid=\w+|t=1|mode=view)(?=&|$)/g, "$1").replace(/[?&]+$/, "").replace(/([?&])&+/g, "$1"), base).href : address; } catch { /* stays as it was */ }
    if (inBody(el)) {
      const box = el.closest(".inline-attachment, .attachbox, .attachcontent") ?? el.closest("dl") ?? [el.closest("table")].find((x) => x && inBody(x)) ?? el;
      boxes.push(box);
      if (box.beside(-1)?.hasClass("attachtitle")) boxes.push(box.beside(-1));
    }
  }
  return { files: [...files.values()], boxes: [...new Set(boxes)].filter(inBody) };
}

function postsOf(page, root, links, markers, signedIn) {
  const regions = regionsOf(root, links, markers);
  const bodies = bodiesOf(regions, markers, links);
  const dates = datesOf(regions, bodies, markers, links);
  const edits = editsOf(regions, bodies, dates);
  const authors = authorsOf(regions, bodies, markers, links);
  const posts = markers.map(({ id }, i) => {
    const region = regions[i];
    const raw = bodies[i].el;
    const { parts } = bodies[i];
    const inBody = (el) => parts.some((part) => part.contains(el));
    const post = { id, author: authors[i], at: dates[i] ?? {}, body: raw ? withoutSignature(raw) : new El("div", Object.create(null), null) };
    const { files, boxes } = filesOf(region, inBody, page.url);
    const drop = [...boxes, ...(raw?.all(`.signature, .notice, .attachbox, [id^="sig"]`) ?? [])];
    if (edits[i]) { post.edited = edits[i].at; if (inBody(edits[i].el) && edits[i].el !== raw) drop.push(edits[i].el); }
    if (drop.length > 0) post.drop = [...new Set(drop)];
    if (files.length > 0) post.attachments = files;
    const quotes = [...(raw?.all("blockquote a[href], .quotetitle a[href]") ?? [])].map((a) => a.attr("data-post-id") || (a.closest("cite, .quotetitle") ? readLink(a.attr("href"), page.url)?.q.get("p") : "")).filter(digits);
    if (quotes.length > 0) post.quotes = [...new Set(quotes)];
    const stream = streamOf(region, parts);
    const joined = stream.filter(({ node, el }) => typeof node === "string" && isDate(node) && el.closest(`[id^="profile"], .postprofile, .postdetails, .profile`) && dateIn(node) !== post.at.text);
    if (joined.length === 1) post.author.joined = { text: dateIn(joined[0].node) };
    const number = stream.find(({ node, el }) => node === el && el.is("a", "span", "strong") && /^#\d{1,6}$/.test(el.text));
    if (number) post.number = Number(number.el.text.slice(1));
    if (!raw && region.some((part) => part.first(`a[href*="view=show"]`))) post.ignored = true;
    if (region.some((part) => part.first(`.post_deleted_msg, a[href*="mode=restore"]`))) post.deleted = true;
    // Waiting for a moderator: only its author and the staff saw it. ("Reported" posts are open to all.)
    if (region.some((part) => part.matches(WAITING) || part.first(WAITING))) post.hidden = true;
    const hidden = signedIn ? raw?.all((el) => el.classes.some((c) => /^hide-?box/i.test(c))) ?? [] : [];
    if (hidden.length > 0) post.memberOnly = hidden;
    return post;
  });
  return { posts, regions };
}

const WAITING = '.post-notice.unapproved, .unapproved .postbody, form.mcp_approve, a[href*="mode=approve_details"], input[name="action[approve]"]';

/** The print view has no ids: its posts only have their place. */
function printedOf(root) {
  const whole = root.all("div.post").filter((el) => !el.up?.closest("div.post"));
  const boxes = whole.length > 0 ? whole : [...new Set(root.all("hr").map((hr) => hr.closest("table")))].filter((el) => el && isDate(el.text));
  return boxes.map((box) => {
    const body = box.first(".content") ?? box.first("hr")?.up;
    const name = box.first(".author strong") ?? box.first("b");
    const date = streamOf([box], [body]).find(({ node }) => typeof node === "string" && isDate(node));
    if (!body || !name) return null;
    const rest = new El("div", Object.create(null), body.up);
    rest.kids = body.kids.filter((kid) => typeof kid === "string" || !(kid.is("hr") && kid.hasClass("sep")));
    const { boxes } = filesOf([rest], () => true, "");
    return { author: { name: name.text }, at: date ? { text: dateIn(date.node) } : {}, body: rest, ...(boxes.length > 0 ? { drop: boxes } : {}) };
  }).filter(Boolean);
}

// ---- pages ----

/** Up to 3.0: "Lab Forum :: View topic - The topic's name". */
const OLD_TITLE = /^(.{1,100}?) (?:::|•|~|»|›|\|) [^-]{1,60} - (.+)$/;

/** The topic's name: a link to itself or a heading that the page's <title>
 *  says too. */
function topicTitleOf(root, own, inPost) {
  const doc = root.first("title")?.text ?? "";
  const said = (s) => s !== "" && amount(s) === null && (doc === "" || doc.includes(s));
  // "The topic's name <span>8 posts</span>"
  const bare = (el) => flat(el.kids.filter((kid) => typeof kid === "string").join(" "));
  for (const { el, q } of own) if (!q.has("p") && !q.has("view") && !inPost(el) && said(el.text)) return el.text;
  const heads = root.all("h1, h2, h3, .maintitle, .topic, .topictitle, .topic-title").filter((el) => !inPost(el) && said(el.text) && !doc.startsWith(`${el.text} :: `) && !doc.startsWith(`${el.text} • `) && !(doc.endsWith(` - ${el.text}`)));
  if (heads.length > 0) return heads.reduce((a, b) => (b.text.length > a.text.length ? b : a)).text;
  const bareHead = root.all("h1, h2, h3").filter((el) => !inPost(el)).map(bare).find((s) => s.length > 2 && said(s) && !doc.startsWith(s));
  if (bareHead) return bareHead;
  const old = OLD_TITLE.exec(doc);
  return old ? old[2] : doc.replace(/ - (?:[^-]* \d+ - )?[^-]*$/, "") || undefined;
}

/** Does the theme's own wording of this element, not its text, say so? */
const says = (el, words) => ["class", "src", "style", "data-icon"].some((name) => words.test(el.attr(name)));

function readTopic(page, root, links, here) {
  const signedIn = isSignedIn(root, links);
  const markers = markersOf(root, links);
  const printed = here?.q.get("view") === "print" || (markers.length === 0 && here?.script === "viewtopic") ? printedOf(root) : [];
  if (markers.length === 0 && printed.length === 0) return null;
  const { posts, regions } = printed.length > 0 ? { posts: printed, regions: [] } : postsOf(page, root, links, markers, signedIn);
  const parts = new Set(regions.flat());
  const inPost = (el) => { for (let at = el; at; at = at.up) if (parts.has(at)) return true; return false; };

  const canonical = readLink(root.first(`link[rel="canonical"]`)?.attr("href") ?? "", page.url);
  let id = here?.q.get("t") ?? canonical?.q.get("t");
  if (!digits(id)) {
    const votes = new Map();
    for (const { el, script, q } of links) if (["viewtopic", "posting"].includes(script) && digits(q.get("t")) && !inPost(el)) votes.set(q.get("t"), (votes.get(q.get("t")) ?? 0) + (q.has("view") || q.get("mode") === "reply" ? 5 : 1));
    id = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  const own = links.filter((l) => l.script === "viewtopic" && l.q.get("t") === id);
  const title = topicTitleOf(root, own, inPost);

  const topic = { id, title };
  if (printed.length > 0) {
    // "Page 1 of 3"
    const two = root.all("span, p, td, div").filter((el) => el.text.length < 60).map((el) => el.text.match(/\d+/g)?.map(Number) ?? []).find((n) => n.length === 2 && n[0] >= 1 && n[0] <= n[1]);
    if (two) [topic.page, topic.pages] = two;
    const start = Number(here?.q.get("start") ?? 0);
    if (start > 0 || topic.page === 1) posts.forEach((post, i) => { post.number = start + i + 1; });
  } else {
    let start = null;
    const heading = own.find((l) => !l.q.has("p") && !l.q.has("view") && l.el.text === title && !inPost(l.el));
    if (here?.q.has("start")) start = Number(here.q.get("start"));
    else if (digits(here?.q.get("t")) && !here.q.has("p") && !here.q.has("view")) start = 0;
    else if (heading?.q.has("start")) start = Number(heading.q.get("start"));
    else if (digits(id) && canonical?.q.get("t") === id && canonical.q.has("start")) start = Number(canonical.q.get("start"));
    const pages = pagesOf(own, start, inPost);
    if (pages.page) topic.page = pages.page;
    if (pages.pages) topic.pages = pages.pages;
    const count = countOf(root, pages, posts.length, inPost);
    if (count) topic.postCount = count;
    // Nothing on it but the page's own turn-the-page links: one page.
  }
  const reply = links.filter((l) => l.script === "posting" && l.q.get("mode") === "reply" && !inPost(l.el));
  if (reply.some(({ el }) => [el.up, el, ...el.walk()].some((x) => says(x, /(?:^|[^bc])lock(?!quote)/i)) || LOCKED.test(`${el.text} ${el.attr("title")}`))) topic.locked = true;
  const poll = pollOf(root, inPost);
  if (poll) topic.poll = poll;

  const facts = { engine: "phpbb", kind: "topic", signedIn, topic, posts };
  const trails = trailsOf(root, links.filter((l) => !inPost(l.el)));
  const trail = trailTo(trails, here?.q.get("f")) ?? trails.find((t) => t.length > 1) ?? trails[0];
  if (trail) {
    const way = plain(trail);
    facts.board = way.pop();
    facts.board.name = nameOf(links, facts.board.id, facts.board.name);
    if (way.length > 0) facts.parents = way;
  } else {
    const back = links.find((l) => l.script === "viewforum" && digits(l.q.get("f")) && !inPost(l.el));
    if (back) facts.board = { id: back.q.get("f"), name: nameOf(links, back.q.get("f"), back.el.text) };
  }
  const zone = zoneOf(root, inPost);
  if (zone) facts.zone = zone;
  const site = siteNameOf(root, title, facts);
  if (site) facts.siteName = site;
  return facts;
}

function pollOf(root, inPost) {
  const named = root.first((el) => !inPost(el) && (el.hasClass("poll-title") || (el.is("h2", "h3") && el.closest(".poll, .polls, .topic_poll") !== null)));
  if (named) return named.text || undefined;
  // The bars of a result or the ballot's choices; the question is the nearest
  // bold line or heading over them.
  const bar = root.first((el) => !inPost(el) && ((el.is("input") && /^(?:vote_id(?:\[\])?)$/.test(el.attr("name"))) || (el.is("img") && /vote_?lcap|voting_bar|poll_(?:left|center)/.test(el.attr("src"))) || el.hasClass("polls", "resultbar", "pollbar1", "poll_left")));
  for (let box = bar?.up; box && !inPost(box) && !box.is("body"); box = box.up) {
    const head = box.first((el) => el.is("b", "strong", "h2", "h3", "th", "legend") && el.text !== "" && !/^\d+ ?%?$|^\[/.test(el.text));
    if (head && order(head, bar) < 0) return head.text;
  }
  return undefined;
}

/** The widest element around `el` that holds none of the `others`. */
function rowOf(el, others) {
  let row = el;
  while (row.up && !row.up.is("body", "html", "table", "tbody", "#root") && !others.some((other) => other !== el && row.up.contains(other))) row = row.up;
  return row;
}

/** Rows that are no single element: with what follows, up to the next row. */
function wideRows(rows) {
  if (rows.length < 2 || rows.some((row) => numbersIn(row).length > 0)) return rows.map((row) => [row]);
  const wide = rows.map((row, i) => {
    const parts = [row];
    for (let next = row.beside(); next && next !== rows[i + 1] && !rows.some((other) => next.contains(other)); next = next.beside()) parts.push(next);
    return parts;
  });
  const usual = Math.min(...wide.slice(0, -1).map((parts) => parts.length));
  return wide.map((parts) => parts.slice(0, usual));
}

const numbersMemo = new WeakMap();
/** Bare numbers in a row, in order: replies then views, topics then posts. */
function numbersIn(row) {
  if (!numbersMemo.has(row)) numbersMemo.set(row, findNumbers(row));
  return numbersMemo.get(row);
}

function findNumbers(row) {
  const found = [];
  for (const el of row.walk()) {
    if (el.closest("a, select, script") || el.elements.some((kid) => !kid.is("dfn", "br", "span", "small") && /\d/.test(kid.text)) || found.some((x) => x.el.contains(el))) continue;
    const own = el.kids.filter((kid) => typeof kid === "string").join("");
    const n = amount(own);
    if (n !== null) found.push({ el, n, label: `${el.text} ${el.attr("class")} ${el.attr("title")}` });
  }
  if (found.length > 0) return found;
  // "Replies: 4. Views: 40."
  const said = streamOf([row]).filter(({ node, el }) => typeof node === "string" && !el.closest("a")).map(({ node }) => flat(node)).join(" | ");
  return [...said.matchAll(/(\p{L}+): (\d{1,9})(?=\.(?: |$)| ?[,|•·]|$)/gu)].map((m) => ({ el: row, n: Number(m[2]), label: m[1] }));
}

/** For moved ones 2.0 has only the word, some themes for pinned ones too. */
const VIEWS = /views|zugriff|hits|visit|visuali[sz]|lectur|vues|weergav|bekeken|wyświetl|просмотр/i;
const MOVED = /^(?:moved|verschoben|déplacé|verplaatst|movido|spostato|przesuni|перемещ|flyttet|flyttad|siirretty)/i;
const LOCKED = /\block(?:ed)?\b|gesperrt|geschlossen|verrouill|gesloten|cerrado|bloqueado|bloccato|chiuso|zamkni|zablokowan|закры|låst|lukittu/i;
const PINNED = /^(?:sticky|announcement|global|wichtig|ankündigung|post-it|annonce|note|mededeling|anuncio|importante|annuncio|ważn|przyklejon|ogłoszen|важн|объявлен|прикреп)/i;

function topicsOf(links, images, pageBoard, isCategory) {
  const titles = new Map(); const lasts = [];
  for (const l of links) {
    if (l.script !== "viewtopic" || l.el.text === "" && l.el.first("img, i, span") === null) continue;
    if (digits(l.q.get("p"))) lasts.push(l);
    if (!digits(l.q.get("t")) || l.q.has("p") || l.q.has("view") || l.q.has("start") || l.el.text === "" || l.hash === "unread") continue;
    const t = l.q.get("t");
    const known = titles.get(t);
    if (!known || (!known.el.hasClass("topictitle") && l.el.hasClass("topictitle"))) titles.set(t, l);
  }
  // 2.0 draws a pinned and locked topic as pinned, and says so only in words:
  // the ones its picture of a lock carries.
  const locks = new Set(images.filter((el) => /(?:^|[^b])lock/i.test(el.attr("src")) && el.attr("alt") !== "").map((el) => el.attr("alt")));
  const all = [...titles.values()];
  const els = all.map((l) => l.el);
  const rows = wideRows(els.map((el) => rowOf(el, els)));
  return all.map((l, i) => {
    const holds = (el) => rows[i].some((part) => part.contains(el));
    const id = l.q.get("t");
    const topic = { id, title: l.el.text };
    // Global ones say which board they're in.
    const board = l.q.get("f") ?? links.find((x) => x.script === "viewforum" && digits(x.q.get("f")) && holds(x.el))?.q.get("f") ?? (isCategory ? undefined : pageBoard);
    if (digits(board)) topic.boardId = board;
    const signs = rows[i].flatMap((part) => [part, ...part.walk()]).filter((el) => !l.el.contains(el));
    const label = signs.filter((el) => el.is("b", "strong") && order(el, l.el) < 0).map((el) => el.text).join(" ");
    if (signs.some((el) => says(el, /(?:^|[^a-z])(?:sticky|announce|global)|folder_(?:sticky|announce)|bullhorn|thumb-?tack/i)) || PINNED.test(label)) topic.pinned = true;
    if (signs.some((el) => says(el, /(?:^|[^b])lock(?:ed)?(?![a-z])/i) || LOCKED.test(el.attr("title")) || (el.is("img") && locks.has(el.attr("alt"))))) topic.locked = true;
    if (signs.some((el) => says(el, /(?:topic|folder|icon)[_-]moved|moved[_.-]/i) || MOVED.test(el.attr("title"))) || MOVED.test(label)) topic.movedTo = id;
    const replies = rows[i].flatMap(numbersIn).find(({ label }) => !VIEWS.test(label));
    if (replies) topic.postCount = replies.n + 1;
    const user = links.find((x) => isProfile(x) && holds(x.el));
    const byline = signs.find((el) => el.hasClass("username", "username-coloured", "topicauthor", "name") && el.text !== "");
    if (byline || user) topic.author = byline?.text ?? user.el.text;
    const last = lasts.findLast((x) => holds(x.el));
    if (last) topic.lastPostId = last.q.get("p");
    if (links.some((x) => x.script === "mcp" && ["approve_details", "deleted_topics"].includes(x.q.get("mode")) && holds(x.el))) topic.hidden = true;
    return topic;
  }).filter((topic) => topic.boardId || !isCategory);
}

function boardsOf(root, links, skip) {
  const titles = new Map();
  for (const l of links) {
    if (l.script !== "viewforum" || !digits(l.q.get("f")) || l.q.has("start") || l.q.has("mark") || l.q.has("hash") || l.el.text === "" || skip.has(l.el)) continue;
    if (l.el.closest("nav, .jumpbox, .jumpbox-sub-link, .dropdown, .dropdown-contents, .breadcrumbs, .navlinks")) continue;
    if (!titles.has(l.q.get("f")) || l.el.hasClass("forumtitle", "forumlink")) titles.set(l.q.get("f"), l);
  }
  const all = [...titles.entries()].sort((a, b) => order(a[1].el, b[1].el));
  // A row is a board with its counts; small links in a row are boards below
  // it; a link alone over rows is their category.
  let main = all.filter(([, l]) => l.el.hasClass("forumtitle", "forumlink")).map(([id]) => id);
  if (main.length === 0) {
    // By their build then: a row is the least that holds a link and two counts.
    const counted = new Map();
    for (const [id, l] of all) {
      let row = l.el.up;
      while (row && numbersIn(row).length < 2) row = row.up;
      if (row && !row.is("body", "html") && ![...counted.values()].includes(row)) counted.set(id, row);
    }
    main = [...counted].filter(([, row]) => ![...counted.values()].some((other) => other !== row && row.contains(other))).map(([id]) => id);
  }
  const cats = new Map();
  for (const { el, script, q } of links) if (script === "index" && digits(q.get("c")) && el.text !== "") cats.set(el, { id: `c${q.get("c")}`, name: el.text });
  const mains = all.filter(([id]) => main.includes(id)).map(([, l]) => l.el);
  const rows = new Map(all.filter(([id]) => main.includes(id)).map(([id, l]) => [id, rowOf(l.el, mains)]));
  const out = []; let over = null;
  const items = [...all.map(([id, l]) => ({ id, el: l.el, name: l.el.text })), ...[...cats].map(([el, cat]) => ({ ...cat, el, cat: true }))].sort((a, b) => order(a.el, b.el));
  for (const { id, el, name, cat } of items) {
    if (cat) { over = id; out.push({ id, name }); continue; }
    const host = main.find((m) => m !== id && rows.get(m).contains(el));
    if (main.length > 0 && !main.includes(id)) {
      if (host) out.push({ id, name, parentId: host });
      else { over = id; out.push({ id, name }); }
      continue;
    }
    const board = { id, name };
    if (over) board.parentId = over;
    const row = rows.get(id) ?? rowOf(el, all.map(([, l]) => l.el));
    const [topics, posts] = numbersIn(row).map((x) => x.n);
    if (topics !== undefined && posts !== undefined) { board.topicCount = topics; board.postCount = posts; }
    if ([row, ...row.walk()].some((x) => says(x, /forum_link/))) board.link = true;
    out.push(board);
  }
  return out;
}

/** The big login form, or a board's password, in place of the page. The small
 *  form in a header looks alike, but then you can post here or see boards. */
function isWall(root, links, boards) {
  const secrets = root.all(`input[type="password"]`);
  if (secrets.length === 0 || boards.some((b) => b.postCount !== undefined)) return false;
  return secrets.some((el) => el.closest("form") && !el.closest("form").first(`input[name="username"]`))
    || !links.some((l) => l.script === "posting");
}

export function read(page) {
  const root = page.tree ?? parseHtml(page.html);
  const links = linksOf(root, page.url);
  let here = readLink(page.url ?? "", page.url) ?? readLink(root.first(`link[rel="canonical"]`)?.attr("href") ?? "", page.url);
  if (!page.url || !["viewtopic", "viewforum", "index"].includes(here?.script)) here = readLink(root.first(`link[rel="canonical"]`)?.attr("href") ?? "", "") ?? here;
  const signedIn = isSignedIn(root, links);
  const base = { engine: "phpbb", signedIn };

  // 2.0 sends you to login.php?redirect=viewtopic.php&t=5.
  if (here?.script === "login" || (here?.script === "ucp" && here.q.get("mode") === "login")) {
    const to = here.q.get("redirect") ?? "";
    const [, f] = /viewforum[^]*?\bf(?:=|%3D)(\d+)/i.exec(to) ?? [];
    const [, t] = /viewtopic[^]*?\bt(?:=|%3D)(\d+)/i.exec(to) ?? [];
    const id = to.includes("viewforum") ? f ?? here.q.get("f") : t ?? here.q.get("t");
    if (/view(?:forum|topic)/.test(to) && digits(id) && !signedIn) return { ...base, kind: "closed", closed: { what: to.includes("viewforum") ? "board" : "topic", id } };
    return { ...base, kind: "other" };
  }

  const asTopic = ["viewforum", "index"].includes(here?.script) ? null : readTopic(page, root, links, here);
  if (asTopic && (here?.script === "viewtopic" || asTopic.posts.length > 0 && asTopic.posts.some((post) => post.body.kids.length > 0))) return asTopic;

  const id = here?.script === "viewforum" ? here.q.get("f") : undefined;
  const trails = trailsOf(root, links);
  const trail = trailTo(trails, id);
  const onTrail = new Set(trails.filter((t) => t.at(-1).id === id).flat().map((x) => x.el));
  const boards = boardsOf(root, links, onTrail).filter((b) => b.id !== id && !(trail ?? []).some((x) => x.id === b.id));
  // Nobody can post in a category. The "active topics" 3.x lists there live in
  // other boards; where the page doesn't say which, those boards list them too.
  const isCategory = id !== undefined && !links.some((l) => l.script === "posting" && l.q.get("f") === id) && boards.some((b) => b.postCount !== undefined);
  const topics = here?.script === "index" ? [] : topicsOf(links, root.all("img[src]"), id, isCategory);

  if (["viewtopic", "viewforum"].includes(here?.script) && topics.length === 0) {
    const what = here.script === "viewforum" ? "board" : "topic";
    const own = here.q.get(what === "board" ? "f" : "t");
    // A bare wall without a login link shows nothing of a member's.
    if (isWall(root, links, boards)) return { ...base, signedIn: signedIn && links.some((l) => l.q.get("mode") === "logout" || l.q.has("logout")), kind: "closed", closed: digits(own) ? { what, id: own } : { what } };
  }
  if (here?.script === "viewtopic") return { ...base, kind: "other" };
  if (here?.script === "viewforum" && topics.length === 0 && boards.length === 0) {
    if (!trail && !links.some((l) => l.script === "posting")) return { ...base, kind: "other" };
  }
  function rest() {
    const zone = zoneOf(root, () => false);
    return zone ? { zone } : {};
  }
  if (id !== undefined || (topics.length > 0 && here?.script !== "index")) {
    const facts = { ...base, kind: "board", topics, ...rest() };
    const way = plain(trail ?? trails[0] ?? []);
    facts.board = way.pop() ?? { id, name: links.find((l) => l.script === "viewforum" && l.q.get("f") === id && l.el.text !== "" && amount(l.el.text) === null)?.el.text ?? "" };
    if (id && facts.board.id !== id) facts.board = { id, name: "" };
    // A name without a link is the heading that the <title> says too.
    const doc = root.first("title")?.text ?? "";
    facts.board.name = nameOf(links, facts.board.id, facts.board.name || root.all("h1, h2").map((el) => el.text).find((x) => x !== "" && doc.includes(x) && !doc.startsWith(x)) || "");
    if (way.length > 0) facts.parents = way;
    if (boards.length > 0) facts.boards = boards.map((b) => ({ ...b, parentId: b.parentId ?? facts.board.id }));
    const site = siteNameOf(root, facts.board.name, facts);
    if (site) facts.siteName = site;
    return facts;
  }
  if (boards.length > 0) {
    const facts = { ...base, kind: "index", boards, ...rest() };
    const site = siteNameOf(root, "", facts);
    if (site) facts.siteName = site;
    return facts;
  }
  if (!signedIn && root.first(`input[name="viewonline"]`)) return { ...base, kind: "closed", closed: { what: "site" } };
  return { ...base, kind: "other" };
}

export default { id: "phpbb", detect, read };
export const id = "phpbb";
