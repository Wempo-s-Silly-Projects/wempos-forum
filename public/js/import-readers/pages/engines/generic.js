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

// The reader of last resort: forum software nobody wrote a reader for, and
// themes that defeat a known one. It knows no software. It looks for what
// every forum page has: blocks that repeat, each with a number of its own (an
// id, an anchor, a permalink), a date, a name and a text nobody else wrote.
//
// GenericReader sees all pages of a site first (`learn`). Which spot holds the
// name, which address key is the topic and what is only menu is then settled
// by the whole site, not by one page. It keeps counts, never a page.

import { parseHtml } from "../html-tree.js";
import { readAddress } from "./generic-address.js";
import { findDate, maybeDate } from "./generic-date.js";

const HEADINGS = new Set(["h1", "h2", "h3", "h4"]);
/** Never the message's own box: these are parts of a message. */
const TEXTUAL = new Set(["p", "blockquote", "ul", "ol", "li", "pre", "code", "b", "i", "strong", "em", "u", "font", "a", "h1", "h2", "h3", "h4", "h5", "q", "cite", "s", "small"]);
const UNREAD = new Set(["script", "style", "noscript", "template", "title", "head", "iframe", "select", "textarea", "option"]);
const MEMBER = /user|member|profil|usr|author|mitglied|membre|poster|people|viewpro|[?&]u(?:id)?=/i;
const LOGOUT = /(?:log|sign)[-_]?(?:out|off)|abmeld|ausloggen|d[ée]connexion|uitlog|logga[-_]?ut|wyloguj|(?:login|logon|signin|auth|account|session)[^#]*[=/](?:out|off|exit)\b/i;
const LOGIN = /(?:log|sign)[-_]?(?:in|on|up)\b|regist(?:er|ration)|anmeld|einlogg|connexion|inlog|inscription|entrar|login/i;
const REGISTER = /regist(?:er|ration|rieren)|sign[-_]?up|inscription|join\b/i;
const EDIT_SELF = /edit[-_]?(?:my[-_]?)?(?:profile|account)|(?:profile|account)[-_/]edit/i;
/** Some software leaves by the same address it is entered by. */
const LOGOUT_WORDS = /\b(?:log|sign) ?(?:out|off)\b|abmelden|ausloggen|d[ée]connexion|se d[ée]connecter|uitloggen|afmelden|logga ut|logg ut|log ud|kirjaudu ulos|wyloguj|odhl[áa]s|cerrar sesi[óo]n|desconectar|terminar sess[ãa]o|disconnetti|\besci\b|çıkış|выход|выйти|вийти|退出|登出|ログアウト/iu;
const OWN_PROFILE = /usercp|memcp|action=(?:edit|control)|control[-_]?(?:panel|cent)/i;
const NAME_HINT = /author|user|name|poster|nick|byline/i;
const STICKY = /(?:^|[^a-z])(?:sticky|pinned|topped|announce)/i;
const LOCKED = /(?:^|[^a-z])(?:closed|locked)/i;
/** "by", "@ Pim": no names. */
const BY = /^(?:by|von|par|door|por|di|da|av|af|przez|от|автор|author|autor|auteur)\s*:?$|^@\s/iu;
const MAX_KEYS = 8;
const CAP = 20000;

const add = (map, key, n = 1) => { if (map.has(key) || map.size < CAP) map.set(key, (map.get(key) ?? 0) + n); };
const most = (map) => { let best = null; let top = 0; for (const [key, n] of map) if (n > top) { best = key; top = n; } return best; };
const getOr = (map, key, make) => { let v = map.get(key); if (v === undefined) { v = make(); map.set(key, v); } return v; };
const worded = (text) => /\p{L}{2,}/u.test(text);

/** The first class that says what a thing is, not whether it's odd or even. */
function classOf(el) {
  for (const cls of el.classes) {
    const bare = cls.replace(/[-_]?\d+/g, "");
    if (bare !== "" && !/^(?:.*[-_])?(?:odd|even|first|last|alt|alternate|clearfix|clear|fix|new|unread|online|offline|cf)$/i.test(bare)) return bare;
  }
  return "";
}

// ---- one page ----

/** Everything the page says that needs no knowledge of the site. */
class Sheet {
  constructor(page) {
    this.url = page.url ?? "";
    this.tree = page.tree ?? parseHtml(page.html ?? "");
    this.base = this.url || "http://saved.invalid/";
    this.own = this.url ? readAddress(this.url, this.url) : { shape: "", slots: [], local: true };
    this.info = new Map(); // El -> { at, end, len, text, step }
    this.links = [];
    this.linkAt = new Map();
    this.measure(this.tree, 0);
  }

  measure(root) {
    let clock = 0;
    const visit = (el, unread) => {
      const info = { at: clock, end: 0, len: 0, text: "", step: "", dated: false };
      clock += 1;
      this.info.set(el, info);
      const seen = new Map();
      let text = "";
      for (const kid of el.kids) {
        if (typeof kid === "string") {
          if (!unread) { info.len += kid.length; if (kid.length < 400 && maybeDate(kid)) info.dated = true; if (text.length < 500) text += kid; }
          continue;
        }
        const same = (seen.get(kid.name) ?? 0) + 1;
        seen.set(kid.name, same);
        const sub = visit(kid, unread || UNREAD.has(kid.name));
        const cls = classOf(kid);
        sub.step = cls ? `${kid.name}.${cls}` : `${kid.name}:${same}`;
        info.len += sub.len;
        if (sub.dated) info.dated = true;
        if (text.length < 500) text += /^(?:a|b|i|u|s|em|strong|span|font|small|big|abbr|time|sup|sub|cite|code|label|bdi)$/.test(kid.name) ? sub.text : ` ${sub.text} `;
      }
      info.text = text.length > 500 ? text : text.replace(/\s+/g, " ");
      info.end = clock;
      if (!unread && (el.attrs.datetime || el.attrs.title || el.attrs["data-time"] || el.attrs["data-timestamp"] || el.attrs["data-unix"] || el.attrs["data-epoch"] || el.attrs.itemprop)) info.dated = true;
      if (el.name === "a" && el.attr("href") !== "") this.addLink(el, info);
      return info;
    };
    visit(root, false);
  }

  addLink(el, info) {
    const to = readAddress(el.attr("href"), this.base);
    if (to === null) return;
    const link = { el, to, text: info.text.trim(), at: info.at };
    this.links.push(link);
    this.linkAt.set(el, link);
  }

  text(el) { return this.info.get(el).text.trim(); }
  step(el) { return this.info.get(el).step; }
  inside(el, box) { const a = this.info.get(el); const b = this.info.get(box); return a.at >= b.at && a.end <= b.end; }

  /** Every number that could be a post's or a topic's: key -> [{ el, value }]. */
  markers() {
    const found = new Map();
    const put = (key, el, value) => getOr(found, key, () => []).push({ el, value });
    for (const el of this.info.keys()) {
      if (el.up === null || UNREAD.has(el.name)) continue;
      const spot = () => `${el.name}.${classOf(el)}|${el.up.name}.${classOf(el.up)}`;
      for (const attr in el.attrs) {
        const wanted = attr === "id" || (attr === "name" && el.name === "a") || (attr.startsWith("data-") && /^\d{1,12}$/.test(el.attrs[attr]) && /id$|post|num|entry|msg/.test(attr));
        if (!wanted || el.attrs[attr].length > 80) continue;
        const m = /^(.*?)(\d{1,12})(\D*)$/.exec(el.attrs[attr]);
        if (m) put(`@${attr}=${m[1].replace(/\d+/g, "#")}#${m[3]}|${spot()}`, el, String(Number(m[2])));
      }
    }
    for (const { el, to } of this.links) {
      if (!to.local) continue;
      for (const { slot, value } of to.slots) if (/^\d+$/.test(value)) put(`>${slot}|${el.name}.${classOf(el)}|${el.up.name}.${classOf(el.up)}`, el, value);
    }
    return found;
  }

  /** The blocks around markers: for each the roots it is made of. `known` is
   *  what the site taught about this key: { up, rows, before }. */
  blocks(marks, known) {
    const holds = new Map();
    for (const { el } of marks) for (let at = el; at; at = at.up) holds.set(at, (holds.get(at) ?? 0) + 1);
    let up = Infinity;
    if (marks.length > 1) {
      for (const { el } of marks) {
        let h = -1;
        for (let at = el; at && holds.get(at) === 1; at = at.up) h += 1;
        up = Math.min(up, h);
      }
    }
    if (up < 0) return null; // one marker inside the other
    if (known && known.up <= up) up = known.up;
    if (up === Infinity) up = this.climb(marks[0].el);
    const roots = marks.map(({ el }) => { let at = el; for (let i = 0; i < up && at.up?.up; i += 1) at = at.up; return at; });
    let rows = 1;
    let before = 0;
    const parent = roots[0].up;
    // Line breaks and empty rows between posts belong to none.
    const solid = (el) => el.elements.filter((kid) => holds.has(kid) || this.text(kid) !== "");
    const kids = parent ? solid(parent) : [];
    const index = new Map(kids.map((kid, i) => [kid, i]));
    if (roots.length > 1 && roots.every((root) => root.up === parent)) {
      const gaps = roots.slice(1).map((root, i) => index.get(root) - index.get(roots[i])).sort((a, b) => a - b);
      rows = gaps[gaps.length >> 1];
      if (rows > 1 && rows < 12) before = this.offset(kids, roots.map((root) => index.get(root)), rows);
      else rows = 1;
    } else if (known) ({ rows, before } = known);
    const list = roots.map((root, i) => {
      if (rows === 1 || root.up === null) return [root];
      const own = root.up === parent ? kids : solid(root.up);
      const at = root.up === parent ? index.get(root) : own.indexOf(root);
      const next = roots[i + 1]?.up === root.up ? own.indexOf(roots[i + 1]) - before : at - before + rows;
      return own.slice(Math.max(0, at - before), Math.max(at + 1, Math.min(next, at - before + rows + 2)));
    });
    return { up, rows, before, list };
  }

  /** A page with one post: how far up from its number the post reaches. */
  climb(el) {
    let h = 0;
    for (let at = el; at.up?.up && at.name !== "body"; at = at.up, h += 1) {
      const { len } = this.info.get(at);
      if (len < 40) continue;
      if (this.datesIn(at).length > 0) return h;
    }
    return h;
  }

  /** Rows that belong to one post: how many of them come before its marker? */
  offset(kids, at, rows) {
    const look = (i) => (kids[i] ? `${kids[i].name}.${classOf(kids[i])}(${kids[i].elements.slice(0, 5).map((kid) => `${kid.name}.${classOf(kid)}${kid.attr("rowspan")}${kid.attr("colspan")}`).join()})` : null);
    let best = 0;
    let top = -1;
    for (let before = 0; before < rows; before += 1) {
      let score = 0;
      for (let j = -before; j < rows - before; j += 1) {
        const looks = new Map();
        for (const i of at) if (look(i + j) !== null) add(looks, look(i + j));
        score += Math.max(0, ...looks.values());
      }
      if (score > top) { top = score; best = before; }
    }
    return best;
  }

  /** Dates in an element, each in the smallest element that says all of it. */
  datesIn(box) {
    this.dates ??= this.allDates();
    return this.dates.filter(({ el }) => this.inside(el, box));
  }

  allDates() {
    const found = new Map();
    const said = new Map();
    for (const el of [...this.info.keys()].reverse()) { // the innermost first
      const info = this.info.get(el);
      if (!info.dated || UNREAD.has(el.name) || el.up === null || info.len > 2000) continue;
      const kids = el.elements.filter((kid) => said.has(kid));
      const best = kids.map((kid) => said.get(kid)).reduce((a, b) => (a && a.text.length >= b.text.length ? a : b), null);
      const same = kids.length === 1 && this.info.get(kids[0]).text.trim() === info.text.trim();
      const date = info.len <= 300 && !same ? findDate(info.text) : null;
      const raw = { ...(date && { text: date.text }) };
      const iso = el.attr("datetime") || (el.attr("itemprop").startsWith("date") && el.attr("content"));
      if (iso && /^\d{4}-\d\d-\d\dT/.test(iso)) raw.iso = iso;
      for (const attr of ["data-time", "data-timestamp", "data-unix", "data-epoch"]) if (/^\d{9,13}$/.test(el.attr(attr))) raw.unix = Number(el.attr(attr).slice(0, 10));
      const title = el.attr("title").length < 80 && maybeDate(el.attr("title")) ? findDate(el.attr("title")) : null;
      const byTitle = Boolean(title?.time && !date?.time && !best?.time);
      if (byTitle) raw.text = title.text;
      const own = raw.iso || raw.unix || byTitle;
      if (own || (date && !best?.raw.iso && !best?.raw.unix && date.text.length > (best?.text.length ?? 0))) {
        // This one says more than the ones inside it that it repeats.
        for (const kid of kids) if (own || (raw.text ?? "").includes(said.get(kid).text)) found.delete(said.get(kid).el);
        const entry = { el, raw, time: Boolean(own || date.time), text: raw.text ?? raw.iso ?? String(raw.unix) };
        found.set(el, entry);
        said.set(el, entry);
      } else if (best) said.set(el, best);
    }
    return [...found.values()].sort((a, b) => this.info.get(a.el).at - this.info.get(b.el).at);
  }

  /** Looks at the blocks: what each holds, and where (a "spot": the way to it
   *  from the block's top, by tag and class). */
  study(list) {
    const words = new Map();
    const blocks = list.map((roots, i) => {
      const block = { roots, spots: new Map(), boxes: new Map(), names: [], nums: [], dates: [], own: new Map() };
      const texts = [];
      const visit = (el, spot, linked) => {
        if (UNREAD.has(el.name)) return;
        const info = this.info.get(el);
        if (!block.spots.has(spot)) block.spots.set(spot, el);
        block.own.set(el, spot);
        const say = this.text(el);
        const short = say !== "" && say.length <= 60;
        const outer = el.up && this.info.get(el.up).text.trim() === say && !roots.includes(el);
        if (short && !outer) this.note(block, el, spot, say);
        let k = 0;
        for (const kid of el.kids) {
          if (typeof kid !== "string") {
            visit(kid, `${spot}>${this.step(kid)}`, linked || kid.name === "a");
            continue;
          }
          const own = kid.replace(/\s+/g, " ").trim();
          if (own === "") continue;
          k += 1;
          texts.push({ el, own, linked });
          if (own.length <= 60 && worded(own) && !BY.test(own) && !maybeDate(own) && el.elements.length > 0) block.names.push({ el, spot: `${spot}>#${k}`, text: own, link: null });
          for (const word of new Set(own.match(/[\p{L}\p{M}]{2,}[\p{L}\p{N}]*/gu) ?? [])) {
            const seen = words.get(word);
            if (seen === undefined) words.set(word, { last: i, n: 1 });
            else if (seen.last !== i) { seen.last = i; seen.n += 1; }
          }
        }
        if (info.len > 0 && !TEXTUAL.has(el.name)) block.boxes.set(spot, { el, len: info.len, fresh: 0 });
      };
      roots.forEach((root, j) => visit(root, roots.length === 1 ? "=" : `=${j}`, root.name === "a"));
      for (const root of roots) for (const date of this.datesIn(root)) block.dates.push({ ...date, spot: block.own.get(date.el) });
      block.texts = texts;
      return block;
    });
    const rare = 1 + Math.floor(list.length * 0.1);
    for (const block of blocks) {
      block.fresh = 0;
      for (const { el, own, linked } of block.texts) {
        let fresh = 0;
        for (const word of own.match(/[\p{L}\p{M}]{2,}[\p{L}\p{N}]*/gu) ?? []) if (words.get(word).n <= rare) fresh += word.length;
        if (linked) fresh *= 0.2;
        if (list.length === 1) fresh *= 0.3;
        if (fresh === 0) continue;
        block.fresh += fresh;
        for (let at = el; at && block.own.has(at); at = at.up) {
          const box = block.boxes.get(block.own.get(at));
          if (box?.el === at) box.fresh += fresh;
        }
      }
      delete block.texts;
    }
    return blocks;
  }

  note(block, el, spot, say) {
    const num = /^[#№(]?\s?(\d{1,3}(?:[.,\u00a0 ]\d{3})*|\d{1,7})\s?[.):]?$/.exec(say);
    if (num) { block.nums.push({ el, spot, value: Number(num[1].replace(/\D/g, "")) }); return; }
    if ((!worded(say) && !/^[\p{L}\p{N}]/u.test(say)) || BY.test(say)) return;
    if (findDate(say)) return;
    const a = el.name === "a" ? el : el.first("a");
    const link = a && this.text(a) === say ? this.linkAt.get(a) ?? null : null;
    block.names.push({ el, spot, text: say, link });
  }
}

// ---- a kind of block, over the whole site ----

class Kind {
  constructor(key) {
    this.key = key;
    this.pages = 0;
    this.n = 0;
    this.clashes = 0;
    this.swallows = 0;
    this.shapes = new Map();
    this.boxes = new Map();
    this.names = new Map();
    this.dates = new Map();
    this.nums = new Map();
    this.titled = 0;
    this.titles = new Set();
    this.values = new Set();
    this.counting = 0;
    this.members = 0;
    this.sigs = new Map();
  }

  take(cut, blocks, marks) {
    this.pages += 1;
    this.n += blocks.length;
    if (blocks.length > 1) add(this.shapes, `${cut.up},${cut.rows},${cut.before}`, blocks.length);
    if (marks.every(({ value }, i) => Number(value) === Number(marks[0].value) + i) && Number(marks[0].value) <= 1) this.counting += 1;
    blocks.forEach((block, i) => {
      if (block.names.some(({ link }) => link && MEMBER.test(link.to.path) && link.to.slots.at(-1)?.value === marks[i].value)) this.members += 1;
      for (const [spot, { fresh, len }] of block.boxes) {
        const box = getOr(this.boxes, spot, () => ({ n: 0, fresh: 0, len: 0 }));
        box.n += 1; box.fresh += Math.min(fresh, 600); box.len += len;
      }
      const once = new Set();
      for (const { spot, text, link } of block.names) {
        if (once.has(spot)) continue;
        once.add(spot);
        const name = getOr(this.names, spot, () => ({ n: 0, texts: new Map(), hrefs: new Map(), links: 0, member: 0, slots: new Map() }));
        name.n += 1;
        add(name.texts, text);
        if (link) {
          name.links += 1;
          add(name.hrefs, link.el.attr("href").replace(/([?&;])(?:s|sid|phpsessid)=[^&;]*/gi, "$1"));
          if (MEMBER.test(link.to.path)) name.member += 1;
          for (const { slot, value } of link.to.slots) if (/^\d+$/.test(value)) add(getOr(name.slots, slot, () => new Map()), value);
        }
      }
      once.clear();
      for (const { spot, time, text } of block.dates) {
        if (once.has(spot)) continue;
        once.add(spot);
        const date = getOr(this.dates, spot, () => ({ n: 0, time: 0, texts: new Map() }));
        date.n += 1; if (time) date.time += 1; add(date.texts, text);
      }
      if (blocks.length > 1) {
        for (const { spot, value } of block.nums) {
          const next = (blocks[i + 1] ?? blocks[i - 1]).nums.find((num) => num.spot === spot);
          const num = getOr(this.nums, spot, () => ({ n: 0, runs: 0 }));
          num.n += 1;
          if (next && next.value - value === (blocks[i + 1] ? 1 : -1)) num.runs += 1;
        }
      }
    });
    // A row of a list leads to a place of its own, under that place's name.
    const titles = new Set();
    for (const block of blocks) {
      const title = block.names.find(({ link }) => link && worded(link.text) && link.to.local && link.to.slots.length > 0 && !MEMBER.test(link.to.path) && !titles.has(unnumbered(link.text)));
      if (title) titles.add(unnumbered(title.text));
    }
    if (blocks.length > 1) this.titled += titles.size;
    for (const title of titles) if (this.titles.size < CAP) this.titles.add(title);
    for (const { value } of marks) if (this.values.size < CAP) this.values.add(value);
  }

  /** What is where in these blocks, by the whole site's vote. */
  settle() {
    const { n } = this;
    const cover = (thing) => Math.min(1, thing.n / n);
    this.known = null;
    const shape = most(this.shapes);
    if (shape) { const [up, rows, before] = shape.split(",").map(Number); this.known = { up, rows, before }; }
    this.date = null;
    let top = 0;
    for (const [spot, date] of this.dates) {
      const differ = date.texts.size / Math.min(date.n, CAP);
      const score = cover(date) ** 2 * (0.5 + date.time / date.n) * (0.3 + differ);
      if (cover(date) >= 0.6 && score > top * 1.02) { top = score; this.date = spot; }
    }
    const holds = (box, thing) => thing !== null && (thing === box || thing.startsWith(`${box}>`));
    // The text: the box with the most words of its own, date and name outside.
    const boxes = [...this.boxes].filter(([, box]) => cover(box) >= 0.7).sort((a, b) => b[1].fresh - a[1].fresh || b[0].length - a[0].length);
    const pick = (free) => {
      const first = boxes.find(([spot]) => free.every((thing) => !holds(spot, thing)));
      if (!first) return null;
      let [spot, box] = first;
      for (;;) {
        const inner = boxes.find(([at, sub]) => at.startsWith(`${spot}>`) && !at.slice(spot.length + 1).includes(">") && sub.fresh >= box.fresh * 0.9 && sub.n >= box.n * 0.95 && !/>span:\d+$/.test(at));
        if (!inner) return { spot, ...box };
        [spot, box] = inner;
      }
    };
    const all = Math.max(0, ...boxes.map(([, box]) => box.fresh));
    this.name = this.pickName(cover);
    let body = pick([this.date, this.name]);
    this.mixed = false;
    if (!body || body.fresh < all * 0.5) { const wide = pick([]); if (wide && wide.spot !== this.name && wide.spot !== this.date) { body = wide; this.mixed = true; } }
    this.body = body?.spot ?? null;
    this.fresh = body ? body.fresh / n : 0;
    // The other spots a name may sit in: a guest's has no link.
    this.nameSpots = this.name === null ? [] : [this.name];
    if (this.name !== null) {
      const near = this.name.slice(0, this.name.lastIndexOf(">"));
      const rest = [...this.names].filter(([spot, name]) => spot !== this.name && spot.startsWith(near) && !holds(this.body ?? "?", spot) && name.n <= n - this.names.get(this.name).n + 2);
      rest.sort((a, b) => b[1].n - a[1].n);
      this.nameSpots.push(...rest.slice(0, 4).map(([spot]) => spot));
      if (this.names.has(near)) this.nameSpots.push(near); // the bare name of a guest: "Pim", not "<a>Pim</a> [PM]"
      const name = this.names.get(this.name);
      this.linked = name.links / name.n > 0.5;
      this.memberSlot = [...name.slots].sort((a, b) => b[1].size - a[1].size)[0]?.[0] ?? null;
    }
    this.number = null;
    for (const [spot, num] of this.nums) if (num.n >= n * 0.5 && num.runs >= num.n * 0.9 && num.n > 3) { this.number = spot; break; }
    this.fixed = [...this.boxes].filter(([spot, box]) => this.body !== null && spot.startsWith(`${this.body}>`) && n >= 5 && cover(box) >= 0.8 && box.fresh / box.n < 0.3 && box.len / box.n < 200).map(([spot]) => spot);
    // As many names as rows are titles; a few that come back are people.
    const lists = this.titled >= n * 0.6 && n > 1 && this.titles.size >= this.values.size * 0.5;
    const counted = this.counting > this.pages * 0.6 && this.pages > 1;
    this.lone = this.pages === n; // always the only one on its page
    this.posts = this.date !== null && this.name !== null && this.body !== null && !counted && this.members < n * 0.6 && this.clashes + this.swallows <= this.pages * 0.1 && this.fresh >= (this.lone ? 2.5 : 6) && !(lists && this.fresh < 150);
    this.score = this.posts ? this.fresh * n * (this.key.startsWith("@") ? 1.5 : 1) * (this.counting > 0 && this.counting === this.pages ? 0.1 : 1) : 0;
  }

  pickName(cover) {
    let best = null;
    let top = 0;
    const beside = new Map(); // place -> the most that anything in it was there
    for (const [spot, { n }] of this.names) { const place = spot.slice(0, spot.lastIndexOf(">")); beside.set(place, Math.max(n, beside.get(place) ?? 0)); }
    for (const [spot, name] of this.names) {
      // Links to people that only some pages have: visitors may see the bare name, members the link.
      const isPeople = name.member > name.n * 0.9 && name.links === name.n && cover(name) >= 0.25;
      const there = isPeople ? cover({ n: beside.get(spot.slice(0, spot.lastIndexOf(">"))) }) : cover(name);
      if (there < 0.5) continue;
      const differ = name.texts.size;
      if (differ === 1 && name.n > 3 && name.member === 0) continue;
      let score = 1 + 3 * (name.member / name.n);
      if (name.links > 0) score += 2 * (name.links / name.n) * (Math.min(differ, name.hrefs.size) / Math.max(differ, name.hrefs.size)) ** 2;
      if (NAME_HINT.test(spot)) score += 1.5;
      if (differ > 2) score += 1;
      let letters = 0; let odd = 0; let total = 0;
      for (const [text, count] of name.texts) { total += count; letters += count * Math.min(3, text.length); if (/[:!?]|\d{3,}.*\d/.test(text)) odd += count; }
      if (letters / total < 2) score *= 0.3;
      if (odd > total * 0.5) score *= 0.2;
      if (differ > total * 0.95 && total > 20) score *= 0.5;
      score *= there;
      if (score > top * 1.01) { top = score; best = spot; }
    }
    return top >= 1.5 ? best : null;
  }
}

// ---- the site ----

export class GenericReader {
  constructor() {
    this.kinds = new Map();
    this.pages = 0;
    this.records = [];
    this.linkTexts = new Map(); // slot -> value -> text -> n
    this.linkPages = new Map(); // address -> pages that link it
    this.titleParts = new Map();
    this.pagers = new Map(); // slot -> step -> n
    this.shapes = new Map(); // page shape -> its lines, to know an empty page
    this.tails = new Map();
    this.ready = false;
  }

  /** Sees one page of the site. Call it with all of them before `read`. */
  learn(page) {
    this.ready = false;
    this.pages += 1;
    const sheet = new Sheet(page);
    const { own } = sheet;
    const title = sheet.tree.first("title")?.kids.join("") ?? "";
    for (const part of new Set(titleParts(title).flatMap((one) => [one, one.split(": ")[0]]))) add(this.titleParts, part);
    const here = new Set();
    for (const { to, text } of sheet.links) {
      if (!to.local) continue;
      if (!here.has(to.path)) { here.add(to.path); add(this.linkPages, to.path); }
      for (const [i, { slot, value }] of to.slots.entries()) {
        const num = /^\d{1,5}$/.test(text) ? Number(text) : 0;
        if (num > 1 && /^\d+$/.test(value)) {
          const step = Number(value) / (num - 1);
          if (num > 1900 && num < 2100) add(getOr(this.pagers, slot, () => new Map()), "no"); // years, not pages
          else if (Number(value) === num) add(getOr(this.pagers, slot, () => new Map()), "1");
          else if (Number.isInteger(step) && step >= 5 && step <= 200) add(getOr(this.pagers, slot, () => new Map()), String(step));
          else add(getOr(this.pagers, slot, () => new Map()), "no");
        }
        if (i === to.slots.length - 1 || to.slots.length < 3) {
          const texts = getOr(this.linkTexts, slot, () => new Map());
          if (worded(text) && !(to.hash && to.path === own.path) && text.length <= 200 && (texts.has(value) || texts.size < CAP)) add(getOr(texts, value, () => new Map()), text);
        }
      }
    }
    if (aboutMember(own)) return; // a member's page may list posts: they're no topic
    const record = { shape: own.shape, slots: own.slots, lists: [], ids: null, rows: null };
    let bestRows = 0;
    const lone = [];
    const many = [];
    for (const { key, marks, cut, blocks, first } of this.cutUp(sheet)) {
      const kind = getOr(this.kinds, key, () => new Kind(key));
      if (blocks === null) { kind.clashes += 1; continue; }
      if (blocks.length === 1) lone.push([kind, cut.list[0]]);
      else if (blocks.filter((block) => block.dates.length > 0 && block.fresh > 0).length >= blocks.length * 0.6) many.push(cut.list[0][0]);
      kind.take(cut, blocks, marks);
      const fresh = blocks.reduce((sum, block) => sum + (block.dates.length > 0 ? block.fresh : 0), 0) * (key.startsWith("@") ? 1.5 : 1);
      const ids = marks.map(({ value }) => value);
      const twin = record.lists.find((list) => list.ids.length === ids.length && list.ids.every((value, i) => value === ids[i]));
      if (twin) { twin.keys.push(key); twin.fresh = Math.max(twin.fresh, fresh); } else if (fresh > 0) record.lists.push({ ids, keys: [key], fresh });
      if (key.startsWith(">")) {
        const slot = key.slice(1, key.indexOf("|"));
        const titles = blocks.map((block, i) => block.names.find(({ link }) => link && worded(link.text) && !MEMBER.test(link.to.path) && link.to.slots.some((one) => one.slot === slot && one.value === marks[i].value)));
        const n = new Set(titles.filter(Boolean).map(({ text }) => text)).size;
        if (n > bestRows) {
          bestRows = n;
          record.rows = { slot, list: marks.map(({ value }, i) => ({ value, nums: columns(blocks[i]) })) };
        }
      }
      if (first) blocks.forEach((block, i) => this.noteTail(block, marks[i].value));
    }
    // One block around several others is the page, not a post.
    for (const [kind, roots] of lone) if (many.some((el) => roots.some((root) => root !== el && sheet.inside(el, root)))) kind.swallows += 1;
    record.lists = record.lists.sort((a, b) => b.fresh - a.fresh).slice(0, 4);
    this.records.push(record);
    getOr(this.shapes, own.shape, () => ({ n: 0, len: 0 })).n += 1;
  }

  /** A signature: the same last lines under several texts of one person. */
  noteTail(block, id) {
    for (const [spot, { el }] of tailBoxes(block)) {
      const text = this.sheetText(el);
      if (text.length < 3 || text.length > 300 || spot.length < 3) continue;
      const last = el.up?.kids.findLast((kid) => typeof kid !== "string" || kid.trim() !== "");
      if (last !== el) continue;
      const key = `${spot}\n${text}`;
      if (!this.tails.has(key) && this.tails.size >= CAP * 10) continue;
      const ids = getOr(this.tails, key, () => new Set());
      if (ids.size < 3) ids.add(id);
    }
  }

  sheetText(el) { return el.kids.length > 60 ? "" : el.text; }

  /** The page's possible kinds of blocks, best numbers first. */
  * cutUp(sheet) {
    const seen = new Map();
    const keys = [...sheet.markers()].map(([key, marks]) => {
      const values = new Map();
      for (const mark of marks) if (!values.has(mark.value)) values.set(mark.value, mark);
      return { key, marks: [...values.values()], all: marks.length };
    }).filter(({ marks, all }) => all <= marks.length * 1.2 && marks.length <= 2000);
    const rank = (key) => (key.startsWith("@id") || key.startsWith("@name") ? 0 : key.startsWith("@") ? 1 : 2);
    keys.sort((a, b) => b.marks.length - a.marks.length || rank(a.key) - rank(b.key));
    let done = 0;
    for (const { key, marks } of keys) {
      if (marks.length === 1 && key.startsWith(">")) continue;
      if (key.startsWith(">") && prior(key.slice(1, key.indexOf("|"))) === -5) continue; // a member's number is no post's
      const known = this.kinds.get(key)?.known ?? null;
      const cut = sheet.blocks(marks, known);
      if (cut === null) { yield { key, marks, cut, blocks: null }; continue; }
      const id = `${sheet.info.get(cut.list[0][0]).at}-${sheet.info.get(cut.list.at(-1).at(-1)).end}-${marks.length}`;
      let twin = seen.get(id);
      if (twin === undefined) {
        const len = cut.list.reduce((sum, roots) => sum + roots.reduce((n, root) => n + sheet.info.get(root).len, 0), 0);
        if (len < marks.length * 12) continue;
        if (done >= MAX_KEYS && marks.length < 3) continue;
        done += 1;
        twin = { n: 0, blocks: sheet.study(cut.list) };
        seen.set(id, twin);
      }
      twin.n += 1;
      if (twin.n <= 5) yield { key, marks, cut, blocks: twin.blocks, first: twin.n === 1 };
    }
  }

  // ---- the site's vote ----

  settle() {
    if (this.ready) return;
    this.ready = true;
    for (const kind of this.kinds.values()) kind.settle();
    // Next to the real posts, a list with a few words per row is no post.
    for (const lone of [true, false]) {
      const same = [...this.kinds.values()].filter((kind) => kind.posts && kind.lone === lone);
      const best = same.reduce((a, b) => (b.score > a.score ? b : a), { score: 0, fresh: 0 });
      for (const kind of same) if (kind.fresh < 0.25 * best.fresh) { kind.posts = false; kind.score = 0; }
    }
    // One page alone, with one block: only a number that says it's a post's.
    if (this.pages === 1) for (const kind of this.kinds.values()) if (kind.lone && !/(?:^@\w+=|[^a-z])p(?:id)?[-_]?#|post|msg|mess|comment|entry|reply|article/i.test(kind.key.split("|")[0])) kind.posts = false;
    for (const record of this.records) record.ids = record.lists.filter(({ keys }) => keys.some((key) => this.kinds.get(key).posts)).sort((a, b) => b.ids.length - a.ids.length || b.fresh - a.fresh)[0]?.ids ?? null;
    this.pageStep = new Map();
    for (const [slot, steps] of this.pagers) {
      const step = most(steps);
      let all = 0;
      for (const n of steps.values()) all += n;
      if (step !== "no" && steps.get(step) >= all * 0.8 && prior(slot) < 2) this.pageStep.set(slot, Number(step));
    }
    this.settleTopics();
    this.settleBoards();
    this.settleCounts();
    this.siteName = [...this.titleParts].filter(([, n]) => n >= this.pages * 0.6 && this.pages > 2).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  }

  /** Which number in an address is the topic's? The one that is always the
   *  same for one post. A post's own number changes with every link to it. */
  settleTopics() {
    const pages = this.records.filter(({ ids }) => ids !== null);
    const slots = new Map();
    for (const { slots: own, ids } of pages) {
      for (const [i, { slot, value }] of own.entries()) {
        if (i > 0 && /^(?:19|20)\d\d$/.test(value)) break; // "…/2007/12" is a jump to a month
        if (this.pageStep.has(slot) || value === "0") continue;
        const seen = getOr(slots, slot, () => ({ slot, of: new Map(), values: new Set(), clash: 0, n: 0, atPost: 0, pages: 0, top: 0 }));
        seen.values.add(value);
        seen.top = Math.max(seen.top, Number(value) || 0);
        seen.pages += 1;
        if (ids.includes(value) && (ids.length === 1 || ids[0] !== value || prior(slot) === -4)) seen.atPost += 1;
        for (const id of ids) {
          seen.n += 1;
          if (!seen.of.has(id)) seen.of.set(id, value);
          else if (seen.of.get(id) !== value) seen.clash += 1;
        }
      }
    }
    // What only some of a topic's pages have, after its number, is a detail of
    // it: "/79-my-cat" and "/79-my-cat/2".
    for (const slot of [...slots.keys()]) {
      if (prior(slot) >= 2) continue;
      const having = pages.filter(({ slots: own }) => own.some((one) => one.slot === slot));
      const outer = having[0].slots.map((one) => one.slot).filter((other) => slot.startsWith(`${other}#`));
      if (outer.some((other) => pages.filter(({ slots: own }) => own.some((one) => one.slot === other)).length > having.length)) slots.delete(slot);
    }
    this.postSlots = new Set();
    let good = [];
    for (const seen of slots.values()) {
      seen.score = prior(seen.slot) + (seen.values.size >= 3 ? Math.log2(seen.values.size) : 0);
      if (seen.clash > seen.n * 0.05 || (seen.atPost > seen.pages * 0.5 && prior(seen.slot) < 2)) this.postSlots.add(seen.slot);
      else good.push(seen);
    }
    good.sort((a, b) => b.score - a.score || b.top - a.top); // there are more topics than boards
    this.topicSlots = new Map(); // slot -> true
    this.topicOf = new Map(); // post -> topic
    const taken = new Set();
    for (const seen of good) {
      // Two numbers in one address: the finer one is the topic, not the board.
      if (pages.some(({ slots: own }) => own.some(({ slot }) => slot === seen.slot) && own.some(({ slot }) => taken.has(slot)))) continue;
      let agree = 0; let differ = 0;
      for (const [id, value] of seen.of) if (this.topicOf.has(id)) { if (this.topicOf.get(id) === value) agree += 1; else differ += 1; }
      if (differ > agree) {
        // Two readings of one post: the one that holds more posts is the topic.
        const size = (s) => s.of.size / s.values.size;
        const rival = good.find((other) => taken.has(other.slot));
        if (size(seen) <= size(rival)) { this.postSlots.add(seen.slot); continue; }
        this.topicOf.clear();
        for (const slot of taken) this.postSlots.add(slot);
        taken.clear();
      }
      taken.add(seen.slot);
      for (const [id, value] of seen.of) if (!this.topicOf.has(id)) this.topicOf.set(id, value);
    }
    for (const slot of taken) this.topicSlots.set(slot, true);
    if (taken.size === 0) {
      // Every page was saved by a post's address: the links name the topic.
      const linked = [...this.linkTexts].filter(([slot]) => prior(slot) >= 2 && !this.pageStep.has(slot) && !this.postSlots.has(slot));
      const best = linked.sort((a, b) => b[1].size - a[1].size)[0];
      if (best) this.topicSlots.set(best[0], true);
    }
    this.lengths = new Map();
    for (const topic of this.topicOf.values()) this.lengths.set(topic, (this.lengths.get(topic) ?? 0) + 1);
    this.dull = new Map(); // link texts that lead everywhere: "last post"
    for (const [slot, values] of this.linkTexts) {
      const spread = new Map();
      for (const texts of values.values()) for (const text of new Set([...texts.keys()].map(unnumbered))) add(spread, text);
      const dull = new Set([...spread].filter(([, n]) => n > Math.max(3, values.size * 0.1)).map(([text]) => text));
      this.dull.set(slot, { has: (text) => dull.has(unnumbered(text)) }); // "message #480" too
    }
  }

  settleBoards() {
    this.boardSlots = new Map();
    this.boardOf = new Map();
    const seen = new Map();
    for (const { slots, rows, ids } of this.records) {
      if (rows === null || rows.list.length === 0 || ids !== null) continue;
      if (this.topicSlots.size > 0 ? !this.topicSlots.has(rows.slot) && !this.postSlots.has(rows.slot) : prior(rows.slot) < 1) continue;
      for (const { slot, value } of slots) {
        if (this.pageStep.has(slot) || this.topicSlots.has(slot) || prior(slot) <= -4) continue;
        const one = getOr(seen, slot, () => ({ slot, values: new Map(), pages: 0 }));
        one.pages += 1;
        const list = getOr(one.values, value, () => new Set());
        for (const row of rows.list) list.add(row.value);
      }
    }
    for (const { slot, values } of seen.values()) {
      const slug = [...values.keys()].some((value) => !/^\d+$/.test(value));
      // A list of everything ("all topics") is no board: its topics are spread
      // over several others.
      for (const [value, list] of [...values].sort((a, b) => b[1].size - a[1].size)) {
        const others = [...values].filter(([other, topics]) => other !== value && [...list].some((topic) => topics.has(topic)));
        if (others.length > 1 && list.size > 2 && [...list].filter((topic) => others.some(([, topics]) => topics.has(topic))).length > list.size * 0.6) values.delete(value);
      }
      for (const [value, list] of values) {
        if (slug && MEMBER.test(slot)) continue;
        getOr(this.boardSlots, slot, () => new Set()).add(value);
        for (const topic of list) if (!this.boardOf.has(topic)) this.boardOf.set(topic, value);
      }
    }
    // No board page was saved: the address may still say it.
    if (this.boardSlots.size === 0) {
      const said = [...this.linkTexts.keys()].filter((slot) => prior(slot) === -1 && !this.topicSlots.has(slot) && !this.pageStep.has(slot));
      const finer = said.filter((slot) => !/cat/i.test(slot.slice(slot.lastIndexOf("?") + 1)));
      for (const slot of finer.length > 0 ? finer : said) this.boardSlots.set(slot, new Set());
    }
  }

  /** Which column counts the answers? The one that fits the topics we have. */
  settleCounts() {
    const spots = new Map();
    for (const { rows } of this.records) {
      if (rows === null || !this.topicSlots.has(rows.slot)) continue;
      for (const { value, nums } of rows.list) {
        const n = this.lengths.get(value);
        if (n === undefined) continue;
        for (const [spot, num] of nums) {
          const one = getOr(spots, spot, () => ({ n: 0, less: 0, same: 0 }));
          one.n += 1;
          if (num === n - 1) one.less += 1;
          if (num === n) one.same += 1;
        }
      }
    }
    this.countSpot = null;
    let top = 0;
    for (const [spot, { n, less, same }] of spots) {
      const hit = Math.max(less, same);
      if (n >= 3 && hit >= n * 0.7 && hit > top) { top = hit; this.countSpot = { spot, plus: less >= same ? 1 : 0 }; }
    }
  }

  // ---- reading ----

  read(page) {
    if (this.pages === 0) this.learn(page);
    this.settle();
    const sheet = new Sheet(page);
    const facts = { engine: "generic", kind: "other", ...signIn(sheet) };
    if (this.siteName) facts.siteName = this.siteName;
    const zone = zoneOf(sheet);
    if (zone) facts.zone = zone;
    if (aboutMember(sheet.own)) return facts;
    const found = this.findPosts(sheet);
    if (found && this.oneTopic(sheet, found.posts)) return this.readTopic(sheet, facts, found);
    if (found) return facts;
    return this.readLists(sheet, facts);
  }

  /** The posts, by the best kind of block on this page. Another kind fills in
   *  what that one lacks: some themes give the first post no anchor. */
  findPosts(sheet) {
    const kinds = [...this.known(sheet)].sort((a, b) => b.kind.score - a.kind.score);
    const found = new Map();
    const taken = [];
    for (const { kind, marks, cut } of kinds) {
      const spare = cut.list.map((roots, i) => ({ roots, id: marks[i].value, main: roots.find((root) => sheet.inside(marks[i].el, root)) })).filter(({ main, id }) => !found.has(id) && !taken.some((el) => sheet.inside(el, main) || sheet.inside(main, el)));
      if (spare.length === 0) continue;
      const blocks = sheet.study(spare.map(({ roots }) => roots));
      blocks.forEach((block, i) => {
        const post = this.readPost(sheet, kind, block, spare[i].id);
        if (!post) return;
        found.set(post.id, { post, block, at: sheet.info.get(post.body).at });
        taken.push(...block.roots);
      });
    }
    if (found.size === 0) return null;
    const list = [...found.values()].sort((a, b) => a.at - b.at);
    return { posts: list.map(({ post }) => post), blocks: list.map(({ block }) => block) };
  }

  * known(sheet) {
    for (const [key, marks] of sheet.markers()) {
      const kind = this.kinds.get(key);
      if (!kind?.posts) continue;
      const values = new Map();
      for (const mark of marks) if (!values.has(mark.value)) values.set(mark.value, mark);
      const own = [...values.values()];
      const cut = sheet.blocks(own, kind.known);
      if (cut !== null) yield { kind, marks: own, cut };
    }
  }

  readPost(sheet, kind, block, id) {
    const date = block.dates.find(({ spot }) => spot === kind.date) ?? block.dates.filter(({ spot }) => kind.date.endsWith(spot?.slice(spot.lastIndexOf(">")) ?? "?"))[0];
    if (!date) return null;
    let body = block.boxes.get(kind.body)?.el ?? block.spots.get(kind.body);
    if (!body) {
      const holds = (el) => sheet.inside(date.el, el);
      body = [...block.boxes.values()].filter(({ el, len }) => len > 0 && !holds(el)).sort((a, b) => b.fresh - a.fresh)[0]?.el;
      if (!body) return null;
    }
    const name = kind.nameSpots.map((spot) => block.names.find((one) => one.spot === spot)).find((one) => one && !sheet.inside(one.el, body));
    if (!name) return null;
    const author = { name: name.text };
    const memberId = name.link?.to.slots.find(({ slot }) => slot === kind.memberSlot)?.value ?? null;
    if (memberId !== null && memberId !== "0") author.id = memberId;
    else if (kind.linked && !name.link) author.guest = true;
    const post = { id, author, at: date.raw, body };
    if (kind.number !== null) { const num = block.nums.find(({ spot }) => spot === kind.number); if (num) post.number = num.value; }
    const drop = kind.fixed.map((spot) => block.spots.get(spot)).filter((el) => el && sheet.inside(el, body));
    if (kind.mixed) drop.push(date.el, name.el);
    this.readTail(sheet, block, post, drop);
    const edited = this.editedAt(sheet, kind, block, post, date, drop);
    if (edited) post.edited = edited;
    if (drop.length > 0) post.drop = [...new Set(drop)].filter((el) => el !== body);
    const quotes = this.quotesIn(sheet, body, id);
    if (quotes.length > 0) post.quotes = quotes;
    const files = this.filesIn(sheet, block, body);
    if (files.length > 0) post.attachments = files;
    return post;
  }

  /** The signature at the end of the text, if it's in there. */
  readTail(sheet, block, post, drop) {
    for (const [spot, { el }] of tailBoxes(block)) {
      if (el === post.body || !sheet.inside(el, post.body) || drop.some((gone) => sheet.inside(el, gone))) continue;
      const marked = /(?:^|[-_\s])(?:sig|signature)(?:$|[-_\s\d])|signature/i.test(`${el.attr("class")} ${el.id}`);
      const last = el.up?.kids.findLast((kid) => typeof kid !== "string" || kid.trim() !== "") === el;
      const ruled = last && TEXTUAL.has(el.name) && /^\s*[-_–—]{10}/.test(el.text.slice(0, 40));
      if (marked || ruled || (last && this.sheetText(el).length > 2 && (this.tails.get(`${spot}\n${this.sheetText(el)}`)?.size ?? 0) > 2 && plain(post.body, [...drop, el]).trim() !== "")) drop.push(el);
    }
  }

  editedAt(sheet, kind, block, post, date, drop) {
    for (const { el, raw, time, spot, text } of block.dates.toReversed()) {
      if (el === date.el || text === date.text || !time) continue;
      if (!sheet.inside(el, post.body)) {
        if ((kind.dates.get(spot)?.n ?? 0) < kind.n * 0.6 && sheet.info.get(el).at > sheet.info.get(post.author.el ?? block.roots[0]).at) return raw;
        continue;
      }
      // Inside the text: only a short last line that names somebody.
      const line = el.up !== post.body && el !== post.body && el.closest("p, div, em, i, small, span") !== post.body ? el.closest("p, div") : el;
      const last = post.body.kids.findLast((kid) => (typeof kid === "string" ? kid.trim() !== "" : !drop.includes(kid)));
      if (line && line !== post.body && line.up === post.body && last === line && line.text.length < 160 && line.text.includes(post.author.name)) { drop.push(line); return raw; }
    }
    const lines = plain(post.body, drop).split("\n").map((s) => s.trim()).filter(Boolean);
    const end = lines.at(-1) ?? "";
    const said = lines.length > 1 && end.length < 160 && end.includes(post.author.name) ? findDate(end) : null;
    return said && (said.time || end.length < 80) ? { text: said.text } : null;
  }

  quotesIn(sheet, body, id) {
    const found = new Set();
    for (const { el, to } of sheet.links) {
      if (!to.local || !sheet.inside(el, body)) continue;
      const jump = /^[a-z_-]{0,12}(\d+)$/i.exec(to.hash)?.[1];
      const value = jump ?? to.slots.findLast(({ slot }) => this.postSlots.has(slot))?.value ?? (el.closest("blockquote") ? to.slots.at(-1)?.value : null);
      if (value && value !== id && this.topicOf.has(value)) found.add(value);
    }
    return [...found];
  }

  filesIn(sheet, block, body) {
    const found = new Map();
    for (const { el, to, text } of sheet.links) {
      if (!block.roots.some((root) => sheet.inside(el, root)) || !to.local) continue;
      if (!/attach|download|getfile|[?&]file(?:id)?=/i.test(to.path)) continue;
      if (sheet.inside(el, body) && el.first("img") === null) continue;
      const pic = el.first("img");
      const name = text || pic?.attr("alt") || to.path.slice(to.path.lastIndexOf("/") + 1);
      const id = to.slots.at(-1)?.value;
      found.set(to.path, { ...(id && { id }), name, url: to.href, image: pic !== null || /\.(?:jpe?g|png|gif|webp|bmp)$/i.test(name) });
    }
    return [...found.values()];
  }

  /** Search results and "new posts" show posts of many topics. */
  oneTopic(sheet, posts) {
    if (sheet.own.slots.some(({ slot }) => this.topicSlots.has(slot))) return true;
    return new Set(posts.map(({ id }) => this.topicOf.get(id)).filter(Boolean)).size < 2;
  }

  readTopic(sheet, facts, { posts, blocks }) {
    facts.kind = "topic";
    const start = sheet.info.get(blocks[0].roots[0]).at;
    const inPost = ({ el }) => posts.some(({ body }) => sheet.inside(el, body));
    const id = this.topicId(sheet, posts, inPost);
    const topic = { title: "", page: 1, pages: 1, ...this.pageOf(sheet, id, inPost) };
    if (id !== null) topic.id = id;
    this.readCrumbs(sheet, facts, id, start);
    topic.title = this.titleOf(sheet, facts, id, blocks);
    facts.topic = topic;
    facts.posts = posts;
    return facts;
  }

  topicId(sheet, posts, inPost) {
    const from = (to) => to.slots.find(({ slot, value }) => this.topicSlots.has(slot) && value !== "0")?.value ?? null;
    const canonical = sheet.tree.first((el) => el.name === "link" && el.attr("rel") === "canonical");
    const own = from(sheet.own) ?? (canonical && from(readAddress(canonical.attr("href"), sheet.base) ?? { slots: [] }));
    if (own) return own;
    const votes = new Map();
    for (const { id } of posts) if (this.topicOf.has(id)) add(votes, this.topicOf.get(id));
    if (votes.size > 0) return most(votes);
    const head = tidy(sheet.tree.first("title")?.kids.join("") ?? "");
    for (const link of sheet.links) if (link.to.local && !inPost(link) && from(link.to)) add(votes, from(link.to), worded(link.text) && head.includes(link.text) ? 9 : 1);
    if (votes.size > 0) return most(votes);
    const other = new Set(sheet.links.filter((link) => link.to.local && !inPost(link)).flatMap(({ to }) => to.slots.filter(({ slot }) => prior(slot) === 3).map(({ value }) => value)));
    return other.size === 1 ? [...other][0] : null;
  }

  pageOf(sheet, id, inPost) {
    const at = (to) => { const s = to.slots.find(({ slot }) => this.pageStep.has(slot)); if (!s) return null; const step = this.pageStep.get(s.slot); return step === 1 ? Number(s.value) : Math.floor(Number(s.value) / step) + 1; };
    const said = new Map();
    let pager = null;
    for (const link of sheet.links) {
      const { el, to, text } = link;
      if (!to.local || inPost(link)) continue;
      const topic = to.slots.find(({ slot }) => this.topicSlots.has(slot))?.value;
      const n = at(to);
      if (n === null || (id !== null && topic !== id)) continue;
      said.set(n, true);
      if (/^\d+$/.test(text)) pager ??= el;
    }
    const own = at(sheet.own);
    let page = own;
    if (page === null && pager !== null) {
      // The page we're on is the number in the row that is no link.
      for (let box = pager.up, up = 0; box && up < 3 && page === null; box = box.up, up += 1) {
        for (const kid of loose(box)) { const n = Number(/^[[(]?(\d{1,5})[\])]?$/.exec(kid)?.[1] ?? 0); if (n > 0 && !said.has(n)) { page = n; break; } }
      }
    }
    page ||= 1;
    return { page, pages: Math.max(page, ...said.keys()) };
  }

  readCrumbs(sheet, facts, topic, start) {
    const name = (slot, value) => this.nameOf(slot, value);
    const crumbs = [];
    for (const { to, at, text } of sheet.links) {
      if (!to.local) continue;
      const hit = to.slots.findLast(({ slot }) => this.boardSlots.has(slot));
      if (!hit || to.slots.some(({ slot }) => this.topicSlots.has(slot) || this.postSlots.has(slot))) continue;
      if (this.boardSlots.get(hit.slot).size > 0 && !this.boardSlots.get(hit.slot).has(hit.value) && !/^\d+$/.test(hit.value)) continue;
      crumbs.push({ id: hit.value, name: unwrap(worded(text) ? text : name(hit.slot, hit.value)), before: at < start });
    }
    const right = topic === null ? null : this.boardOf.get(topic) ?? null;
    const top = crumbs.filter((crumb, i) => crumb.before && crumb.name && crumbs.findIndex((other) => other.id === crumb.id && other.name) === i);
    const board = crumbs.find(({ id, name: n }) => id === right && n) ?? (right !== null ? { id: right, name: "" } : top.length <= 4 ? top.at(-1) : null);
    if (!board) return;
    facts.board = { id: board.id, name: board.name || this.boardName(board.id) };
    const at = top.findIndex(({ id }) => id === board.id);
    if (at > 0 && at < 4) facts.parents = top.slice(0, at).map(({ id, name: n }) => ({ id, name: n }));
  }

  boardName(id) {
    for (const slot of this.boardSlots.keys()) { const n = this.nameOf(slot, id); if (n) return unwrap(n); }
    return "";
  }

  nameOf(slot, value) {
    const texts = this.linkTexts.get(slot)?.get(value);
    if (!texts) return "";
    const dull = this.dull.get(slot);
    const good = new Map([...texts].filter(([text]) => !dull.has(text)));
    return most(good) ?? "";
  }

  titleOf(sheet, facts, id, blocks) {
    const head = tidy(sheet.tree.first("title")?.kids.join("") ?? "");
    const listed = id === null ? "" : [...this.topicSlots.keys()].map((slot) => this.nameOf(slot, id)).find(Boolean) ?? "";
    const names = new Set([this.siteName, facts.board?.name, ...(facts.parents ?? []).map(({ name }) => name)]);
    let best = "";
    let top = 0;
    let said = false;
    const first = blocks[0].roots.at(-1);
    for (const [el, info] of sheet.info) {
      if (info.at > sheet.info.get(first).end) break;
      // A heading may carry more than the title: <h1>My cat <span>(Pets)</span></h1>
      const own = HEADINGS.has(el.name) ? tidy(el.kids.find((kid) => typeof kid === "string" && kid.trim() !== "") ?? "") : "";
      const text = own.length > 1 && titleParts(head).includes(own) ? own : tidy(info.text);
      if (listed !== "" && text === listed) said = true;
      if (text.length < 1 || text.length > 200 || /^\d+$/.test(text) || UNREAD.has(el.name) || names.has(text)) continue;
      const inHead = head.includes(text);
      if (!inHead && text !== listed) continue;
      if (this.linkPages.get(this.linkOf(sheet, el)) > Math.max(3, this.pages * 0.5)) continue;
      const score = text.length * (HEADINGS.has(el.name) ? 1.5 : 1) * (text === listed ? 2 : 1) * (titleParts(head).includes(text) ? 1.3 : 1);
      if (score > top) { top = score; best = text; }
    }
    const bare = best.replace(/^(?:re|aw|sv|antw|odp) ?: ?/i, "");
    if (id !== null && bare !== best && [...this.topicSlots.keys()].some((slot) => this.linkTexts.get(slot)?.get(id)?.has(bare))) return bare;
    // "Re: my cat" on a later page is still "my cat".
    if (listed !== "" && (best === "" ? said : best.endsWith(listed) && best.length < listed.length + 12)) return listed;
    return best || titleParts(head).find((part) => !names.has(part)) || listed;
  }

  linkOf(sheet, el) { return sheet.linkAt.get(el.name === "a" ? el : el.first("a") ?? el)?.to.path ?? ""; }

  readLists(sheet, facts) {
    const { own } = sheet;
    const board = own.slots.findLast(({ slot, value }) => this.boardSlots.has(slot) && (this.boardSlots.get(slot).has(value) || /^\d+$/.test(value))) ?? null;
    const bare = own.slots.every(({ slot, value }) => this.pageStep.has(slot) || !/^\d+$/.test(value));
    const topics = this.rowsOf(sheet, board?.value ?? null);
    if (board || bare) {
      const boards = this.boardsOf(sheet, board);
      if (board && topics.length > 0) {
        facts.kind = "board";
        this.readCrumbs(sheet, facts, null, Infinity);
        delete facts.parents;
        facts.board = { id: board.value, name: unwrap(this.nameOf(board.slot, board.value)) || this.boardName(board.value) };
        facts.topics = topics;
        if (boards.length > 0 && boards.length < 40) facts.boards = boards;
        return facts;
      }
      if (!board && boards.length > 0) {
        facts.kind = "index";
        facts.boards = boards;
        if (topics.length > 0) facts.topics = topics;
        return facts;
      }
    }
    // A topic or a board with nothing in it but a door: closed to this visitor.
    const topic = own.slots.find(({ slot }) => this.topicSlots.has(slot))?.value ?? null;
    if ((topic || board) && topics.length === 0 && this.pages > 1) {
      facts.kind = "closed";
      facts.closed = topic ? { what: "topic", id: topic } : { what: "board", id: board.value };
    }
    return facts;
  }

  rowsOf(sheet, boardId) {
    const marks = new Map();
    for (const link of sheet.links) {
      if (!link.to.local || (this.linkPages.get(link.to.path) ?? 0) > Math.max(5, this.pages * 0.5)) continue;
      const hit = link.to.slots.find(({ slot, value }) => this.topicSlots.has(slot) && value !== "0");
      if (!hit) continue;
      const known = marks.get(hit.value);
      const better = known && !known.titled && worded(link.text) && !this.dull.get(hit.slot)?.has(link.text);
      if (!known || better) marks.set(hit.value, { el: link.el, value: hit.value, slot: hit.slot, text: link.text, titled: worded(link.text) && !this.dull.get(hit.slot)?.has(link.text) });
    }
    const list = [...marks.values()];
    if (list.length === 0) return [];
    const cut = sheet.blocks(list, null);
    const blocks = cut ? sheet.study(list.length > 1 ? cut.list : [[list[0].el.closest("tr, li") ?? list[0].el.up]]) : list.map(() => null);
    return list.map(({ value, slot, text, titled }, i) => {
      const block = blocks[i];
      const inBlock = sheet.links.filter(({ el }) => block?.roots.some((root) => sheet.inside(el, root)));
      const title = titled ? text : this.nameOf(slot, value) || this.rowTitle(inBlock, value) || text;
      const topic = { id: value, title };
      const own = boardId ?? inBlock.map(({ to }) => to.slots.findLast((s) => this.boardSlots.has(s.slot) && !this.topicSlots.has(s.slot))?.value).find(Boolean) ?? null;
      if (own !== null) topic.boardId = own;
      if (!block) return topic;
      const count = this.countSpot && columns(block).find(([spot]) => spot === this.countSpot.spot);
      if (count) topic.postCount = count[1] + this.countSpot.plus;
      const last = inBlock.map(({ to }) => to.slots.find((s) => this.postSlots.has(s.slot))?.value ?? /^[a-z_-]{0,12}(\d+)$/i.exec(to.hash)?.[1]).filter(Boolean).at(-1);
      if (last) topic.lastPostId = last;
      const by = block.names.find(({ link }) => link && MEMBER.test(link.to.path));
      if (by) topic.author = by.text;
      const signs = block.roots.flatMap((root) => [root, ...root.walk()]).map((el) => `${el.attr("class")} ${el.attr("src").slice(el.attr("src").lastIndexOf("/") + 1)}`).join(" ");
      if (STICKY.test(signs)) topic.pinned = true;
      if (LOCKED.test(signs)) topic.locked = true;
      return topic;
    });
  }

  /** The topic's own link says nothing: another one of the row may. */
  rowTitle(links, value) {
    const good = links.filter(({ to, text }) => worded(text) && !BY.test(text) && !MEMBER.test(to.path) && !to.slots.some(({ slot }) => this.boardSlots.has(slot)));
    return (good.find(({ to }) => to.slots.some((slot) => slot.value === value)) ?? good[0])?.text ?? "";
  }

  boardsOf(sheet, here) {
    const found = new Map();
    for (const { to, text } of sheet.links) {
      if (!to.local || !worded(text)) continue;
      if (to.slots.some(({ slot }) => this.topicSlots.has(slot) || this.postSlots.has(slot))) continue;
      const hit = to.slots.findLast(({ slot }) => this.boardSlots.has(slot));
      if (!hit || found.has(hit.value) || hit.value === here?.value) continue;
      if (!/^\d+$/.test(hit.value) && !this.boardSlots.get(hit.slot).has(hit.value)) continue;
      if (here && (this.linkPages.get(to.path) ?? 0) > this.pages * 0.4) continue;
      const name = this.dull.get(hit.slot)?.has(text) ? this.nameOf(hit.slot, hit.value) || this.boardName(hit.value) : text;
      if (name === "") continue;
      found.set(hit.value, { id: hit.value, name: unwrap(name) });
    }
    return [...found.values()];
  }
}

// ---- small things ----

/** What an address key says by itself: topic above 0, board -1, page -3, post -4. */
function prior(slot) {
  const key = slot.slice(slot.lastIndexOf("?") + 1).toLowerCase();
  const last = /([a-z_]*)[=/:,.-]*(?:~[-._])?$/.exec(key)?.[1] ?? "";
  if (/^(?:p|pid|post|postid|post_id|msg|message|goto|reply|comment|entry)$/.test(last)) return -4;
  if (/^(?:page|start|st|offset|pg|from)$/.test(last)) return -4;
  if (/^(?:t|tid|th|topic|topicid|topic_id|thread|threadid|thread_id|showtopic|discussion|sujet|thema|tema|conversation)$/.test(last)) return 3;
  if (/^(?:f|fid|frm|frm_id|forum|forumid|forum_id|board|boardid|board_id|showforum|cat|category|channel|section)$/.test(last)) return -1;
  if (/^(?:u|uid|user|userid|member|memberid|profile)$/.test(last)) return -5;
  if (/^(?:time|date|days?|since|hours?|year|month|limit|count|type|size|width|v|ver|version)$/.test(last)) return -6;
  const path = slot.toLowerCase();
  if (/user|member|profil/.test(path)) return -5;
  if (/topic|thread|discussion|conversation(?!s)|sujet|thema|tema\b|showt/.test(path)) return 2;
  if (/forum|board|categor|channel|section|conversations/.test(path)) return -1;
  return 0;
}

/** A row's numbers, each with its place: the cell, and which one of those. */
function columns(block) {
  const seen = new Map();
  return block.nums.map(({ spot, value }) => {
    const steps = spot.split(">");
    const cell = steps.findLastIndex((step) => /^(?:td|th|li|dd)/.test(step));
    const place = steps.slice(cell < 0 ? -2 : cell).join(">");
    add(seen, place);
    return [`${place}#${seen.get(place)}`, value];
  });
}
/** "(Garden)" is called Garden. */
const unwrap = (s) => /^\(([^()]+)\)$/.exec(s)?.[1] ?? /^\[([^[\]]+)\]$/.exec(s)?.[1] ?? s;
const aboutMember = (own) => own.slots.length > 0 && own.slots.every(({ slot }) => prior(slot) === -5);
const unnumbered = (s) => s.replace(/\d+/g, "#");
const tidy = (s) => s.replace(/\s+/g, " ").trim();

function titleParts(title) {
  return tidy(title).split(/\s+[-–—|»›«‹•·:/]+\s+|\s*[|»›•]\s*/).map((part) => part.trim()).filter((part) => part.length > 1);
}

/** The numbers and words between links, each by itself. */
function* loose(box) {
  const stack = [box];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node === "string") yield* node.split(/[\s,|·]+/).filter(Boolean);
    else if (node.name !== "a" && !UNREAD.has(node.name)) for (let i = node.kids.length - 1; i >= 0; i -= 1) stack.push(node.kids[i]);
  }
}

/** Where a signature may sit: a box, or any element that opens with a rule
 *  of dashes, as "<small>______<br>…</small>". */
function* tailBoxes(block) {
  yield* block.boxes;
  for (const [spot, el] of block.spots) if (TEXTUAL.has(el.name) && el.kids.length < 60 && /^\s*[-_–—=~*]{3}/.test(el.text.slice(0, 40))) yield [spot, { el }];
}

/** The body's own lines, without what is dropped. */
function plain(body, drop) {
  const out = [];
  const stack = [body];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node === "string") { out.push(node.replace(/\s+/g, " ")); continue; }
    if (drop.includes(node) || UNREAD.has(node.name)) continue;
    if (/^(?:br|p|div|li|tr|blockquote|pre|td|hr)$/.test(node.name)) out.push("\n");
    for (let i = node.kids.length - 1; i >= 0; i -= 1) stack.push(node.kids[i]);
  }
  return out.join("");
}

