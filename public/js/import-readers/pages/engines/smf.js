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

// Saved pages of Simple Machines Forum (1.1, 2.0, 2.1) in any theme.
// Leans on what SMF's own scripts and addresses need: subject_12 and msg_12
// (quick edit), quickmod2;topic=1.30, ?topic=1.msg12#msg12, action=profile;u=4.
// Classes and words only help out where those are missing.

export const id = "smf";

// Not the "06.10.20" of "06.10.2006, 06:40", nor the "06.10.06" in front of a clock.
const CLOCK = /(?<![\d.])\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?![:.]?\d|,?\s+\d{1,2}[:.]\d{2})(?:\s?[ap]\.?m\b\.?)?/i;
/** Parts of an address that don't change what the page is. */
const NOISE = new Set(["phpsessid", "theme", "topicseen", "boardseen", "nowap", "language", "variant", "amp"]);

// ---- addresses ----

const seen = new Map();

/** What an address of the forum asks for. Reads ?topic=1.30, ?topic=1.msg5#msg5,
 *  ?msg=5, /topic,1.30.html, and names a mirror tool made of them. */
function ask(href) {
  const known = seen.get(href);
  if (known) return known;
  const s = href.replace(/^.{0,80}?\/web\/\d+[a-z_]*\/(?=https?:)/, "").replace(/%(3f|3b|3d|26|2c|40)/gi, (hex) => decodeURIComponent(hex));
  const cut = s.indexOf("#");
  const [path, ...parts] = (cut < 0 ? s : s.slice(0, cut)).split(/[?;&@]|\/(?=(?:topic|board),)/);
  const link = { path, keys: new Map(), hash: cut < 0 ? "" : s.slice(cut + 1) };
  for (const part of parts) {
    const m = /^([a-z_]+)(?:[=,](.*))?$/i.exec(part.replace(/\.html?$/i, ""));
    if (m && !NOISE.has(m[1].toLowerCase())) link.keys.set(m[1].toLowerCase(), m[2] ?? "");
  }
  for (const what of ["topic", "board"]) {
    const m = /^(\d+)(?:\.(?:msg(\d+)|(\d+)|\w+))?$/.exec(link.keys.get(what) ?? "");
    if (!m) continue;
    link[what] = m[1];
    if (m[2]) link.msg = m[2];
    if (m[3]) link.start = Number(m[3]);
    if (/\.[a-z]/.test(m[0]) && !m[2]) link.jump = true; // .new, .from1234567890
  }
  if (/^\d+$/.test(link.keys.get("msg") ?? "")) link.msg = link.keys.get("msg");
  // Guests of 2.0 get ?topic=1.15#msg12.
  if (link.topic) link.msg ??= /^msg(\d+)$/.exec(link.hash)?.[1];
  link.action = link.keys.get("action") ?? "";
  link.plain = link.keys.size === 1;
  link.home = link.keys.size === 0 && /(?:^|\/)(?:index\.(?:php|html?))?$/i.test(path);
  if (seen.size > 20000) seen.clear();
  seen.set(href, link);
  return link;
}

const linkOf = (el) => ask(el.attr("href"));
/** The way to a topic's last post; 1.1 writes ?topic=1.0#new for a topic of one. */
const toLast = (link) => link.topic !== undefined && (link.msg !== undefined || link.jump || link.hash === "new");
const isTop = (link, what, number) => link.plain && link[what] !== undefined && !link.msg && !link.jump && !link.start && (number === undefined || link[what] === number);

/** The full address, without a session in it. */
function fullAddress(href, base) {
  const clean = href.replace(/PHPSESSID=\w+(?:&amp;|[;&])?/i, "").replace(/;image$/, "");
  try {
    return new URL(clean, base || undefined).href;
  } catch {
    return clean;
  }
}

// ---- walking ----

/** Every text below `el` in page order, as [text, the element it stands in]. */
function* texts(el, skip = new Set()) {
  const stack = [[el, null]];
  while (stack.length > 0) {
    const [node, up] = stack.pop();
    if (typeof node === "string") {
      if (node.trim() !== "") yield [node, up];
    } else if (!skip.has(node) && !node.is("script", "style", "title", "noscript")) {
      for (let i = node.kids.length - 1; i >= 0; i -= 1) stack.push([node.kids[i], node]);
    }
  }
}

const inside = (el, set) => {
  for (let at = el; at; at = at.up) if (set.has(at)) return true;
  return false;
};

/** For each mark the biggest element around it that holds no other mark and
 *  none of the `stops`: a post, or a row of a list. */
