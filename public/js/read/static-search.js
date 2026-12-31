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
//   search.warm() gets what every search needs, before there are words
//   hits: [{ thread, post, title, excerpt, board, tags, author, at }]
//
// One search fetches index.json (the list of files, asked for anew once it is
// a few seconds old), then the files its words are in, then the cards of the
// threads it shows. Word files are named after their content, so a changed one
// has a new name and an old one is never used again.
import {
  ABOUT_PER_FILE, CARDS_PER_FILE, DATES_PER_FILE, IN_TITLE, SEARCH_DIR, WEIGHTS, authorTerm, boardTerm, groupOf,
  groupsNear, isPlainWord, postsIn, readMore, readShard, readWords, termsOf, titleWordsIn,
} from "../shared/search-index.js";
import { highlightTerms } from "./search-address.js";

const FRESH_MS = 5000;
const MAX_TERMS = 24;
const EXCERPT_CHARS = 200;
const EXCERPT_LEAD = 60;

// What ranking is made of, fitted on public question sites.
export const RANK = {
  softness: 2.2, // how fast more of the same word stops counting
  forms: 1.6, // what a word together with its other forms adds to the word itself
  form: 0.8, // how much "installing" counts for "install"
  halfTyped: 0.8, // and "installing" for "insta" while typing
  fixes: [0, 0.8, 0.5], // a word one or two typos away
  posts: 2.6, // a thread people answered, for each e times the posts
  titleUsed: 7.6, // how much of the title was asked for
  titleWord: 4, // what a title word that wasn't asked for is taken to weigh
  covered: 4.6, // how much of what was asked is in the thread
};
const MOST_FORMS = 12;
const MOST_FIXES = 3;
const ENOUGH_WORDS = 3; // with this many rarer words, words like "the" only count in titles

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

  /** The files of these groups, in every tier. */
  shards(manifest, groups) {
    const names = manifest.tiers.flatMap(({ files }) => (files.length ? groups.map((group) => files[group % files.length]) : []));
    return Promise.all([...new Set(names)].filter(Boolean).map((name) => this.file(name, readShard)));
  }

  /** Every list of parts of one word; of a common word in brief, only those with it in the title. */
  async lists(manifest, term, inBrief = false) {
    const common = Object.hasOwn(manifest.common, term) ? await this.file(manifest.common[term][inBrief ? "titles" : "all"], readShard) : null;
    const shards = await this.shards(manifest, [groupOf(term)]);
    return [common, ...shards].filter(Boolean).flatMap((shard) => {
      const place = placeOf(shard.terms, term);
      return shard.terms[place] === term ? [shard.list(place)] : [];
    });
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

  /** A function from a part to its number in one of the manifest's lists of numbers. */
  async numbers(names, NumberArray, perFile) {
    const files = await Promise.all(names.map((name) => this.file(name, (bytes) => new NumberArray(bytes.slice().buffer))));
    return (part) => files[Math.floor(part / perFile)]?.[part % perFile] ?? 0;
  }
}

// ---- finding ---------------------------------------------------------------------------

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

