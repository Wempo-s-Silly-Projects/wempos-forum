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

// Saved pages of vBulletin 3, 4 and 5/6, in any theme.
//
// It leans on what the software's own scripts and addresses need, not on how a
// theme looks: ids that end in the post's number (post_message_12, td_post_12,
// postmenu_12, postcount12, edit12), <a name="post12">, data-node-id in 5/6,
// thread_title_9 and f4/forum4/cat4 in lists, showthread.php?t=, member.php?u=.
// A post's part of the page is the biggest element with no other post in it,
// so it doesn't matter where a theme puts the date, the number or the writer.
//
// vBulletin is paid software: nobody ran it or read its code for this. Sources,
// all read 2026-12-31:
// - https://pypi.org/project/forum-dl/0.3.0/ (MIT), extractors/vbulletin.py: 5.x
// - https://github.com/JimWas/NeonArchive, vbulletin.py: 4.2
// - https://gist.github.com/Jackster/78bd56c4a0c5f810a55b08ed47f3e6ed: 4.x
// - https://github.com/buengese/scrapy-vbulletin, vbulletin_spider.py: 3.x
// - https://github.com/paulross/pprune-threads, thread_struct.py: 3.x, no tables, vBSEO
export const id = "vbulletin";

const NOWHERE = "http://saved.invalid/";
const IMAGE = /\.(?:jpe?g|png|gif|webp|bmp|jfif)$/i;

// ---- dates ----