function blocksOf(marks, stops) {
  const taken = new Map();
  for (const el of [...marks, ...stops]) for (let at = el; at; at = at.up) taken.set(at, (taken.get(at) ?? 0) + 1);
  return marks.map((mark) => {
    let block = mark;
    while (block.up && block.up.name !== "#root" && !block.up.is("body", "html") && taken.get(block.up) === 1) block = block.up;
    return block;
  });
}

const NUMBER = /\d{1,3}(?:[., \u00a0]\d{3})+(?!\d)|\d+/g;

const INLINE = new Set(["abbr", "b", "big", "em", "font", "i", "small", "span", "strong", "u"]);

/** The last two counters in a row of a list, before `end` (its last post), or
 *  null. Links don't count: titles and names may be numbers. */
function counters(row, end) {
  const lines = [""];
  const stack = [row];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === end) break;
    if (node === "\n") lines.push("");
    else if (typeof node === "string") lines[lines.length - 1] += node.replace(/\s+/g, " ");
    else if (!node.is("a", "script", "style", "select") && !/^pages\d+$/.test(node.id)) {
      const breaks = !INLINE.has(node.name);
      if (breaks) stack.push("\n");
      for (let i = node.kids.length - 1; i >= 0; i -= 1) stack.push(node.kids[i]);
      if (breaks) lines.push("");
    }
  }
  const dated = lines.findIndex((line) => CLOCK.test(line)); // "Last post May 4, 10:41"
  if (end !== null && dated >= 0) lines.length = dated;
  const numbers = lines.filter((line) => !CLOCK.test(line)).map(numbersIn);
  const single = numbers.filter((line) => line.length === 1).flat();
  if (single.length >= 2) return single.slice(-2);
  return numbers.findLast((line) => line.length === 2) ?? null;
}

const numbersIn = (line) => (line.match(NUMBER) ?? []).map((n) => Number(n.replace(/\D/g, "")));

/** Which of a board page's two counters are the replies? The page links after a
 *  title tell: 31 replies need a link to .30, and 14 need none. */
function replyColumn(rows, sure) {
  const each = rows.flatMap((row) => row.starts).reduce(gcd, 0);
  if (!each && !sure) return -1;
  const counted = rows.filter(({ numbers }) => numbers);
  const misfits = [0, 1].map((i) => counted.filter(({ numbers, starts }) => {
    const last = Math.max(0, ...starts);
    return numbers[i] < last || (each && numbers[i] >= last + each);
  }).length);
  const best = misfits[1] < misfits[0] ? 1 : 0;
  // A topic with hidden posts may be off by one; more than a few are not.
  return misfits[best] * 5 > counted.length ? -1 : best;
}

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));

// ---- small readings ----

const LOCKED = /^(?:locked|lockedbg2?|locked_sticky2?|lock|fa-lock)$/;
const PINNED = /^(?:sticky|stickybg2?|locked_sticky2?|fa-sticky)$/;

/** Pinned and locked, from the topic's icon, the small signs beside it, or the
 *  classes SMF itself gives a row. Without its icon only a "yes" is sure. */
function stateOf(els) {
  const state = {};
  for (const el of els) {
    const icon = el.is("img") ? /\/topic\/(\w+)\.(?:gif|png|svg)/.exec(el.attr("src")) : null;
    if (icon && /_(?:post|poll)/.test(icon[1])) {
      state.pinned ||= icon[1].includes("_sticky");
      state.locked ||= icon[1].includes("_locked");
    }
    if (el.is("a") || el.closest("a")) continue; // a moderator's button
    const sign = el.is("img") ? /\/(quick_lock|show_sticky|quick_sticky)\.\w+/.exec(el.attr("src"))?.[1] : null;
    if (sign === "quick_lock" || /^lockicon\d+$/.test(el.id) || el.classes.some((c) => LOCKED.test(c))) state.locked = true;
    if (sign?.endsWith("sticky") || /^stickyicon\d+$/.test(el.id) || el.classes.some((c) => PINNED.test(c))) state.pinned = true;
  }
  return state;
}

/** "« Reply #3 on: March 3, 2009, 10:41:07 pm »" -> the date's own words. */
function dateWords(line) {
  const words = line.replace(/[«»]/g, " ").replace(/\s+/g, " ").trim().replace(/^[^:]*:\s+/, "");
  const clock = CLOCK.exec(words);
  return clock ? words.slice(0, clock.index + clock[0].length).trim() : words;
}

const lineWith = (el, fits) => el.lines.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).find(fits);

/** The page's own time zone, from the clock SMF shows in its header: SMF never
 *  names the zone. Only when the clock and the moment of saving agree. */
