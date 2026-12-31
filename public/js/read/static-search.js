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

// Search that runs in the reader's browser, over files anyone may fetch
// (made by api/ready/search-files.js, which explains them).
//
//   const search = openSearch({ fetch, base: "/" });
//   const hits = await search("words", { board, author, since, sort, limit });
//   hits: [{ thread, post, title, excerpt, board, tags, author, at }]
//
// One search fetches index.json (the list of files, asked for anew once it is
// a few seconds old), then the files its words are in, then the cards of the
// threads it shows. Word files are named after their content, so a changed one
// has a new name and an old one is never used again.
import {
  CARDS_PER_FILE, DATES_PER_FILE, SEARCH_DIR, WEIGHTS, authorTerm, boardTerm, fold, groupOf, isPlainWord, readMore,
  readShard, readWords, termsOf,
} from "../shared/search-index.js";
import { highlightTerms } from "./search-address.js";

const FRESH_MS = 5000;
const MAX_TERMS = 24;
const EXCERPT_CHARS = 200;
const EXCERPT_LEAD = 60;

// What ranking is made of. The numbers were tuned on public question sites.
const SOFTNESS = 1.2; // how fast more of the same word stops counting
const FORMS_SHARE = 0.8; // what the word together with its other forms adds
const FORM_WEIGHT = 0.7;
const HALF_TYPED_WEIGHT = 0.8;
const MOST_FORMS = 12;
const TYPO_WEIGHTS = [0, 0.8, 0.5];
const MOST_FIXES = 3;

/** How many letters two words share at the start. */
function sharedStart(one, two) {
  let at = 0;
  while (at < one.length && at < two.length && one[at] === two[at]) at++;
  return at;
}

/** "install" and "installing", without knowing the language: a long shared start and short ends. */
function isForm(word, other) {
  const shared = sharedStart(word, other);
  const long = Math.max(word.length, other.length);
  return shared >= 3 && word.length - shared <= 3 && other.length - shared <= 3 && shared >= long * 0.6;
}

/** Letters added, dropped, changed or swapped between two words; more than `most` is most + 1. */
function typos(one, two, most) {
  if (Math.abs(one.length - two.length) > most) return most + 1;
  let older = [];
  let above = Array.from({ length: two.length + 1 }, (_, at) => at);
  for (let row = 1; row <= one.length; row++) {
    const line = [row];
    let least = row;
    for (let at = 1; at <= two.length; at++) {
      const same = one[row - 1] === two[at - 1];
      let cost = Math.min(above[at] + 1, line[at - 1] + 1, above[at - 1] + (same ? 0 : 1));
      if (row > 1 && at > 1 && one[row - 1] === two[at - 2] && one[row - 2] === two[at - 1]) cost = Math.min(cost, older[at - 2] + 1);
      line.push(cost);
      if (cost < least) least = cost;
    }
    if (least > most) return most + 1;
    older = above;
    above = line;
  }
  return above[two.length];
}

// ---- the files ---------------------------------------------------------------------

class Files {
  constructor(fetcher, base) {
    this.fetcher = fetcher;
    this.dir = `${base.replace(/\/?$/, "/")}${SEARCH_DIR}`;
    this.kept = new Map();
    this.cards = new Map();
    this.manifest = null;
    this.asked = 0;
  }

  async bytes(name, options) {
    const answer = await this.fetcher(`${this.dir}${name}`, options);
    if (!answer.ok) throw Object.assign(new Error(`search file ${name}: ${answer.status}`), { status: answer.status });
    return new Uint8Array(await answer.arrayBuffer());
  }

  /** index.json, never older than FRESH_MS. When it changed, forget every card and the files it no longer names. */
  async open(force = false) {
    if (!force && this.manifest && Date.now() - this.asked < FRESH_MS) return this.manifest;
    const asked = Date.now();
    const text = new TextDecoder().decode(await this.bytes("index.json", { cache: "no-cache" }));
    if (text !== this.text) {
      this.manifest = JSON.parse(text);
      this.text = text;
      this.cards.clear();
      for (const key of this.kept.keys()) if (!text.includes(`"${key}"`)) this.kept.delete(key);
    }
    this.asked = asked;
    return this.manifest;
  }