/** Was somebody signed in when this was saved? By addresses, not by words. */
function signIn(sheet) {
  let door = false; // a way in
  let guest = false; // what only a guest is offered: to register, a password box
  let own = false;
  const says = (address, words) => {
    if (LOGOUT.test(address) || EDIT_SELF.test(address) || LOGOUT_WORDS.test(words)) return true;
    if (REGISTER.test(address)) guest = true;
    else if (LOGIN.test(address)) door = true;
    else if (OWN_PROFILE.test(address)) own = true;
    return false;
  };
  for (const { el, to, text } of sheet.links) if (to.local && says(to.path, `${text.slice(0, 40)} ${el.attr("title").slice(0, 40)}`)) return { signedIn: true };
  for (const el of sheet.info.keys()) {
    if (el.name === "form" && says(el.attr("action"), "")) return { signedIn: true };
    if (el.name === "input" || el.name === "button") {
      if (el.attr("type").toLowerCase() === "password") guest = true;
      else if (/submit|button|image/i.test(el.attr("type")) && (/^(?:log|sign)[-_]?(?:out|off)/i.test(el.attr("name")) || LOGOUT_WORDS.test(el.attr("value")))) return { signedIn: true };
    }
  }
  if (own && !guest) return { signedIn: true };
  return door || guest ? { signedIn: false } : { signedIn: false, signedInUnsure: true };
}

function zoneOf(sheet) {
  for (const [el, info] of sheet.info) {
    if (info.len > 200 || !/\b(?:UTC|GMT)\b/.test(info.text) || UNREAD.has(el.name)) continue;
    if (/\b(?:UTC|GMT)\b\s*(?:[+-−]\s*\d|[.)\]]|$)/.test(info.text)) return tidy(info.text);
  }
  return "";
}

// ---- the plain reader ----

export const id = "generic";

/** Low on purpose: a reader that knows the software always wins. */
export function detect(page) {
  const { kind, posts } = read(page);
  if (kind === "topic") return posts.length > 1 ? 0.3 : 0.2;
  return kind === "board" || kind === "index" ? 0.1 : 0;
}

/** One page. `memory` is a GenericReader that has seen the whole site. */
export function read(page, memory = null) {
  const reader = memory ?? new GenericReader();
  if (memory === null) reader.learn(page);
  return reader.read(page);
}