function zoneOf(root, at, content) {
  const exact = root.first((el) => el.is("time") && /Z$/.test(el.attr("datetime")) && !inside(el, content));
  const now = exact ? Date.parse(exact.attr("datetime")) / 1000 : at;
  if (!now) return undefined;
  const candidates = exact ? [[exact.text]] : texts(root);
  for (const [text, el] of candidates) {
    if (el && inside(el, content)) return undefined;
    const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s?([ap]m)?/i.exec(text);
    if (!m || text.trim().length > 60 || !/\b(?:19|20)\d\d\b/.test(text)) continue;
    const hour = m[4] ? (Number(m[1]) % 12) + (m[4].toLowerCase() === "pm" ? 12 : 0) : Number(m[1]);
    const shown = hour * 3600 + Number(m[2]) * 60 + Number(m[3] ?? new Date(now * 1000).getUTCSeconds());
    const apart = shown - (now % 86400);
    const near = Math.round(apart / 900) * 900;
    if (Math.abs(apart - near) > 75) return undefined;
    for (const zone of [near, near - 86400, near + 86400]) {
      if (zone < -43200 || zone > 50400) continue;
      const day = new Date((now + zone) * 1000);
      const numbers = (text.replace(m[0], " ").match(/\d+/g) ?? []).map(Number);
      if (!numbers.includes(day.getUTCDate()) || !numbers.includes(day.getUTCFullYear())) continue;
      const minutes = Math.abs(zone) / 60;
      const two = (n) => String(Math.floor(n)).padStart(2, "0");
      return `UTC${zone < 0 ? "-" : "+"}${two(minutes / 60)}:${two(minutes % 60)}`;
    }
    return undefined;
  }
  return undefined;
}

// ---- one page ----

class SmfPage {
  constructor(page) {
    this.page = page;
    this.root = page.tree;
    this.at = ask(page.url);
    this.links = this.root.all((el) => el.is("a") && el.attrs.href !== undefined);
    /** The posts or rows: what people wrote says nothing about the page. */
    this.content = new Set();
  }

  /** The links outside `content`. */
  get around() { return this.links.filter((a) => !inside(a, this.content)); }

  /** Was a member signed in? Not knowing counts as yes: that keeps it private.
   *  Some themes show guests the whole menu, so only a way in says "guest". */
  get signedIn() {
    const ids = this.root.all("script").map((el) => /\bsmf_member_id\s*=\s*(\d+)/.exec(String(el.kids[0] ?? ""))?.[1]).filter(Boolean);
    const asks = this.around.map(linkOf);
    if (ids.some((n) => n !== "0") || asks.some(({ action, plain }) => ["logout", "unreadreplies"].includes(action) || (action === "unread" && plain))) return true;
    if (ids.length > 0 || asks.some(({ action }) => ["login", "register", "signup"].includes(action))) return false;
    return !this.root.first((el) => el.is("form") && ask(el.attr("action")).action === "login2");
  }

  /** The breadcrumb that ends in the topic, or in the board: names on the way. */
  trail(what, number) {
    const links = this.around;
    for (let i = 0; i < links.length; i += 1) {
      if (links[i].text === "" || !isTop(linkOf(links[i]), what, number)) continue;
      const boards = what === "board" ? [links[i]] : [];
      let home = null;
      for (let j = i - 1; j >= 0; j -= 1) {
        const link = linkOf(links[j]);
        if (link.action === "profile") continue; // its moderators
        if (isTop(link, "board")) boards.unshift(links[j]);
        else {
          if (link.home && link.hash) continue; // a category
          if (link.home) home = links[j];
          break;
        }
      }
      const twice = new Set(boards.map((a) => linkOf(a).board)).size < boards.length; // page links, no breadcrumb
      if (!twice && boards.length > (what === "board" && !home ? 1 : 0)) {
        return { end: links[i], home, boards: boards.map((a) => ({ id: linkOf(a).board, name: a.text })) };
      }
    }
    return null;
  }

  /** `kind` and what every kind has. */
  facts(kind, trail, more) {
    const facts = { engine: id, kind, signedIn: this.signedIn };
    const name = trail?.home?.text || this.root.first('meta[property="og:site_name"]')?.attr("content");
    if (name) facts.siteName = name;
    const zone = zoneOf(this.root, this.page.at, this.content);
    if (zone) facts.zone = zone;
    if (trail) {
      const boards = [...trail.boards];
      facts.board = boards.pop();
      if (boards.length > 0) facts.parents = boards;
    }
    return { ...facts, ...more };
  }