  /** One file by the name in the manifest, read by `reading`, kept while the page is open. */
  file(name, reading) {
    if (!name) return null;
    if (!this.kept.has(name)) {
      const loading = this.bytes(`${name}.bin`).then(reading);
      loading.catch(() => this.kept.delete(name));
      this.kept.set(name, loading);
    }
    return this.kept.get(name);
  }

  shards(manifest, term) {
    const group = groupOf(term);
    return Promise.all(manifest.tiers.map(({ files }) => (files.length ? this.file(files[group % files.length], readShard) : null)))
      .then((found) => found.filter(Boolean));
  }

  async card(part) {
    const file = Math.floor(part / CARDS_PER_FILE);
    if (!this.cards.has(file)) {
      const loading = this.bytes(`t/${file}.json`, { cache: "no-cache" })
        .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)), (error) => {
          if (error.status === 404) return {};
          this.cards.delete(file);
          throw error;
        });
      this.cards.set(file, loading);
    }
    return (await this.cards.get(file))[part] ?? null;
  }

  /** part -> the time of its newest post, for the parts of these files. */
  async dates(manifest) {
    const files = await Promise.all(manifest.dates.map((name) => this.file(name, (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length))));
    return (part) => files[Math.floor(part / DATES_PER_FILE)]?.getUint32((part % DATES_PER_FILE) * 4, true) ?? 0;
  }
}

// ---- finding ---------------------------------------------------------------------------

/** Raises `into` (part -> weight) to what these words say. Returns nothing. */
function gather(into, shard, place, share) {
  const list = shard.list(place);
  for (let at = 0; at < list.length; at += 2) {
    const weight = WEIGHTS[list[at + 1]] * share;
    if (weight > (into.get(list[at]) ?? 0)) into.set(list[at], weight);
  }
}

/** A sorted list: the first place that is not before `term`. */
function placeOf(terms, term) {
  let low = 0;
  let high = terms.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (terms[middle] < term) low = middle + 1;
    else high = middle;
  }
  return low;
}

async function exactly(files, manifest, term) {
  const parts = new Map();
  for (const shard of await files.shards(manifest, term)) {
    const place = placeOf(shard.terms, term);
    if (shard.terms[place] === term) gather(parts, shard, place, 1);
  }
  return parts;
}

/** The word's other forms, or for a half-typed word all it may become: term -> weight. */
function relatives(shards, word, isHalfTyped) {
  const found = new Map();
  const start = word.slice(0, 3);
  for (const { terms, counts } of shards) {
    for (let at = placeOf(terms, start); at < terms.length && terms[at].startsWith(start); at++) {
      const term = terms[at];
      if (term === word) continue;
      const weight = isForm(word, term) ? FORM_WEIGHT : isHalfTyped && term.startsWith(word) ? HALF_TYPED_WEIGHT : 0;
      if (weight) found.set(term, { weight, count: (found.get(term)?.count ?? 0) + counts[at] });
    }
  }
  return [...found].sort((one, two) => two[1].count - one[1].count).slice(0, MOST_FORMS).map(([term, { weight }]) => [term, weight]);
}

/** Words that `word` may be a typo of: [[term, weight]]. */
async function fixes(files, manifest, word, shards0) {
  const most = word.length >= 8 ? 2 : 1;
  const lengths = [];
  for (let length = word.length - most; length <= word.length + most; length++) lengths.push(length);
  const lists = (await Promise.all(lengths.flatMap((length) => [1, 2].map((tier) => files.file(manifest.words[`${tier}.${length}`], readWords))))).filter(Boolean);
  const fresh = shards0 ? [new Map(shards0.terms.map((term) => [term, 0]))] : [];
  const found = new Map();
  for (const list of [...lists, ...fresh]) {
    for (const [term, common] of list) {
      const wrong = typos(word, term, most);
      if (!wrong || wrong > most || !isPlainWord(term)) continue;
      const score = common / 4 - wrong * 4 + (term[0] === word[0] ? 1.5 : 0) + (term.length === word.length ? 0.5 : 0);
      if (score > (found.get(term)?.score ?? -Infinity)) found.set(term, { score, wrong });
    }
  }
  return [...found].sort((one, two) => two[1].score - one[1].score || (one[0] < two[0] ? -1 : 1)).slice(0, MOST_FIXES).map(([term, { wrong }]) => [term, TYPO_WEIGHTS[wrong]]);
}