const TIME = String.raw`(?<![\d:.])(?:[01]?\d|2[0-3])[:.][0-5]\d(?:[:.][0-5]\d)?(?![.:]?\d)(?:\s?[ap]\.?m\b\.?)?`;
const DAY = String.raw`(?<!\d)(?:\d{1,4}[-./]\d{1,2}[-./]\d{2,4}|\d{1,2}(?:st|nd|rd|th|\.|º|er)?\s(?:de\s)?\p{L}{3,12}\.?,?\s(?:de\s)?\d{4}|(?<!\p{L})\p{L}{3,12}\.?\s\d{1,2}(?:st|nd|rd|th|\.)?,?\s\d{4})(?!\d)`;
const NEAR = String.raw`(?<!\p{L})(?:today|yesterday|heute|gestern|hoy|ayer|aujourd['’]hui|hier|vandaag|gisteren|oggi|ieri|hoje|ontem|i\s?dag|i\s?g[åaå]r|dzisiaj|dziś|wczoraj|сегодня|вчера|bugün|dün)`;
const AGO = String.raw`(?<!\d)\d{1,2}\s\p{L}{1,12}(?:,?\s\d{1,2}\s\p{L}{1,12})?\s(?:ago|geleden|fa)\b|(?<!\p{L})(?:vor|hace|il y a|há)\s\d{1,2}\s\p{L}{1,12}`;
const GAP = String.raw`[\s,]{0,3}(?:-\s)?(?:\p{L}{1,3}\s){0,2}`;
const WHEN = new RegExp(`(?:${DAY}|${NEAR})${GAP}${TIME}|${AGO}`, "iu");
/** Where only a date can stand, any word will do: "Eilen, 15:04". */
const WHEN_SURE = new RegExp(`(?:${DAY}|(?<!\\p{L})\\p{L}{2,12})${GAP}${TIME}|${AGO}|${DAY}`, "iu");
const CLOCK = new RegExp(`^\\W*${TIME}$`, "iu");
const JOINED = new RegExp(`(?:${DAY}|(?<!\\p{L})\\p{L}{3,12}\\.?\\s\\d{4}|\\d{1,2}[./-]\\d{4})$`, "iu");
const JOIN_WORDS = /join|regist|dabei|mitglied seit|ingreso|miembro desde|inscri|lid sinds|iscri|medlem|dołączy|регистрац|katılma/i;
/** Before the date in "Last edited by Kim; 01-02-2008 at 03:05 PM" stands a ";", in German a "(". */
const NOTE = /\p{L}{2}.*[;(]\s?$/u;

const flat = (s) => s.replace(/\s+/g, " ").trim();
const dateIn = (text, sure = false) => (sure ? WHEN_SURE : WHEN).exec(text)?.[0] ?? null;

// ---- numbers ----

const NUMBER = /\d{1,3}(?:[.,\u00a0\u202f']\d{3})+(?!\d)|\d+/g;
const numbers = (text) => (text.match(NUMBER) ?? []).map((n) => Number(n.replace(/\D/g, "")));
const isNumber = (text) => /^[\d.,\u00a0\u202f']+$/.test(text) && /\d/.test(text);

// ---- addresses ----

/** What an address points at: { t, p, f, u, a, page, member, path }, numbers as strings.
 *  `tail`: a number at the end that may be a topic's or a part of a board's name. */
function place(url) {
  const at = { path: url.pathname };
  const q = (...names) => {
    for (const name of names) if (/^\d+$/.test(url.searchParams.get(name) ?? "")) return url.searchParams.get(name);
    return undefined;
  };
  at.page = q("page", "pagenumber");
  at.p = q("p", "postid") ?? /^#post(\d+)$/.exec(url.hash)?.[1];
  // showthread.php?12-title/page2, showthread.php/12-title/page2 and threads/12-title/page2
  const bare = /^\?(\d+)(?=[-/&]|$)[^&]*?(?:\/page(\d+))?(?=&|$)/.exec(url.search);
  if (bare?.[2]) at.page = bare[2];
  const parts = url.pathname.split("/").filter(Boolean);
  const paged = /^page-?(\d+)(?:\.html)?$/.exec(parts.at(-1) ?? "") ?? /^index(\d+)\.html$/.exec(parts.at(-1) ?? "");
  if (paged) {
    at.page = paged[1];
    parts.pop();
  }
  const last = parts.at(-1) ?? "";
  const over = parts.at(-2) ?? "";
  const lead = /^\d+(?=-|\.html$|$)/.exec(last)?.[0];
  if (/^(?:showthread|printthread)\.php$/.test(last)) at.t = q("t", "threadid") ?? bare?.[1];
  else if (last === "forumdisplay.php") at.f = q("f", "forumid") ?? bare?.[1];
  else if (last === "member.php") Object.assign(at, { member: true, u: q("u", "userid") ?? bare?.[1] });
  else if (last === "attachment.php") at.a = q("attachmentid");
  else if (/\/filedata\/fetch$/.test(url.pathname)) at.a = q("id", "filedataid");
  else if (parts.includes("attachments")) at.a = /^\d+/.exec(last)?.[0];
  else if (/^members?(?:\.php)?$/.test(over)) Object.assign(at, { member: true, u: lead });
  else if (/\.php$/.test(last)) return at;
  else if (lead && /^(?:threads|showthread\.php)$/.test(over)) at.t = lead;
  else if (lead && /^(?:forums|forumdisplay\.php)$/.test(over)) at.f = lead;
  else {
    const lite = /^(t|f)-(\d+)(?:-p-(\d+))?\.html$/.exec(last || bare?.[0] || "");
    const post = /^(\d+)-post(\d+)\.html$/.exec(last) ?? /^post(\d+)\.html$/.exec(last);
    if (lite) Object.assign(at, { [lite[1]]: lite[2], page: lite[3] ?? "1" });
    else if (post) Object.assign(at, { p: post[1], number: post[2] });
    else if (/^f\d+$/.test(last)) at.f = last.slice(1);
    else {
      const end = /-t?(\d+)(?:\.html)?$/.exec(last)?.[1];
      if (end && /^f\d+$/.test(over)) at.t = end;
      else if (/^\d+-/.test(last)) at.t = lead;
      else if (end && last.endsWith(".html")) at.t = end;
      else if (end) at.tail = end;
    }
  }
  return at;
}

// ---- the page ----

const BACKSTAGE = /^(?:script|style|select|noscript|template)$/;
const MENU = (el) => el.hasClass("vbmenu_popup", "popupbody", "memberaction_body") || /^postmenu_\d+_menu$/.test(el.id);

/** The elements below `top` in page order, without the ones in `skip` and what is in them. */
function* below(top, skip) {
  const stack = [...top.elements].reverse();
  while (stack.length > 0) {
    const el = stack.pop();
    if (skip.has(el) || BACKSTAGE.test(el.name)) continue;
    yield el;
    for (let i = el.kids.length - 1; i >= 0; i -= 1) if (typeof el.kids[i] !== "string") stack.push(el.kids[i]);
  }
}
/** What `top` says without `skip`, every element's words apart from the next one's. Stops when it gets long. */
function words(top, skip, most = 400) {
  let out = "";
  const stack = [top];
  while (stack.length > 0 && out.length <= most) {
    const node = stack.pop();
    if (typeof node === "string") out += node;
    else if (!skip.has(node) && !BACKSTAGE.test(node.name)) {
      out += " ";
      stack.push(" ");
      for (let i = node.kids.length - 1; i >= 0; i -= 1) stack.push(node.kids[i]);
    }
  }
  return flat(out);
}
const NONE = new Set();
/** Is an element one of these, or inside one? */
const within = (els) => { const set = new Set(els); return (el) => set.size > 0 && el.closest((up) => set.has(up)) !== null; };

class Saved {
  constructor(page) {
    this.root = page.tree;
    this.known = page.url !== "";
    const own = this.known ? page.url : NOWHERE;
    this.base = own;
    const base = this.root.first("base[href]")?.attr("href");
    if (base && URL.canParse(base, own)) this.base = new URL(base, own).href;
    this.url = URL.canParse(own) ? new URL(own) : new URL(NOWHERE);
    this.at = this.known ? place(this.url) : {};
    this.places = new Map();
    this.ids = new Map();
    for (const el of this.root.walk()) if (el.id && !this.ids.has(el.id)) this.ids.set(el.id, el);
    this.links = this.root.all("a[href]");
    this.scripts = this.root.all("script").map((el) => el.kids.join("")).join("\n");
  }

  resolve(href) { return URL.canParse(href, this.base) ? new URL(href, this.base) : null; }

  /** What a link points at, {} when it is no address. */
  to(link) {
    const href = link.attr("href").trim();
    if (!this.places.has(href)) {
      const url = /^(?:javascript|mailto|data):/i.test(href) || href === "" || href === "#" ? null : this.resolve(href);
      this.places.set(href, url && /^https?:$/.test(url.protocol) ? place(url) : {});
    }
    return this.places.get(href);
  }

  /** The address as it can be opened, or as it stood when the page's own isn't known. */
  open(href) {
    const url = this.resolve(href);
    return !url || url.href.startsWith(NOWHERE) ? href : url.href;
  }

  /** The number behind `name` in the page's scripts: pageData.channelid in 5/6. */
  said(name) { return new RegExp(`["']?\\b${name}["']?\\s*[:=]\\s*["']?(\\d+)["']?`).exec(this.scripts)?.[1]; }
}

/** The biggest element around each id's marks that holds no other id's mark. */
function shells(marks) {
  const owner = new Map();
  for (const [key, els] of marks) {
    for (const el of els) {
      for (let up = el; up; up = up.up) {
        const has = owner.get(up);
        if (has === key || has === MANY) { if (has === MANY) break; continue; }
        owner.set(up, has === undefined ? key : MANY);
      }
    }
  }
  const out = new Map();
  for (const [key, els] of marks) {
    let top = els[0];
    while (top.up && owner.get(top.up) === key && marks.size > 1) top = top.up;
    // One post alone: only as far as its own marks reach.
    if (marks.size === 1) while (top.up?.up && !els.every((el) => top.contains(el))) top = top.up;
    out.set(key, top);
  }
  return out;
}
const MANY = Symbol("many");

function signedIn(saved, posts) {
  const token = /\bSECURITYTOKEN["']?\s*=\s*["']([^"']*)["']/i.exec(saved.scripts) ?? /["']securitytoken["']\s*:\s*["']([^"']*)["']/i.exec(saved.scripts);
  if (token?.[1] === "guest") return false;
  if (/^\d+-\w+$/.test(token?.[1] ?? "")) return true;
  const inPost = within(posts);
  const outside = (el) => !inPost(el);
  if (saved.links.some((a) => /do=logout|\/auth\/logout/.test(a.attr("href")) && outside(a))) return true;
  const user = /\bLOGGEDIN\s*=\s*(\d+)/.exec(saved.scripts)?.[1] ?? /["']userid["']\s*:\s*["']?(\d+)/.exec(saved.scripts)?.[1];
  if (user !== undefined) return user !== "0";
  if (saved.root.first('input[name="vb_login_username"]')) return false;
  if (saved.links.some((a) => /\/register(?:\.php)?(?:[?#]|$)/.test(`/${a.attr("href")}`) && outside(a))) return false;
  // Archive and print pages never say. Unknown counts as private.
  return true;
}

function zoneOf(saved) {
  let best;
  for (const el of saved.root.walk()) {
    if (!el.is("div", "td", "p", "span", "li", "footer") || BACKSTAGE.test(el.name)) continue;
    if (!el.kids.some((kid) => typeof kid === "string" && /\b(?:GMT|UTC|WEZ|MEZ|WET|CET)\b/.test(kid))) continue;
    const text = words(el, NONE);
    if (text.length < 200) best = text;
  }
  return best;
}

// ---- the pager ----

function pager(saved, rows) {
  const { root, at } = saved;
  const inRow = within(rows);
  const total = root.first("[data-totalpages]");
  if (total) return { page: Number(total.first("input[value]")?.attr("value")) || Number(at.page ?? 1), pages: Number(total.attr("data-totalpages")) || 1 };
  const boxes = root.all('.pagenav, #pagination_top, .pagination_top, #pagenumbers, #pagination_bottom, .pagination');
  for (const a of root.all('a[name="PageNav"], a[rel="next"], a[rel="prev"]')) {
    const box = a.closest("table, form, ul") ?? a.closest("div");
    if (box && box.up) boxes.push(box);
  }
  for (const box of boxes) {
    if (inRow(box)) continue;
    let page = null;
    let pages = null;
    let count;
    for (const el of [box, ...box.walk()]) {
      const tip = numbers(el.attr("title"));
      if (tip.length === 3 && tip[0] <= tip[1] && tip[1] <= tip[2] && !/[/?=]/.test(el.attr("title"))) count = tip[2];
      if (page !== null || !el.is("td", "span", "a", "div", "li", "b", "p")) continue;
      const text = words(el, NONE, 60);
      const label = /^\D{1,20}(\d+)\D{1,10}(\d[\d.,]*)$/.exec(text);
      if (label && Number(label[1]) <= numbers(label[2])[0]) [page, pages] = [Number(label[1]), numbers(label[2])[0]];
    }
    if (page === null) {
      const links = box.all("a[href]").filter((a) => /^\d+$/.test(a.text));
      const here = [...box.walk()].find((el) => el.is("b", "strong", "span") && /^\d+$/.test(el.text) && !el.closest("a[href]"));
      if (links.length === 0) continue;
      page = Number(here?.text ?? at.page ?? 1);
      pages = Math.max(page, ...links.map((a) => Number(a.text)));
    }
    return { page, pages, count };
  }
  const page = Number(at.page ?? 1);
  return page > 1 ? { page } : { page, pages: 1 };
}

// ---- where the page stands ----

const isHome = (at) => /(?:^|\/)(?:index|forum|portal|home|content|cmps_index)\.php$/.test(at.path ?? "") || /^\/(?:forum\/?)?$/.test(at.path ?? "");

/** The links that tell the way to this page: home > category > board > topic. */
function trail(saved, before, title) {
  for (const el of saved.root.walk()) {
    if (!/crumb|navbit/i.test(`${el.id} ${el.attr("class")}`)) continue;
    const box = el.is("li", "span", "a") ? el.up : el;
    if (box.first("a[href]")) return box.all("a[href]");
  }
  const spans = saved.root.all("span.navbar").flatMap((el) => el.all("a[href]"));
  if (spans.length > 0) return spans;
  // Other names: the links to boards that share a small box with the page's title.
  for (const a of saved.links) {
    if (before && !before(a)) break;
    if (saved.to(a).f === undefined) continue;
    let box = a.up;
    for (let i = 0; i < 8 && box?.up; i += 1, box = box.up) {
      if (box.all("a[href]").length > 12) break;
      if (title && words(box, NONE, 2000).includes(title)) return box.all("a[href]");
    }
  }
  return null;
}

/** Boards in the jump list: name -> number. Two of one name are no help. */
function jumpList(saved) {
  const byName = new Map();
  let own;
  for (const option of saved.root.all('select[name="f"] option, select[name="forumid"] option')) {
    if (!/^\d+$/.test(option.attr("value"))) continue;
    const name = option.text.replace(/^[-\s]+/, "");
    byName.set(name, byName.has(name) ? null : option.attr("value"));
    if (option.attrs.selected !== undefined) own = option.attr("value");
  }
  return { byName, own };
}

function crumbsOf(saved, links, title, jump) {
  const out = [];
  (links ?? []).forEach((a, i) => {
    const to = saved.to(a);
    const name = a.text;
    if (name === "" || to.path === undefined || to.t !== undefined && to.f === undefined || to.p !== undefined) return;
    if (to.f === undefined && (i === 0 || isHome(to) || name === title || /\.php$/.test(to.path))) return;
    const number = to.f ?? jump.byName.get(name) ?? undefined;
    out.push({ ...(number ? { id: number } : {}), name, url: saved.open(a.attr("href")) });
  });
  return out;
}
const bare = ({ id: number, name, url }) => (number ? { id: number, name } : { name, url });

function siteOf(saved, links) {
  const named = saved.root.first('meta[property="og:site_name"]')?.attr("content");
  if (named) return named;
  const title = pageTitle(saved);
  const home = links?.find((a, i) => a.text !== "" && saved.to(a).f === undefined && (i < 2 || isHome(saved.to(a))))?.text;
  if (home && title.includes(home)) return home;
  return undefined;
}
const pageTitle = (saved) => flat(saved.root.first("title")?.kids.join("") ?? "");

/** The title as some element of the page also says it, so that " - Page 2 - Site" comes off for sure. */
function titleOf(saved, site, hides, page) {
  const said = new Set();
  for (const el of saved.root.walk()) if (el.is("h1", "h2", "h3", "strong", "b", "a", "span") && !hides(el)) said.add(el.text);
  const pieces = pageTitle(saved).slice(0, 2000).replace(/ \[Archive\]/, "").split(" - ");
  const tries = [];
  for (let n = pieces.length; n > 0; n -= 1) tries.push(pieces.slice(0, n).join(" - "));
  for (let n = 1; n < pieces.length; n += 1) tries.push(pieces.slice(n).join(" - "));
  const hit = tries.find((text) => text !== "" && text !== site && said.has(text));
  if (hit) return hit;
  const head = saved.root.first("#pagetitle .threadtitle, h1.main-title, h1.js-main-title, .navbar strong")?.text;
  if (head) return head;
  // 3.x always puts the site's name last.
  const three = !saved.root.first("#vbulletin_html, #vb-page-body") && pieces.length > 1;
  const text = (three ? pieces.slice(0, -1) : pieces).join(" - ");
  return text.replace(new RegExp(` - \\p{L}{1,12} ${page}$`, "u"), "") || undefined;
}

// ---- posts ----

const POST_ID = /^(?:post_message_|td_post_|post_|post|edit|postcount|postmenu_)(\d+)$/;

function postMarks(saved) {
  const marks = new Map();
  const note = (number, el) => marks.set(number, [...(marks.get(number) ?? []), el]);
  const walk = [...saved.root.walk()];
  const bodies = walk.filter((el) => /^post_message_\d+$/.test(el.id) || el.hasClass("js-post__content-text"));
  const inBody = new Set();
  // A message can hold anything, also things that look like marks.
  for (const body of bodies) for (const el of body.walk()) inBody.add(el);
  for (const el of walk) {
    if (inBody.has(el)) continue;
    const number = POST_ID.exec(el.id)?.[1] ?? (el.is("a") ? /^post(\d+)$/.exec(el.attr("name"))?.[1] : undefined)
      ?? (/^\d+$/.test(el.attr("data-node-id")) && (el.hasClass("b-post", "js-post") || el.attrs["data-node-publishdate"] !== undefined) ? el.attr("data-node-id") : undefined);
    if (number) note(number, el);
  }
  return marks;
}

const SIGNATURE = ".signature, .signaturecontainer, .post-signature, .b-post__signature, .js-post__signature";
const EXTRAS = '.lastedited, .attachments, .b-post__attachments, .js-post__attachments, ins, .adsbygoogle, [id^="div-gpt-ad"], [id^="post_thanks_box"], [id^="collapseobj_post_thanks"]';

/** Things in a message that are no part of it. */
function dropsIn(body) {
  const drop = body.all(`${SIGNATURE}, ${EXTRAS}`);
  for (const el of body.elements) if (el.is("div") && /^_{10,}/.test(el.text)) drop.push(el);
  return drop.filter((el, i) => drop.indexOf(el) === i && !drop.some((other) => other !== el && other.contains(el)));
}

function bodyOf(saved, number, top, tidy) {
  let body = saved.ids.get(`post_message_${number}`) ?? null;
  body ??= [...below(top, tidy)].find((el) => el.hasClass("js-post__content-text") || el.attr("itemprop") === "text") ?? null;
  if (!body) {
    // 3.0 gives the message no id: it is the first plain box in its cell.
    const cell = saved.ids.get(`td_post_${number}`);
    if (cell) body = cell.elements.find((el) => el.is("div") && !el.hasClass("smallfont") && el.attr("align") === "" && !el.first("fieldset") && !/^_{10,}/.test(el.text)) ?? null;
  }
  if (!body) return null;
  const only = body.elements.length === 1 && body.kids.every((kid) => typeof kid !== "string" || kid.trim() === "") ? body.elements[0] : null;
  return only?.is("blockquote") ? only : body;
}

const plain = (el) => { // the first words in it, for a name with a "thread starter" mark behind it
  for (const kid of el.kids) {
    if (typeof kid === "string") { if (kid.trim()) return flat(kid); } else if (!BACKSTAGE.test(kid.name)) { const text = plain(kid); if (text) return text; }
  }
  return "";
};

function writer(saved, number, top, own, stub) {
  const linkIn = (el) => [el, ...el.walk()].find((a) => a.is("a") && a.attrs.href !== undefined && a.text !== "" && !a.hasClass("postuseravatar") && (saved.to(a).member || a.hasClass("bigusername", "username")));
  let box = own.find((el) => el.attrs["data-vbnamecard"] !== undefined && el.text !== "") ?? saved.ids.get(`postmenu_${number}`)
    ?? own.find((el) => el.hasClass("bigusername", "username_container") || (el.hasClass("username") && el.text !== ""))
    ?? own.find((el) => el.hasClass("author"));
  if (!box && stub) box = own.find((el) => el.is("strong"));
  let link = box ? linkIn(box) : null;
  if (!box && !stub) {
    link = own.find((el) => el.is("a") && el.text !== "" && saved.to(el).member);
    // No link and no mark: the first words that are neither a date nor a number.
    box = link ?? own.find((el) => el.elements.length === 0 && /\p{L}/u.test(el.text) && el.text.length < 60 && !el.is("dt", "dd", "h1", "h2") && !WHEN.test(flat(el.text)) && !CLOCK.test(flat(el.text)));
  }
  if (!box) return null;
  const name = link ? link.text : plain(box);
  if (name === "") return null;
  if (!link) return stub ? { name } : { name, guest: true };
  const menu = saved.ids.get(`postmenu_${number}_menu`);
  // members/7-fan.html is member 7 called "fan", or somebody called "7 Fan".
  const inLink = saved.to(link).u;
  const unsure = inLink && /\/members?\/.*\.html$/.test(saved.to(link).path) && new RegExp(`^\\W*${inLink}(?!\\d)`).test(name);
  const user = (unsure ? undefined : inLink) ?? (/^\d+$/.exec(link.attr("data-vbnamecard"))?.[0])
    ?? [...(menu?.all("a[href]") ?? []), ...top.all(".popupbody a[href], .memberaction_body a[href]")].map((a) => /do=(?:finduser|newpm)\b.*?[?&]u(?:serid)?=(\d+)/.exec(a.attr("href"))?.[1]).find(Boolean);
  return { ...(user ? { id: user } : {}), name };
}

function joinedOf(own) {
  for (const el of own) {
    if (!el.is("div", "dt", "li", "span", "p", "td")) continue;
    const text = words(el, NONE, 60);
    if (text.length > 60 || !JOIN_WORDS.test(text)) continue;
    const value = JOINED.exec(el.is("dt") ? el.beside()?.text ?? "" : text)?.[0];
    if (value) return { text: value };
  }
  return undefined;
}

const stamp = (time) => ({ ...(time.text ? { text: time.text } : {}), ...(time.attr("datetime") ? { iso: time.attr("datetime") } : {}) });

/** The "last edited" line, smallest element that says it. */
function noteOf(own) {
  let found;
  for (const el of own) {
    const known = el.hasClass("lastedited", "edit", "js-post-edited", "b-post__edited");
    if (!known && !el.is("div", "em", "i", "p", "span", "td")) continue;
    const text = words(el, NONE, 300);
    const m = text.length > 300 ? null : WHEN.exec(text);
    const time = known ? el.first("time") : null;
    if (time) return { el, at: stamp(time) };
    if (m && (known || NOTE.test(text.slice(0, m.index)))) found = { el, at: { text: m[0] } };
    if (known && found) return found;
  }
  return found;
}

function dateOf(own, top, number, skip) {
  const time = own.find((el) => el.is("time") && el.attr("itemprop") === "dateCreated") ?? own.find((el) => el.is("time"));
  if (time) return stamp(time);
  const anchor = own.find((el) => el.is("a") && el.attr("name") === `post${number}`);
  const sure = own.filter((el) => el.hasClass("postdate", "date"));
  for (let up = anchor?.up, i = 0; up && i < 3; up = up.up, i += 1) {
    if (words(up, skip, 90).length > 90) break;
    sure.push(up);
    if (up === top) break;
  }
  for (const el of sure) {
    const found = dateIn(words(el, skip));
    if (found) return { text: found };
  }
  for (const el of sure) {
    const found = dateIn(words(el, skip), true);
    if (found) return { text: found };
  }
  for (const el of own) {
    const text = words(el, skip, 90);
    const found = text.length > 90 ? null : dateIn(text);
    if (found) return { text: found };
  }
  return undefined;
}

function numberOf(saved, number, own) {
  const digits = (text) => { const m = /^#?\s*([\d.,]+)$/.exec(text); return m ? numbers(m[1])[0] : undefined; };
  const mark = saved.ids.get(`postcount${number}`);
  if (mark) return digits(mark.attr("name")) ?? digits(mark.text);
  for (const el of own) {
    if (el.hasClass("postcounter", "b-post__count", "js-show-post-link") || (el.is("a") && saved.to(el).p === number && /^#\s*\d/.test(el.text))) return digits(el.text);
  }
  return undefined;
}

function attachmentsIn(saved, els) {
  const found = new Map();
  for (const el of els) {
    if (!el.is("a", "img")) continue;
    const address = el.attr(el.is("a") ? "href" : "src");
    const url = address ? saved.resolve(address) : null;
    const number = url ? place(url).a : undefined;
    if (!number || (el.is("img") && found.has(number))) continue;
    const picture = el.is("img") ? el : el.first("img");
    const file = (text) => /(?:^|[:\t\n])[ \t]*([^:\t\n]*\.[a-z0-9]{2,5})(?=\s|$)/i.exec(text.replace(/\u00a0/g, " "))?.[1];
    const name = (el.is("a") && el.text) || file(picture?.attr("alt") ?? "") || file(picture?.attr("title") ?? "") || `file ${number}`;
    found.set(number, { id: number, name, url: saved.open(address), image: IMAGE.test(name) || !!picture });
  }
  return [...found.values()];
}

/** The posts a message quotes: the small arrow behind "Originally Posted by". */
function quotesIn(saved, body, lite) {
  const out = [];
  for (const a of body.all("a[href]")) {
    const number = saved.to(a).p;
    if (!number || !(a.first("img") || a.text === "" || a.closest(".bbcode_postedby"))) continue;
    if (a.closest('.bbcode_postedby, table, .panel, blockquote, [class*="quote"]') && !out.includes(number)) out.push(number);
  }
  if (lite) for (const el of body.all("div")) { const m = el.first("strong") && el.elements.length === 1 ? /\(\p{L}+ (\d+)\)$/u.exec(el.text) : null; if (m) out.push(m[1]); }
  return out;
}

const HIDDEN = /^(?:bbcode[-_]?hide|(?:hide|hidden)[-_]?(?:tag|content|text|post|box|bbcode))$/i;

const STAFF_ICON = /(?:trashcan(?:_small)?|post_deleted|moderated(?:_small)?)[\w-]*\.\w+$/i;
const STAFF_ONLY = /(?:^|\s)(?:postbit-?)?(?:is-)?(?:deleted|moderated|unapproved)(?:$|\s)/i;

function readPost(saved, number, top, others) {
  const inside = new Set(others);
  for (const el of top.walk()) if (MENU(el)) inside.add(el);
  const body = bodyOf(saved, number, top, inside);
  const skip = new Set(inside);
  if (body) skip.add(body);
  const first = [...below(top, skip)];
  // An avatar's or a signature's words are nobody's date or name.
  for (const el of first) if (el.matches(SIGNATURE) || (el.is("div") && /^_{10,}/.test(words(el, NONE, 40)))) skip.add(el);
  const note = noteOf([...below(top, skip)]);
  if (note) skip.add(note.el);
  const own = [top, ...below(top, skip)];

  const post = { id: number };
  const n = numberOf(saved, number, own);
  if (n !== undefined) post.number = n;
  const ignored = own.some((el) => /ignored/i.test(el.attr("class")) || (el.is("a") && /do=(?:ignorelist|editlist|addlist)|tab=ignore/.test(el.attr("href"))));
  const deleted = own.some((el) => /deleted/i.test(el.attr("class")) || (el.is("img") && /trashcan|post_deleted/.test(el.attr("src"))));
  const stub = !body && (ignored || deleted);
  const author = writer(saved, number, top, own, stub);
  if (author) {
    const joined = stub ? undefined : joinedOf(own);
    post.author = { ...author, ...(joined ? { joined } : {}) };
    const box = own.find((el) => el.text === author.name);
    if (box) skip.add(box);
  }
  const at = dateOf(own.filter((el) => !skip.has(el)), top, number, skip);
  if (at) post.at = at;
  const unix = [top, ...top.walk()].find((el) => el.attr("data-node-id") === number)?.attr("data-node-publishdate") ?? "";
  if (/^\d{9,10}$/.test(unix)) post.at = { ...post.at, unix: Number(unix) };
  if (stub) return Object.assign(post, ignored ? { ignored: true } : { deleted: true });
  if (note) post.edited = note.at;
  if (!body) return post;
  post.body = body;
  // Staff see posts that are deleted or wait for approval, words and all.
  if (own.some((el) => (el.is("img") ? STAFF_ICON.test(el.attr("src")) : el.is("div", "li", "table", "td") && STAFF_ONLY.test(el.attr("class"))))) post.hidden = true;
  const drop = dropsIn(body);
  if (drop.length) post.drop = drop;
  const attachments = attachmentsIn(saved, [...first, ...body.walk()]);
  if (attachments.length) post.attachments = attachments;
  const quotes = quotesIn(saved, body);
  if (quotes.length) post.quotes = quotes;
  const hidden = body.all((el) => el.classes.some((name) => HIDDEN.test(name)));
  if (hidden.length) post.memberOnly = hidden;
  return post;
}

// ---- lists of topics ----

const TOPIC_ID = /^(?:td_threadtitle_|td_threadstatusicon_|thread_statusicon_|thread_title_|thread_)(\d+)$/;

function topicRows(saved) {
  const rows = new Map();
  for (const el of saved.root.walk()) {
    const mark = TOPIC_ID.exec(el.id);
    const node = el.hasClass("topic-item", "js-topic-item") && /^\d+$/.test(el.attr("data-node-id")) ? el.attr("data-node-id") : null;
    if (!mark && !node) continue;
    const row = node ? el : el.closest("tr, li, .threadbit") ?? el.up;
    const has = rows.get(row) ?? {};
    if (node) has.own = node;
    else if (el.id.startsWith("thread_title_")) has.linked = mark[1];
    else has.own ??= mark[1];
    rows.set(row, has);
  }
  return rows;
}

function readTopic(saved, row, { own, linked }) {
  const links = row.all("a[href]");
  const title = (linked && links.find((a) => a.id === `thread_title_${linked}`)) ?? links.find((a) => a.hasClass("topic-title", "js-topic-title", "title"))
    ?? links.find((a) => saved.to(a).t !== undefined && a.text !== "" && !isNumber(a.text) && !/goto=/.test(a.attr("href")));
  if (!title) return null;
  const icons = row.all("img").map((img) => img.attr("src").split("/").pop());
  const has = (word) => icons.some((src) => word.test(src)) || row.classes.some((name) => word.test(name));
  const target = saved.to(title).t ?? saved.to(title).tail ?? linked;
  const number = own ?? linked;
  const topic = { id: number, title: title.text };
  if (icons.some((src) => STAFF_ICON.test(src)) || [row, ...row.elements].some((el) => STAFF_ONLY.test(el.attr("class")))) topic.hidden = true;
  if (icons.some((src) => /moved/.test(src)) || row.hasClass("moved", "redirect") || (own && linked && own !== linked)) return { ...topic, movedTo: linked && linked !== own ? linked : target };
  if (icons.some((src) => /^sticky/.test(src)) || row.hasClass("sticky") || row.closest("#stickies")) topic.pinned = true;
  if (has(/^thread.*_lock|^(?:lock|locked|closed)$/)) topic.locked = true;
  const counts = [links.find((a) => /do=whoposted/.test(a.attr("href")))?.text, row.first(".posts-count")?.text, row.first(".threadstats li")?.text,
    row.all("td[title]").map((td) => td.attr("title")).find((text) => /^\D+\d[\d.,]*\D+\d[\d.,]*$/.test(text)), row.elements.filter((td) => td.is("td") && isNumber(td.text)).at(-2)?.text];
  const replies = counts.map((text) => numbers(text ?? "")[0]).find((n) => n !== undefined);
  if (replies !== undefined) topic.postCount = replies + 1;
  const starter = row.first(".threadmeta a.username, .topic-info a") ?? row.all(".author a[href]").find((a) => saved.to(a).member) ?? row.all("[onclick]").find((el) => /member/.test(el.attr("onclick")) && el.text !== "");
  if (starter) {
    const user = starter.attrs.href === undefined ? /[?&]u=(\d+)/.exec(starter.attr("onclick"))?.[1] : saved.to(starter).u;
    topic.author = { ...(user ? { id: user } : {}), name: starter.text };
  } else {
    const line = saved.ids.get(`td_threadtitle_${number}`)?.elements.filter((el) => el.is("div")).at(-1);
    if (line?.hasClass("smallfont") && line.text !== "") topic.author = { name: line.text };
  }
  const last = links.map((a) => saved.to(a).p).filter(Boolean).at(-1);
  if (last) topic.lastPostId = last;
  return topic;
}

// ---- lists of boards ----

const BOARD_ID = /^(?:(f|forum|cat)|(collapseobj_forumbit_)|(forum_statusicon_))(\d+)$/;

function readBoards(saved, under, notHere) {
  const found = new Map();
  const spots = new Map(); // element -> the board it belongs to
  const byLink = new Set();
  const label = (el, number) => el.all("a[href]").find((a) => { const to = saved.to(a); return a.text !== "" && (to.f === number || (to.f === undefined && to.t === undefined && to.p === undefined && !to.member && to.path !== undefined)); });
  const add = (number, a, parentId, more = {}) => {
    if (!a || found.has(number)) return;
    byLink.add(a);
    found.set(number, { id: number, name: a.text, ...(parentId ? { parentId } : {}), ...more });
  };
  let head; // 5/6 and 3.x put a category's rows after it, not in it
  const icons = [];
  for (const el of saved.root.walk()) {
    const m = BOARD_ID.exec(el.id);
    if (!m || notHere(el)) continue;
    const number = m[4];
    if (m[3]) { icons.push([number, el]); continue; }
    if (m[2]) {
      const box = el.beside(-1);
      if (box) add(number, label(box, number), under);
      spots.set(el, number);
      continue;
    }
    if (m[1] === "f" && !el.is("td", "li", "div", "tr")) continue;
    let up;
    for (let at = el.up; at && !up; at = at.up) up = spots.get(at);
    if (el.hasClass("category-header")) head = number;
    else if (!up && el.hasClass("forum-item")) up = head;
    const row = el.closest("tr") ?? el;
    const counts = [row.first(".topics-count")?.text, row.first(".posts-count")?.text];
    if (counts[0] === undefined) counts.splice(0, 2, ...(el.first(".forumstats, .forumstats_2")?.all("li").map((li) => li.text) ?? row.elements.filter((td) => td.is("td") && isNumber(td.text)).slice(-2).map((td) => td.text)));
    const [topics, posts] = m[1] === "cat" || el.hasClass("subforum-item", "category-header") ? [] : counts.map((text) => numbers(text ?? "")[0]);
    spots.set(el, number);
    add(number, label(el, number), up ?? under, {
      ...(topics === undefined || posts === undefined ? {} : { topicCount: topics, postCount: posts }),
      ...(row.all("img").some((img) => /forum_link/.test(img.attr("src"))) ? { link: true } : {}),
    });
  }
  // A small icon with the board's number, its link beside it: the boards below a board.
  for (const [number, el] of icons) {
    let up;
    for (let at = el.up; at && !up; at = at.up) up = spots.get(at);
    const a = el.beside();
    if (a?.is("a") && a.text !== "") add(number, a, up ?? under);
  }
  // A theme that dropped the ids still has the addresses.
  for (const a of saved.links) {
    const { f } = saved.to(a);
    if (f === undefined || f === under || a.text === "" || found.has(f) || notHere(a) || /[?&]do=/.test(a.attr("href"))) continue;
    add(f, a, under);
  }
  return [...found.values()];
}

// ---- plain pages: archive and print ----

function readArchive(saved) {
  const nav = saved.root.first("#navbar");
  const links = nav?.all("a[href]") ?? [];
  const boards = links.filter((a) => saved.to(a).f !== undefined).map((a) => ({ id: saved.to(a).f, name: a.text }));
  const site = links[0]?.text;
  const title = flat(saved.root.first(".largefont a")?.text ?? "");
  const facts = { engine: id, signedIn: signedIn(saved, []), ...(site ? { siteName: site } : {}) };
  if (saved.at.t !== undefined || saved.root.first(".post .posttext")) {
    const { page, pages } = pager(saved, []);
    const number = saved.at.t ?? saved.root.all(".largefont a[href]").map((a) => saved.to(a).t)[0];
    const posts = saved.root.all(".post").filter((el) => el.first(".posttext")).map((el, i) => litePost(saved, el.first(".username"), el.first(".date"), el.first(".posttext"), page === 1 ? i + 1 : undefined));
    return { ...facts, kind: "topic", topic: { ...(number ? { id: number } : {}), title, page, ...(pages ? { pages } : {}) }, ...home(boards), posts };
  }
  const topics = [];
  const below = [];
  for (const li of saved.root.all("#content li")) {
    const a = li.elements.find((el) => el.is("a"));
    if (!a) continue;
    const to = saved.to(a);
    if (to.t !== undefined) {
      const replies = numbers(li.elements.find((el) => el.is("i"))?.text ?? "")[0];
      topics.push({ id: to.t, title: a.text, ...(replies === undefined ? {} : { postCount: replies + 1 }) });
    } else if (to.f !== undefined) {
      const up = li.up?.closest("li")?.elements.find((el) => el.is("a"));
      const parentId = up ? saved.to(up).f : saved.at.f;
      below.push({ id: to.f, name: a.text, ...(parentId ? { parentId } : {}) });
    }
  }
  if (saved.at.f === undefined) return { ...facts, kind: below.length ? "index" : "other", ...(below.length ? { boards: below } : {}) };
  return { ...facts, kind: "board", board: { id: saved.at.f, name: title }, ...(boards.length ? { parents: boards } : {}), topics, boards: below };
}
const home = (boards) => (boards.length === 0 ? {} : { board: boards.at(-1), ...(boards.length > 1 ? { parents: boards.slice(0, -1) } : {}) });

function litePost(saved, name, date, body, number) {
  const at = date ? dateIn(flat(date.text), true) : null;
  const drop = dropsIn(body);
  const quotes = quotesIn(saved, body, true);
  return { ...(number ? { number } : {}), ...(name?.text ? { author: { name: name.text } } : {}), ...(at ? { at: { text: at } } : {}), body, ...(drop.length ? { drop } : {}), ...(quotes.length ? { quotes } : {}) };
}

function readPrint(saved) {
  const cells = saved.root.all("td.page");
  const list = cells.length > 0 ? cells.map((cell) => {
    const [name, date] = cell.first("table")?.all("td") ?? [];
    return [name, date, cell.elements.filter((el) => el.is("div")).at(-1)];
  }) : saved.root.all("#postlist li, .postlist li").filter((li) => li.first(".username")).map((li) => [li.first(".username"), li.first(".datetime, .date"), li.first(".content blockquote") ?? li.first(".content")]);
  const inPost = (el) => el.closest("td.page, #postlist") !== null;
  const { page, pages, count } = pager(saved, []);
  const per = Number(/[?&]pp=(\d+)/.exec(saved.url.search)?.[1] ?? 0);
  const boards = saved.links.filter((a) => saved.to(a).f !== undefined && !inPost(a)).map((a) => ({ id: saved.to(a).f, name: a.text }));
  const link = saved.links.find((a) => saved.to(a).t !== undefined && a.text !== "" && !inPost(a) && !/printthread/.test(a.attr("href")));
  let way = boards;
  if (boards.length === 0 && link) { // rewritten addresses: the link before the topic's is its board
    const before = saved.links.slice(0, saved.links.indexOf(link)).filter((a) => a.text !== "" && !inPost(a) && saved.to(a).path !== undefined);
    if (cells.length > 0 && before.length > 1) way = before.slice(1).map((a) => ({ name: a.text, url: saved.open(a.attr("href")) }));
  }
  const number = saved.at.t ?? (link ? saved.to(link).t : undefined);
  const site = saved.links.find((a) => a.text !== "" && !inPost(a) && isHome(saved.to(a)))?.text;
  return {
    engine: id, kind: "topic", signedIn: signedIn(saved, []), ...(site ? { siteName: site } : {}), ...(zoneOf(saved) ? { zone: zoneOf(saved) } : {}),
    topic: { ...(number ? { id: number } : {}), ...(link ? { title: link.text } : {}), page, ...(pages ? { pages } : {}), ...(count ? { postCount: count } : {}) },
    ...home(way),
    posts: list.filter(([, , body]) => body).map(([name, date, body], i) => litePost(saved, name, date, body, page === 1 ? i + 1 : per ? (page - 1) * per + i + 1 : undefined)),
  };
}

// ---- everything else ----

const CLOSED_WORDS = /^\W*(?:closed(?: thread)?|(?:thema )?geschlossen|tema cerrado|discussion fermée|gesloten(?: topic)?|discussione chiusa)$/i;

/** A page in place of the one asked for: "you may not", a password, or "no such thread". */
function wallOf(saved) {
  const { root } = saved;
  // Its log-in form remembers the address that was asked for.
  const asked = root.first('input[name="url"][value]')?.attr("value");
  const at = saved.known || !asked || !saved.resolve(asked) ? saved.at : place(saved.resolve(asked));
  const what = at.t !== undefined || at.p !== undefined ? "topic" : at.f !== undefined ? "board" : "site";
  const number = at.t ?? at.f;
  const closed = { what, ...(number ? { id: number } : {}) };
  const word = root.first('input[name="newforumpwd"]');
  if (word) {
    const f = at.f ?? /[?&]f=(\d+)/.exec(word.closest("form")?.attr("action") ?? "")?.[1];
    return { what: "board", ...(f ? { id: f } : {}) };
  }
  const box = root.first(".standard_error, .panelsurface");
  if (box) {
    if (!box.first('input[name="vb_login_username"]') && box.all("ol li").length < 2) return null;
  } else if (root.all('input[name="vb_login_username"]').length < 2 && !root.first('form[action*="auth/login"] input[type="password"]')) return null;
  // A rewritten address says nothing about topic or board, but a board's ends in "/".
  if (what === "site" && at.path === undefined) return {};
  if (what === "site" && !isHome(at)) closed.what = /\/$/.test(at.path) || !/\.html$/.test(at.path) ? "board" : "topic";
  return closed;
}

function pollOf(saved, isPost) {
  const spot = saved.root.all('form[action*="poll.php"], a[name^="poll"], a[href*="poll.php?do=showresults"], .poll-question').find((el) => !isPost(el));
  if (!spot) return undefined;
  if (spot.hasClass("poll-question")) return spot.text;
  const head = (spot.is("form") ? spot : spot.closest("table") ?? spot.up).first(".tcat, .blockhead, h2, h3, h4") ?? spot.closest(".tcat");
  if (!head) return undefined;
  const text = flat(head.kids.filter((kid) => typeof kid === "string" || !/float/.test(kid.attr("style"))).map((kid) => (typeof kid === "string" ? kid : kid.text)).join(" "));
  // The label is the software's, the question is the member's: "Poll: Which one?"
  const label = head.is("td") && spot.is("form") ? null : /^[^:?]{3,40}\s?:\s/.exec(text);
  return (label ? text.slice(label[0].length) : text) || undefined;
}

export function detect(page) {
  const { tree } = page;
  if (/^vBulletin/i.test(tree.first('meta[name="generator"]')?.attr("content") ?? "")) return 1;
  let score = 0;
  if (tree.first('[id^="post_message_"], [id^="td_post_"], [id^="td_threadtitle_"], #vbulletin_html, #vb-page-body, [id^="collapseobj_forumbit_"]')) score += 0.6;
  if (tree.first('script[src*="vbulletin"], link[href*="vbulletin"], [class*="vbmenu_"], input[name="vb_login_username"]')) score += 0.4;
  if (tree.all("script").some((el) => /\bvbmenu_register\(|\bSECURITYTOKEN\b|\bvBulletin\b/.test(el.kids.join("")))) score += 0.3;
  if (/archive\/index\.php/.test(page.url) || tree.first(".pagebody #navbar, .posttop .username")) score += 0.3;
  const foot = tree.all('#copyright, #footer_copyright, div[align="center"]').some((el) => el.text.length < 400 && /vBulletin®?/.test(el.text));
  if (foot) score += 0.5;
  return Math.min(1, Number(score.toFixed(2)));
}

export function read(page) {
  const saved = new Saved(page);
  const { root, at } = saved;
  if (/\/archive\/index\.php/.test(saved.url.pathname) || root.first(".posttop .username") || (root.first(".pagebody #navbar") && root.first(".largefont, #content"))) return readArchive(saved);
  // (4.x numbers printed posts 1, 2, 3: those are no ids.)
  if (/\/printthread\.php$/.test(saved.url.pathname) || root.first("#postlist .header .datetime") || root.all("td.page").some((td) => td.first('td[style*="14pt"]'))) return readPrint(saved);

  const tops = shells(postMarks(saved));
  const postEls = [...tops.values()];
  const rows = topicRows(saved);
  const rowEls = [...rows.keys()];
  const isPost = within(postEls);
  const isRow = within(rowEls);
  const facts = { engine: id, kind: "other", signedIn: signedIn(saved, postEls) };
  const zone = zoneOf(saved);
  if (zone) facts.zone = zone;

  const nav = pager(saved, [...rowEls, ...postEls]);
  let links = trail(saved, null, "");
  let site = siteOf(saved, links);
  const title = titleOf(saved, site, (el) => isPost(el) || isRow(el), nav.page);
  if (!links) {
    links = trail(saved, (a) => !isPost(a) && !isRow(a) && !a.closest((el) => BOARD_ID.test(el.id)), title);
    site = siteOf(saved, links);
  }
  if (site) facts.siteName = site;
  const jump = jumpList(saved);
  const way = crumbsOf(saved, links, title, jump);
  const tool = (word) => saved.links.concat(root.all("form[action]")).map((el) => el.attr("href") || el.attr("action")).map((href) => word.exec(href)?.[1]).find(Boolean);

  if (tops.size > 0 && rows.size === 0) {
    facts.kind = "topic";
    const tooled = tool(/(?:printthread|sendmessage|subscription|threadrate|showthread)\.php\?(?:[^#]*&)?(?:do=\w+&)?t=(\d+)(?=$|&goto=next|&pp=|&page=\d+$)(?<!showthread\.php\?t=\d+)/)
      ?? root.first('input[name="nodeid"][value]')?.attr("value") ?? (root.first("[data-node-id]") ? saved.said("nodeid") : undefined)
      ?? root.first('input[name="threadid"][value], input[name="t"][value]')?.attr("value");
    // showpost.php: one post of a topic, not a topic of one post.
    const single = /\/showpost\.php$/.test(saved.url.pathname) || (postEls.length === 1 && (at.number !== undefined || (!tooled && !saved.known && way.length === 0)));
    const number = single ? undefined : tooled ?? at.t ?? place(saved.resolve(root.first('link[rel="canonical"]')?.attr("href") ?? "") ?? saved.url).t;
    const poll = pollOf(saved, isPost);
    const locked = root.all('img[src*="threadclosed"]').length > 0 || root.all('a[href*="newreply"], [class*="button"]').some((el) => !isPost(el) && CLOSED_WORDS.test(el.text));
    const topic = { ...(number ? { id: number } : {}), ...(title ? { title } : {}) };
    if (!single) Object.assign(topic, { page: nav.page, ...(nav.pages ? { pages: nav.pages } : {}), ...(nav.count ? { postCount: nav.count } : {}) });
    if (locked) topic.locked = true;
    if (poll) topic.poll = poll;
    facts.topic = topic;
    const own = root.first('input[name="channelid"][value]')?.attr("value") ?? saved.said("channelid") ?? jump.own ?? tool(/newthread\.php\?(?:.*&)?f=(\d+)/);
    if (way.length > 0) {
      const last = way.at(-1);
      facts.board = bare(last.id || !own ? last : { ...last, id: own });
      if (way.length > 1) facts.parents = way.slice(0, -1).map(bare);
    }
    // 5.x keeps the comments on a post inside it.
    const nested = new Map(postEls.map((top) => [top, []]));
    for (const top of postEls) nested.get(top.up?.closest((up) => nested.has(up)))?.push(top);
    facts.posts = [...tops].map(([key, top]) => readPost(saved, key, top, nested.get(top)));
    return facts;
  }

  const wall = rows.size === 0 ? wallOf(saved) : null;
  if (wall) return { ...facts, kind: "closed", ...(wall.what ? { closed: wall } : {}) };
  const number = at.f ?? root.first('input[name="channelid"][value]')?.attr("value") ?? tool(/(?:newthread\.php\?(?:.*&)?f|inlinemod\.php\?forumid)=(\d+)/) ?? jump.own;
  if (rows.size > 0 || (number && way.length > 0) || at.f !== undefined || (number && !isHome(at))) {
    const own = way.at(-1)?.name === title ? way.pop() : null;
    const boardId = number ?? own?.id;
    const boards = readBoards(saved, boardId, (el) => isRow(el) || (links?.includes(el) ?? false) || el.closest("select, #channel-tabbar") !== null || el.id === `forum${boardId}`);
    const self = { ...(boardId ? { id: boardId } : {}), ...(title ? { name: title } : {}), ...(boardId || !saved.known ? {} : { url: saved.url.href }) };
    const known = new Set(way.map((b) => b.id));
    Object.assign(facts, { kind: "board", board: self });
    if (way.length > 0) facts.parents = way.map(bare);
    facts.topics = [...rows].map(([row, marks]) => readTopic(saved, row, marks)).filter(Boolean);
    const list = boards.filter((b) => !known.has(b.id) && b.id !== boardId);
    if (list.length > 0) facts.boards = list;
    return facts;
  }
  const boards = readBoards(saved, undefined, (el) => el.closest("select, #channel-tabbar") !== null);
  if (boards.length > 0 && (isHome(at) || !saved.known || boards.length > 1)) return { ...facts, kind: "index", boards };
  return facts;
}