  /** The breadcrumb of a theme that shows it without links. */
  bareTrail(what, number) {
    const names = (this.root.first("#linktree_upper, .linktree, .navigate_section")?.all("li") ?? [])
      .map((li) => (li.elements[0]?.is("span", "b", "strong") ? li.elements[0].text : li.text.replace(/\s*[>»›]$/, "")));
    const board = what === "board" ? number : ask(this.root.first('link[rel="index"]')?.attr("href") ?? "").board;
    if (!board || names.length < (what === "board" ? 2 : 3) || names.includes("")) return null;
    if (what === "topic") this.said = names.pop();
    return { end: null, home: null, boards: [{ id: board, name: names.at(-1) }] };
  }

  // ---- a topic ----

  /** The element that marks each post, by post id, in page order. */
  marks() {
    const found = new Map();
    let at = 0;
    const note = (n, el, rank) => {
      const had = found.get(n);
      if (!had || had.rank > rank) found.set(n, { el, rank, at });
    };
    const isTopic = this.at.topic !== undefined;
    for (const el of this.root.walk()) {
      at += 1;
      const m = /^(subject_|msg_?)(\d+)$/.exec(el.id) ?? /^(msg)(\d+)$/.exec(el.is("a") ? el.attr("name") : "");
      if (!m) continue;
      if (m[1] === "subject_") note(m[2], el, 0);
      else if (m[1] === "msg_" && (isTopic || el.attrs["data-msgid"])) note(m[2], el, 1);
      else if (m[1] === "msg") note(m[2], el, 2);
    }
    if (found.size === 0 && isTopic) {
      for (const a of this.links) {
        const link = linkOf(a);
        if (link.msg && link.topic === this.at.topic && link.hash === `msg${link.msg}` && !a.closest("cite, .quoteheader, blockquote")) {
          at += 1;
          note(link.msg, a, 3);
        }
      }
    }
    return [...found].map(([n, { el, at: place }]) => ({ id: n, el, place })).sort((a, b) => a.place - b.place);
  }

  topic(marks) {
    const form = this.root.first((el) => el.is("form") && ask(el.attr("action")).action === "quickmod2");
    const printer = this.links.find((a) => linkOf(a).action === "printpage");
    const stops = [form, printer, this.root.first("#pollquestion")].filter(Boolean);
    const blocks = blocksOf(marks.map(({ el }) => el), stops);
    this.content = new Set(blocks);
    const posts = this.posts(marks, blocks);

    const own = ask(form?.attr("action") ?? "");
    const permalinks = posts.map(({ self }) => self).filter(Boolean);
    const number = own.topic ?? permalinks[0] ?? this.at.topic ?? this.links.map(linkOf).find((link) => link.action === "printpage")?.topic;
    const trail = this.trail("topic", number) ?? this.bareTrail("topic", number);
    const topic = { id: number, title: trail?.end?.text || this.said || this.title(posts) };
    this.pages(topic, own.start ?? this.start(number, posts), posts);
    this.numbers(topic, posts);

    const outside = this.root.all((el) => el.is("img", "span", "i", "td") && !inside(el, this.content));
    Object.assign(topic, stateOf(outside.filter((el) => !el.is("td") && !/\/normal_poll\.\w+$/.test(el.attr("src"))))); // some themes put that one above every poll
    const poll = this.poll(outside.filter((el) => el.is("td")));
    if (poll) topic.poll = poll;
    const moved = posts.length === 1 && blocks[0].first((el) => el.is("img") && /\/moved\.\w+$/.test(el.attr("src")));
    const target = moved && posts[0].post.body.all("a").map(linkOf).find((link) => link.topic && link.topic !== number)?.topic;
    if (target) topic.movedTo = target;

    return this.facts("topic", trail, { topic, posts: posts.map(({ post }) => post) });
  }

  title(posts) {
    const said = this.root.first('meta[property="og:title"]')?.attr("content") || this.root.first("title")?.text;
    return said || posts[0]?.subject || "";
  }

  /** Where this page starts in the topic (0, 15, 30), when the form didn't say. */
  start(number, posts) {
    if (this.at.topic === number && this.at.start !== undefined) return this.at.start;
    const canonical = ask(this.root.first('link[rel="canonical"]')?.attr("href") ?? "");
    if (canonical.topic === number && canonical.start !== undefined) return canonical.start;
    return posts[0]?.shown;
  }

  /** The offsets in the page links are multiples of the posts per page. */
  pages(topic, start, posts) {
    const offsets = this.around.map(linkOf).filter((link) => link.plain && link.topic === topic.id && link.start).map((link) => link.start);
    if (start) offsets.push(start);
    const each = offsets.reduce(gcd, 0);
    topic.page = each ? Math.floor((start ?? 0) / each) + 1 : 1;
    topic.pages = each ? Math.max(...offsets) / each + 1 : 1;
    this.first = start ?? (each ? undefined : 0);
    const counter = this.around.map(linkOf).find((link) => link.topic === topic.id && /^\d+$/.test(link.keys.get("num_replies") ?? ""));
    if (counter) topic.postCount = Number(counter.keys.get("num_replies")) + 1;
    return posts;
  }