/** One word of the question: which parts have it, and which have it in any form. */
async function lookUp(files, manifest, word, isHalfTyped) {
  const shards = await files.shards(manifest, word);
  const exact = await exactly(files, manifest, word);
  if (!isPlainWord(word)) return { exact, any: exact, words: [word] };
  let others = word.length >= 3 ? relatives(shards, word, isHalfTyped) : [];
  if (!exact.size && word.length >= 4 && !(isHalfTyped && others.length)) {
    const fresh = await files.file(manifest.tiers[0].files[0], readShard);
    others = [...others, ...(await fixes(files, manifest, word, fresh))];
  }
  const any = new Map(exact);
  await Promise.all(others.map(async ([term, weight]) => {
    for (const shard of await files.shards(manifest, term)) {
      const place = placeOf(shard.terms, term);
      if (shard.terms[place] === term) gather(any, shard, place, weight);
    }
  }));
  return { exact, any, words: [word, ...others.map(([term]) => term)] };
}

const rarity = (count, all) => (count ? Math.log(1 + (all - count + 0.5) / (count + 0.5)) : 0);

/** Adds one word's points to `scores` (thread's first part -> points), its best part counting. */
function addPoints(scores, parts, share, all, threadOf) {
  const threads = new Map();
  for (const [part, weight] of parts) {
    const thread = threadOf(part);
    if (weight > (threads.get(thread) ?? 0)) threads.set(thread, weight);
  }
  const rare = rarity(threads.size, all) * share;
  for (const [thread, weight] of threads) scores.set(thread, (scores.get(thread) ?? 0) + (rare * weight) / (SOFTNESS + weight));
}

// ---- showing -------------------------------------------------------------------------------

/** The post of these cards that says the most of what was asked, and where in it. */
function bestPost(cards, looked, all, allowed) {
  const values = new Map(looked.flatMap(({ any, words }) => words.map((word, at) => [word, rarity(any.size, all) * (at ? 0.7 : 1)])));
  let best = null;
  for (const card of cards) {
    for (const [id, author, at, text] of card.p) {
      if (!allowed(author, at)) continue;
      const seen = new Set();
      let points = 0;
      for (const term of termsOf(text)) {
        if (values.has(term) && !seen.has(term)) {
          seen.add(term);
          points += values.get(term);
        }
      }
      if (!best || points > best.points) best = { id, author, at, text, points, values };
    }
  }
  return best;
}

/** A piece of the text around the place with the most of the words. */
function excerptOf({ text, values }) {
  if (text.length <= EXCERPT_CHARS) return text;
  const places = [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].map((match) => {
    const value = termsOf(match[0]).reduce((sum, term) => sum + (values.get(term) ?? 0), 0);
    return { at: match.index, value };
  });
  const found = places.filter(({ value }) => value);
  let from = 0;
  let most = 0;
  found.forEach(({ at }, first) => {
    let sum = 0;
    for (let next = first; next < found.length && found[next].at < at + EXCERPT_CHARS - EXCERPT_LEAD; next++) sum += found[next].value;
    if (sum > most) [most, from] = [sum, at];
  });
  const start = from <= EXCERPT_LEAD ? 0 : (places.find(({ at }) => at >= from - EXCERPT_LEAD)?.at ?? from);
  const piece = text.slice(start, start + EXCERPT_CHARS).toWellFormed().trim();
  return `${start ? "\u2026" : ""}${piece}${start + EXCERPT_CHARS < text.length ? "\u2026" : ""}`;
}