/** The word's other forms, or for a half-typed word all it may become: term -> weight. */
function relatives(shards, word, isHalfTyped) {
  const found = new Map();
  const start = word.slice(0, 3);
  for (const { terms, counts } of shards) {
    for (let at = placeOf(terms, start); at < terms.length && terms[at].startsWith(start); at++) {
      const term = terms[at];
      if (term === word) continue;
      const weight = isForm(word, term) ? RANK.form : isHalfTyped && term.startsWith(word) ? RANK.halfTyped : 0;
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
  return [...found].sort((one, two) => two[1].score - one[1].score || (one[0] < two[0] ? -1 : 1)).slice(0, MOST_FIXES).map(([term, { wrong }]) => [term, RANK.fixes[wrong]]);
}

/** One word of the question and the words that count for it: { exact: lists, others: [[weight, lists]], words, count? }. */
async function lookUp(files, manifest, word, isHalfTyped, inBrief) {
  if (inBrief) return { exact: await files.lists(manifest, word, true), others: [], words: [word], count: manifest.common[word].parts };
  const near = files.shards(manifest, groupsNear(word));
  const exact = await files.lists(manifest, word);
  if (!isPlainWord(word) || word.length < 3) return { exact, others: [], words: [word] };
  let others = relatives(await near, word, isHalfTyped);
  if (!exact.length && word.length >= 4 && !(isHalfTyped && others.length)) {
    const fresh = await files.file(manifest.tiers[0].files[0], readShard);
    others = [...others, ...(await fixes(files, manifest, word, fresh))];
  }
  return {
    exact,
    others: await Promise.all(others.map(async ([term, weight]) => [weight, await files.lists(manifest, term)])),
    words: [word, ...others.map(([term]) => term)],
  };
}

const rarity = (count, all) => (count ? Math.log(1 + (all - count + 0.5) / (count + 0.5)) : 0);

/** The best weight of a word in every thread, by the thread's first part. */
class Tally {
  constructor(size, threadOf) {
    this.threadOf = threadOf;
    this.weight = new Float32Array(size);
    this.title = new Uint8Array(size);
    this.threads = [];
  }
  add(lists, share) {
    for (const list of lists) {
      for (let at = 0; at < list.length; at += 2) {
        const thread = this.threadOf(list[at]);
        const weight = WEIGHTS[list[at + 1]] * share;
        if (!this.weight[thread]) this.threads.push(thread);
        if (weight > this.weight[thread]) this.weight[thread] = weight;
        if (list[at + 1] >= IN_TITLE) this.title[thread] = 1;
      }
    }
  }
}

/** Points for every thread that has a word of the question: Map(first part -> points), and each word's rarity. */
function rank(manifest, looked, threadOf, aboutThread) {
  const size = manifest.next;
  const points = new Float32Array(size);
  const covered = new Float32Array(size);
  const inTitle = new Float32Array(size);
  const titleWords = new Uint8Array(size);
  const seen = new Set();
  let asked = 0;
  const rare = looked.map(({ exact, others, count = 0 }) => {
    const tally = new Tally(size, threadOf);
    tally.add(exact, 1);
    const own = rarity(Math.max(count, tally.threads.length), manifest.parts);
    for (const thread of tally.threads) points[thread] += (own * tally.weight[thread]) / (RANK.softness + tally.weight[thread]);
    for (const [weight, lists] of others) tally.add(lists, weight);
    const any = rarity(Math.max(count, tally.threads.length), manifest.parts);
    asked += any;
    for (const thread of tally.threads) {
      seen.add(thread);
      points[thread] += (RANK.forms * any * tally.weight[thread]) / (RANK.softness + tally.weight[thread]);
      covered[thread] += any;
      if (tally.title[thread]) {
        inTitle[thread] += any;
        titleWords[thread]++;
      }
    }
    return any;
  });
  const scores = new Map();
  for (const thread of seen) {
    const { posts, titleSize } = aboutThread(thread);
    const unused = Math.max(0, titleSize - titleWords[thread]) * RANK.titleWord;
    scores.set(thread, points[thread] + RANK.posts * Math.log(1 + posts) + (RANK.covered * covered[thread]) / asked
      + (inTitle[thread] ? (RANK.titleUsed * inTitle[thread]) / (inTitle[thread] + unused) : 0));
  }
  return { scores, rare };
}

// ---- showing -------------------------------------------------------------------------------

/** The post of these cards that says the most of what was asked, and where in it. `values`: Map(word -> points). */
function bestPost(cards, values, allowed) {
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

/** Of a long thread only the parts with the most of the words are read. */
function usefulParts(parts, looked) {
  if (parts.length < 4) return parts;
  const words = new Map(parts.map((part) => [part, 0]));
  for (const { exact } of looked) {
    for (const list of exact) for (let at = 0; at < list.length; at += 2) if (words.has(list[at])) words.set(list[at], words.get(list[at]) + 1 + WEIGHTS[list[at + 1]] / 100);
  }
  return parts.toSorted((one, two) => words.get(two) - words.get(one)).slice(0, 3);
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

  async function find(manifest, text, { board, author, since, sort, typing }) {
    const asked = [...new Set(termsOf(text))].slice(0, MAX_TERMS);
    const halfTyped = typing && /[\p{L}\p{N}\p{M}]$/u.test(text) ? asked.at(-1) : null;
    const isCommon = (word) => Object.hasOwn(manifest.common, word);
    const isLong = asked.filter((word) => !isCommon(word)).length >= ENOUGH_WORDS;
    const byDate = sort === "new" || since > 0 || !asked.length;
    const [looked, filters, more, aboutPart, dateOf] = await Promise.all([
      Promise.all(asked.map((word) => lookUp(files, manifest, word, word === halfTyped, isLong && isCommon(word)))),
      Promise.all([board && boardTerm(board), author && authorTerm(author)].filter(Boolean).map((term) => files.lists(manifest, term))),
      files.file(manifest.more, readMore),
      files.numbers(manifest.about, Uint8Array, ABOUT_PER_FILE),
      byDate ? files.numbers(manifest.dates, Uint32Array, DATES_PER_FILE) : null,
    ]);
    const threadOf = more ? (part) => more.get(part) ?? part : (part) => part;
    const later = Map.groupBy(more ? more.keys() : [], (part) => more.get(part));
    const partsOf = (thread) => [thread, ...(later.get(thread) ?? [])];
    const aboutThread = (thread) => ({
      posts: partsOf(thread).reduce((sum, part) => sum + postsIn(aboutPart(part)), 0),
      titleSize: titleWordsIn(aboutPart(thread)),
    });
    const newest = (thread) => Math.max(...partsOf(thread).map(dateOf));

    const passes = filters.map((lists) => new Set(lists.flatMap((list) => list.filter((_, at) => at % 2 === 0)).map(threadOf)));
    const { scores, rare } = rank(manifest, looked, threadOf, aboutThread);
    if (!asked.length) for (const thread of passes[0] ?? []) scores.set(thread, 0);
    let found = [...scores].filter(([thread]) => passes.every((pass) => pass.has(thread)));
    if (since > 0) found = found.filter(([thread]) => newest(thread) >= since);
    if (sort === "new" || !asked.length) found = found.map(([thread]) => [thread, newest(thread)]);
    found.sort((one, two) => two[1] - one[1] || two[0] - one[0]);
    return { found, looked, rare, partsOf };
  }

  // A later search doesn't wait for index.json: it looks with the list it has
  // while asking for the new one. The same list came back: nothing was lost.
  // Another one: look again, and nobody sees the first answer.
  async function withNewList(look) {
    const old = files.manifest;
    const asking = files.open();
    const early = old && look(old);
    if (early) early.catch(() => {}); // only counts when the list is still the same
    const manifest = await asking;
    return manifest === old ? early : look(manifest);
  }

  async function run(text, { board, author, since: from, sort = "relevant", limit = 10, offset = 0, typing = true } = {}) {
    const since = from instanceof Date ? from.getTime() / 1000 : Number(from ?? 0);
    return withNewList(async (manifest) => {
      const { found, looked, rare, partsOf } = await find(manifest, String(text ?? ""), { board, author, since, sort, typing });
      const values = new Map(looked.flatMap(({ words }, place) => words.map((word, at) => [word, rare[place] * (at ? RANK.form : 1)])));
      const wantedAuthor = author ? String(author).toLowerCase() : null;
      const allowed = (name, at) => (!wantedAuthor || name.toLowerCase() === wantedAuthor) && at >= since;
      const show = async ([thread]) => {
        const cards = (await Promise.all(usefulParts(partsOf(thread), looked).map((part) => files.card(part)))).filter(Boolean);
        const best = bestPost(cards, values, allowed);
        if (!best) return null;
        const [{ i, t, b, g }] = cards;
        return { thread: i, post: best.id, title: t, excerpt: excerptOf(best), board: b, tags: g, author: best.author, at: best.at };
      };
      const hits = (await Promise.all(found.slice(offset, offset + limit).map(show))).filter(Boolean);
      return Object.assign(hits, { total: found.length, terms: [...values.keys()] });
    });
  }

  async function search(text, options) {
    try {
      return await run(text, options);
    } catch (error) {
      // A file went away between index.json and now: start again with the new list, once.
      if (error.status !== 404) throw error;
      await files.open(true);
      return run(text, options);
    }
  }
  const warm = async () => {
    const manifest = await files.open();
    await Promise.all([files.file(manifest.more, readMore), files.numbers(manifest.about, Uint8Array, ABOUT_PER_FILE)]);
  };
  return Object.assign(search, { warm });
}