  /** SMF counts the replies: "#3" is the fourth post, and the first has none. */
  numbers(topic, posts) {
    const fromOne = posts[0]?.shown !== undefined && posts[0].shown === this.first + 1;
    posts.forEach(({ post, shown }, i) => {
      if (shown !== undefined) post.number = shown + (fromOne ? 0 : 1);
      else if (i === 0 && this.first === 0) post.number = 1;
    });
  }

  poll(cells) {
    const question = this.root.first("#pollquestion") ?? this.root.first("#poll h3, #poll h4, #a_poll h3");
    if (question) return question.text;
    // 1.1 has no id for it: a bold "Question:", and in the next cell the question above its answers.
    for (const cell of cells) {
      const label = cell.beside(-1);
      if (!label?.is("td") || label.elements.length !== 1 || !label.elements[0].is("b", "strong") || !cell.first("table, form")) continue;
      const words = cell.kids.find((kid) => typeof kid === "string" && kid.trim() !== "");
      if (words) return words.replace(/\s+/g, " ").trim();
    }
    return null;
  }

  posts(marks, blocks) {
    const parts = marks.map(({ id: number, el }, i) => {
      const block = blocks[i];
      const body = this.body(block, number, el);
      if (!body) return null;
      const out = new Set([body]);
      // A subject is only words. With a date in a box of its own it's the post's whole heading.
      const isHeading = (x) => x.elements.some((kid) => !kid.is("a") && CLOCK.test(kid.text));
      for (const part of block.all((x) => (x.id === `subject_${number}` && !isHeading(x)) || x.hasClass("signature") || x.id === `modified_${number}` || x.id === `msg_${number}_footer` || x.hasClass("attachments"))) out.add(part);
      const links = block.all("a").filter((a) => !inside(a, out));
      const people = links.filter((a) => linkOf(a).action === "profile" && /^\d+$/.test(linkOf(a).keys.get("u") ?? "") && a.text !== "");
      const name = people.find((a) => a.attr("title").includes(a.text) && a.attr("title") !== a.text) ?? people[0];
      return { number, el, block, body, out, links, name };
    }).filter(Boolean);
    // Guests have no link: their name stands where the members' names stand.
    const steps = ({ block, name }) => {
      const path = [];
      for (let at = name.up; at && at !== block.up; at = at.up) path.unshift(at.name + at.classes.filter((c) => !/\d/.test(c)).join("."));
      return path.join(">");
    };
    const place = parts.find(({ name }) => name);
    const usual = place && steps(place);
    return parts.map((part) => this.post(part, (el) => usual === steps({ block: part.block, name: { up: el } })));
  }

  body(block, number, mark) {
    const own = block.first((el) => el.id === `msg_${number}` && !el.is("a")) ?? block.first(`[data-msgid="${number}"]`);
    if (own) return own;
    for (const cls of ["inner", "post", "post_body", "postbody", "message", "post-content"]) {
      const el = block.first((x) => x.hasClass(cls) && !x.contains(mark) && !x.first(".signature"));
      if (el) return el;
    }
    return null;
  }