/** Cuts a text up by the words that were found (a search's `terms`): [{ text, hit }]. */
export function markWords(text, terms) {
  return text.split(/([\p{L}\p{N}\p{M}]+(?:\+\+|#(?![\p{L}\p{N}]))?)/u).filter(Boolean).flatMap((piece) => {
    const own = termsOf(piece);
    const found = own.filter((term) => terms.includes(term));
    return own.length > 1 ? highlightTerms(piece, found) : [{ text: piece, hit: found.length > 0 }];
  });
}

/** Opens the search. `fetch` and `base` can be replaced in tests. */
export function openSearch({ fetch: fetcher = (...args) => globalThis.fetch(...args), base = "/" } = {}) {
  const files = new Files(fetcher, base);

  async function run(text, { board, author, since, sort = "relevant", limit = 10, offset = 0, typing = true } = {}) {
    const manifest = await files.open();
    const asked = [...new Set(termsOf(String(text ?? "")))].slice(0, MAX_TERMS);
    const wantedAuthor = author ? fold(String(author)) : null;
    const sinceSeconds = since instanceof Date ? since.getTime() / 1000 : Number(since ?? 0);
    const halfTyped = typing && /[\p{L}\p{N}\p{M}]$/u.test(String(text ?? "")) ? asked.at(-1) : null;
    const byDate = sort === "new" || sinceSeconds > 0 || !asked.length;
    const [looked, filters, more, dateOf] = await Promise.all([
      Promise.all(asked.map((word) => lookUp(files, manifest, word, word === halfTyped))),
      Promise.all([board && boardTerm(board), author && authorTerm(author)].filter(Boolean).map((term) => exactly(files, manifest, term))),
      files.file(manifest.more, readMore),
      byDate ? files.dates(manifest) : null,
    ]);
    const threadOf = (part) => more?.get(part) ?? part;
    const scores = new Map();
    for (const { exact, any } of looked) {
      addPoints(scores, exact, 1, manifest.parts, threadOf);
      if (any !== exact) addPoints(scores, any, FORMS_SHARE, manifest.parts, threadOf);
    }
    const passes = filters.map((parts) => new Set([...parts.keys()].map(threadOf)));
    if (!asked.length) for (const thread of passes[0] ?? []) scores.set(thread, 0);
    const partsOf = Map.groupBy(more ?? [], ([, first]) => first);
    const allParts = (thread) => [thread, ...(partsOf.get(thread) ?? []).map(([part]) => part)];
    const newest = (thread) => Math.max(...allParts(thread).map(dateOf));
    let found = [...scores].filter(([thread]) => passes.every((pass) => pass.has(thread)));
    if (sinceSeconds > 0) found = found.filter(([thread]) => newest(thread) >= sinceSeconds);
    if (sort === "new" || !asked.length) found = found.map(([thread]) => [thread, newest(thread)]);
    found.sort((one, two) => two[1] - one[1] || two[0] - one[0]);

    const allowed = (name, at) => (!wantedAuthor || fold(name) === wantedAuthor) && at >= sinceSeconds;
    const show = async ([thread]) => {
      const parts = allParts(thread);
      // A long thread: only its parts with the most of the words are read.
      const useful = parts.length < 4 ? parts : parts.map((part) => [part, looked.reduce((sum, { any }) => sum + (any.has(part) ? rarity(any.size, manifest.parts) : 0), 0)])
        .sort((one, two) => two[1] - one[1]).slice(0, 3).map(([part]) => part);
      const cards = (await Promise.all(useful.map((part) => files.card(part)))).filter(Boolean);
      const best = cards.length ? bestPost(cards, looked, manifest.parts, allowed) : null;
      if (!best) return null;
      const [{ i, t, b, g }] = cards;
      return { thread: i, post: best.id, title: t, excerpt: excerptOf(best), board: b, tags: g, author: best.author, at: best.at };
    };
    const hits = (await Promise.all(found.slice(offset, offset + limit).map(show))).filter(Boolean);
    return Object.assign(hits, { total: found.length, terms: [...new Set(looked.flatMap(({ words }) => words))] });
  }

  return async function search(text, options) {
    try {
      return await run(text, options);
    } catch (error) {
      // A file went away between index.json and now: start again with the new list, once.
      if (error.status !== 404) throw error;
      await files.open(true);
      return run(text, options);
    }
  };
}