  post({ number, el, block, body, out, links, name }, isNamePlace) {
    const post = { id: number, author: {}, at: {}, body };
    const strings = [...texts(block, out)];

    let named = name; // where the name stands
    if (name) {
      const member = linkOf(name).keys.get("u");
      post.author = /^0+$/.test(member) ? { name: name.text, guest: true } : { id: member, name: name.text }; // some themes link guests to number 0
    } else {
      const heading = block.first(".poster h4, .poster h3");
      const other = block.first((x) => x.is("h3", "h4") && x.text !== "" && !CLOCK.test(x.text) && !inside(x, out) && !x.first("a"));
      // "W" and then "Wanderer": a drawn avatar, not a name.
      const drawn = strings.find(([text], i) => text.trim().length === 1 && /\p{L}/u.test(text) && strings[i + 1]?.[0].trim().startsWith(text.trim()));
      const after = drawn && strings[strings.indexOf(drawn) + 1][1];
      const spot = after || (heading?.text && heading) || strings.find(([, up]) => isNamePlace(up))?.[1] || other || strings.find(([text]) => !CLOCK.test(text) && !text.includes("«"))?.[1];
      const words = spot?.is("h4", "h3", "a", "b", "strong", "span") && !CLOCK.test(spot.text) ? spot.text : strings.find(([, up]) => up === spot)?.[0].trim();
      post.author = { name: words ?? "", guest: true };
      named = spot;
    }

    const own = links.filter((a) => linkOf(a).msg === number);
    const self = own.find((a) => CLOCK.test(a.text));
    const spot = strings.find(([text, up]) => text.includes("«") && CLOCK.test(up.text))?.[1] ?? strings.find(([text]) => CLOCK.test(text))?.[1];
    const when = self?.text ?? (spot && (lineWith(spot, (line) => CLOCK.test(line)) ?? spot.text));
    const stamp = block.first((x) => x.is("time") && /^\d{9,10}$/.test(x.attr("data-timestamp")) && !inside(x, out)); // ElkArte
    if (stamp) post.at = { unix: Number(stamp.attr("data-timestamp")) };
    else if (when) post.at = { text: dateWords(when) };

    const edited = block.first((x) => x.id === `modified_${number}`)?.text ?? "";
    if (CLOCK.test(edited)) post.edited = { text: dateWords(edited) };

    const files = this.files(block);
    if (files.length > 0) post.attachments = files;
    const quotes = body.all("a").filter((a) => linkOf(a).msg && a.closest("cite, .quoteheader, .topslice_quote")).map((a) => linkOf(a).msg);
    if (quotes.length > 0) post.quotes = [...new Set(quotes)];
    const extra = body.all(".approve_post, .signature");
    if (extra.length > 0) post.drop = extra;
    // Still waiting for a moderator: only its author and the staff saw it.
    const waiting = (x) => x.classes.some((c) => /^approvet?bg2?$/.test(c)) || x.hasClass("approve_post");
    if (block.closest(waiting) || block.first(waiting) || links.some((a) => linkOf(a).keys.get("sa") === "approve")) post.memberOnly = [body];

    const titles = own.filter((a) => !CLOCK.test(a.text) && !/^#?\d+$/.test(a.text));
    const shown = strings.filter(([, up]) => !named?.contains(up) && !titles.some((a) => a.contains(up))).map(([text]) => /#\s?(\d+)\b/.exec(text)?.[1]).find(Boolean);
    const permalink = block.all("a").map(linkOf).find((link) => link.msg === number && link.topic && link.hash === `msg${number}`);
    return { post, self: permalink?.topic, subject: el.id.startsWith("subject_") ? el.text : "", shown: shown === undefined ? undefined : Number(shown) };
  }

  /** What hangs on a post, below its text or in it. A thumbnail is a file of its
   *  own and has no name: only its picture's link counts. */
  files(block) {
    const files = new Map();
    const pictures = new Set();
    for (const el of block.all("a, img")) {
      const href = el.attr(el.is("a") ? "href" : "src");
      const link = ask(href);
      const number = link.keys.get("attach");
      if (link.action !== "dlattach" || !/^\d+$/.test(number ?? "") || link.keys.get("type") === "avatar") continue;
      if (el.is("img") || link.keys.has("image")) pictures.add(number);
      const name = (el.first?.("[title]")?.attr("title") || (el.is("a") ? el.text : el.attr("alt"))).replace(/\.{2,}$/, "");
      const had = files.get(number)?.name ?? "";
      if (!had || (!/\.\w{1,5}$/.test(had) && /\.\w{1,5}$/.test(name))) files.set(number, { id: number, name: name || had, url: fullAddress(href, this.page.url) });
    }
    for (const img of block.all("img")) { // a theme that shows the picture and no name
      const number = ask(img.attr("src")).keys.get("attach");
      if (pictures.has(number) && !files.get(number)?.name && !/^thumb_/.test(img.id) && ask(img.closest("a")?.attr("href") ?? "").action !== "dlattach") files.set(number, { id: number, name: `attachment-${number}`, url: fullAddress(img.attr("src"), this.page.url) });
    }
    return [...files.values()].filter(({ name }) => name).map((file) => ({ ...file, image: pictures.has(file.id) }));
  }

  // ---- lists ----

  /** The boards of an index or board page (then `parentId` is that board).
   *  SMF marks each with the anchor b12 or the id board_12. */
  boards(parentId) {
    const signs = new Set();
    const named = [];
    for (const el of this.root.walk()) {
      const sign = /^(?:b|board_)(\d+)$/.exec(el.id)?.[1] ?? /^b(\d+)$/.exec(el.is("a") ? el.attr("name") : "")?.[1];
      if (sign) signs.add(sign);
      if (el.is("a") && el.text !== "" && isTop(linkOf(el), "board") && signs.delete(linkOf(el).board)) named.push(el);
    }
    const stops = this.links.filter((a) => linkOf(a).home || linkOf(a).keys.has("sort") || ["recent", "markasread", "stats", "who", "mlist", "calendar", "login", "logout", "search", "help"].includes(linkOf(a).action));
    const rows = blocksOf(named, stops);
    const boards = new Map();
    const count = (board, numbers) => (numbers ? { ...board, topicCount: Math.min(...numbers), postCount: Math.max(...numbers) } : board);
    let last = null;
    for (const a of this.links) {
      const link = linkOf(a);
      if (!isTop(link, "board") || a.text === "") continue;
      const i = named.indexOf(a);
      if (i >= 0) {
        last = { id: link.board, row: rows[i] };
        const end = rows[i].all("a").find((x) => toLast(linkOf(x)));
        boards.set(last.id, count({ id: last.id, name: a.text, ...(parentId ? { parentId } : {}) }, counters(rows[i], end)));
      } else if (last && !boards.has(link.board) && link.board !== parentId) {
        // "Child Boards: a, b", in the row or below it, with its counters as a hint.
        const numbers = numbersIn(a.attr("title"));
        if (numbers.length === 2 || last.row.contains(a)) boards.set(link.board, count({ id: link.board, name: a.text, parentId: last.id }, numbers.length === 2 ? numbers : null));
      }
    }
    return [...boards.values()];
  }

  topics(board, trail) {
    const marked = this.root.all((el) => /^msg_\d+$/.test(el.id)).map((el) => (el.is("a") ? el : el.first("a"))).filter((a) => a && isTop(linkOf(a), "topic"));
    const titles = marked.length > 0 ? marked : this.titles();
    const stops = this.links.filter((a) => a === trail.end || linkOf(a).keys.has("sort") || (linkOf(a).plain && linkOf(a).board === board));
    const rows = blocksOf(titles, stops);
    this.content = new Set(rows);
    const found = titles.map((title, i) => {
      const row = rows[i];
      const number = linkOf(title).topic;
      const links = row.all("a");
      const last = links.findLast((a) => linkOf(a).topic === number && toLast(linkOf(a)));
      const end = last ?? row.first((el) => el.kids.some((kid) => typeof kid === "string" && CLOCK.test(kid)) && !title.contains(el));
      const starts = links.map(linkOf).filter((link) => link.topic === number && link.plain && link.start && !toLast(link)).map((link) => link.start);
      return { title, row, number, links, last, end, starts, numbers: counters(row, end ?? undefined) };
    }).filter(({ last, numbers }) => marked.length > 0 || last || numbers); // else some other link
    // Counters after the last post, or in another order: only when the page links agree.
    const sure = found.some(({ numbers }) => numbers);
    if (!sure) for (const row of found) row.numbers = counters(row.row, null);
    const column = replyColumn(found, sure);
    return found.map(({ title, row, number, links, last, end, numbers }) => {
      if ([row, ...row.walk()].some((x) => x.classes.some((c) => /^approvet?bg2?$/.test(c)))) return null; // not public yet
      const topic = { id: number, title: title.text, boardId: board };
      if (numbers && column >= 0) topic.postCount = numbers[column] + 1;
      Object.assign(topic, stateOf([row, ...row.all("*")]));
      const before = new Set();
      // The last post's own corner may start with who wrote it.
      const corner = last && !last.up.contains(title) ? last.up : null;
      for (const el of row.walk()) {
        if (el === end || el === corner) break;
        before.add(el);
      }
      const starter = links.find((a) => before.has(a) && linkOf(a).action === "profile" && linkOf(a).keys.get("u") && a.text !== "");
      if (starter) topic.author = this.whole(linkOf(starter).keys.get("u"), starter.text);
      const first = title.closest((el) => /^msg_\d+$/.test(el.id))?.id.slice(4);
      const lastId = (last && linkOf(last).msg) ?? (topic.postCount === 1 ? first : undefined);
      if (lastId) topic.lastPostId = lastId;
      return topic;
    }).filter(Boolean);
  }

  /** An author by a drawn avatar's one letter: their name if the page has it. */
  whole(u, name) {
    if (name.length > 1) return { id: u, name };
    if (!this.names) {
      this.names = new Map();
      this.drawn = new Set();
      for (const a of this.links) {
        const link = linkOf(a);
        const who = link.action === "profile" ? link.keys.get("u") : undefined;
        if (!who) continue;
        if (a.hasClass("no_avatar")) this.drawn.add(who);
        else if (a.text.length > 1 && !this.names.has(who)) this.names.set(who, a.text);
      }
    }
    const full = this.names.get(u);
    if (full?.startsWith(name)) return { id: u, name: full };
    return this.drawn.has(u) ? { id: u } : { id: u, name };
  }

  /** The first link to each topic, for a theme that marks no rows. */
  titles() {
    const first = new Map();
    for (const a of this.links) {
      const link = linkOf(a);
      if (isTop(link, "topic") && !toLast(link) && a.text !== "" && !first.has(link.topic)) first.set(link.topic, a);
    }
    return [...first.values()];
  }

  board() {
    if (this.page.url !== "" && !this.at.board) return null;
    const ends = this.at.board ?? this.lastOfTrail();
    if (!ends) return null;
    const trail = this.trail("board", ends) ?? this.bareTrail("board", ends);
    if (!trail) return null;
    const topics = this.topics(ends, trail);
    const boards = this.boards(ends);
    return this.facts("board", trail, { topics, ...(boards.length > 0 ? { boards } : {}) });
  }

  /** Without an address: the board at the end of the breadcrumb. */
  lastOfTrail() {
    const links = this.links.map(linkOf);
    let i = links.findIndex((link, at) => link.home && links.slice(at + 1).find((next) => !(next.home && next.hash))?.plain && isTop(links.slice(at + 1).find((next) => !(next.home && next.hash)), "board"));
    if (i < 0 || this.root.first('a[name^="b"], a[id^="b"]') && !this.root.first((el) => /^msg_\d+$/.test(el.id))) return undefined;
    let last;
    for (i += 1; i < links.length; i += 1) {
      if (isTop(links[i], "board")) last = links[i].board;
      else if (!(links[i].home && links[i].hash)) break;
    }
    return last;
  }

  /** action=printpage: the whole topic, without a single post id. */
  print() {
    const bodies = this.root.all((el) => el.hasClass("postbody") || (el.is("div") && /^margin: 0 5ex;?$/.test(el.attr("style"))));
    const posts = bodies.map((body, i) => {
      const bold = [];
      const head = body.beside(-1);
      if (head?.hasClass("postheader")) bold.push(...head.elements.filter((el) => el.is("b", "strong")));
      else for (let el = head, lines = 0; el && lines < 2; el = el.beside(-1)) {
        if (el.is("b", "strong")) bold.unshift(el);
        if (el.is("hr")) lines += 1;
      }
      const [title, name, when] = bold;
      return when ? { title: title.text, post: { number: i + 1, author: { name: name.text }, at: { text: dateWords(when.text) }, body } } : null;
    }).filter(Boolean);
    if (posts.length === 0) return null;
    return {
      engine: id, kind: "topic", signedIn: true, print: true,
      topic: { id: this.at.topic, title: posts[0].title, page: 1, pages: 1 },
      posts: posts.map(({ post }) => post),
    };
  }

  closed() {
    const wall = this.root.first('form[name="frmLogin"], #frmLogin, #fatal_error');
    if (!wall || this.page.url === "") return null;
    for (const what of ["topic", "board"]) if (this.at[what]) return this.facts("closed", null, { closed: { what, id: this.at[what] } });
    return this.at.home && !wall.matches("#fatal_error") ? this.facts("closed", null, { closed: { what: "site" } }) : null;
  }

  read() {
    if (this.at.action === "printpage" && this.at.topic) return this.print() ?? this.closed() ?? this.facts("other");
    if (this.at.action !== "") return this.facts("other");
    if (!this.at.board) {
      const marks = this.marks();
      const facts = marks.length > 0 ? this.topic(marks) : null;
      if (facts?.posts.length > 0 && facts.topic.id) return facts;
      this.content = new Set();
    }
    if (!this.at.topic) {
      const board = this.board();
      if (board) return board;
      const boards = this.at.board ? [] : this.boards();
      if (boards.length > 0) return this.facts("index", null, { ...this.homeName(), boards });
    }
    return this.closed() ?? this.facts("other");
  }

  homeName() {
    const home = this.links.find((a) => linkOf(a).home && !linkOf(a).hash && a.text !== "");
    return home ? { siteName: home.text } : {};
  }
}

/** 0 to 1: is this a page of SMF? */
export function detect(page) {
  const { tree } = page;
  if (tree.all("script").some((el) => /\bsmf_(?:theme_url|scripturl|images_url|default_theme_url)\b/.test(String(el.kids[0] ?? "")))) return 0.95;
  const links = tree.all("a").map(linkOf);
  const own = links.filter((link) => (link.topic && (link.start !== undefined || link.msg)) || (link.board && link.start !== undefined) || (link.action === "profile" && link.keys.has("u"))).length;
  if (own > 0 && tree.all("a").some((a) => /\bsimplemachines\.org/.test(a.attr("href")))) return 0.9;
  if (ask(page.url).action === "printpage" && ask(page.url).topic) return 0.7;
  return own > 1 ? 0.6 : 0;
}

export function read(page) {
  const facts = new SmfPage(page).read();
  return facts.kind === "other" && detect(page) === 0 ? null : facts;
}

export default { id, detect, read };
