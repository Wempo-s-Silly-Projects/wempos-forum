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

// Makes and updates the ready-made search: files that let a reader's browser
// search every public thread without asking the server anything.
//
//   updateSearch(read, { put, remove })
//     read(key)  -> Promise<Uint8Array|null>, what an earlier call wrote
//     put        threads { id, board, tags, title, posts: [{ id, author, at, body }] }, new or changed,
//                whole, the first post first. Only what everyone may read.
//     remove     ids of threads that must go
//   -> Map(key -> Uint8Array, or null for "delete this"), only what changed.
//      Keys under ready/search/ are public files; keys under search-state/ stay private.
// The same calls in the same order give the same bytes. Apply the whole Map or none of it.
//
// A thread is cut into PARTS of up to PART_CHARS of text (nearly always one).
// Every part has a number. Files under ready/search/ (names made from the
// content, except the first two):
//   index.json     which files make up the search now. Ask for it anew each time.
//   t/<n>.json     what 8 parts say: { part: { i: thread, t: title, b: board, g: tags, p: [[post, author, at, text]] } }
//   <hash>.bin     words -> parts, with a weight and whether the word is in the title. A word's
//                  file is picked by its first three or four letters. Three tiers, as in a
//                  log-structured database: 0 is one file for the newest 48 parts, 1 is 64 files
//                  for the next 512, 2 is up to 1024 files for the rest. A full tier is poured
//                  into the next one. Very common words in tier 2 have files of their own.
//   <hash>.bin     also: the words by length (to find typos), which parts belong to an earlier
//                  part's thread, the dates of 1024 parts, the size of 4096 parts.
//
// What a change touches: a new thread or reply rewrites index.json, one t/ file, one file each
// of dates and sizes, and tier 0. A thread that is edited or removed is also cut out of each file
// of its tier that holds one of its words. The search-state/ keys say which those are, so no other
// thread's text is needed. Nothing of a removed post stays: its words, parts, dates and sizes are
// taken out, and a word that only it had goes from the word lists too.
// Measured (public files written, KB in all) with 14,900 real threads, 2,683 files, 28 MB:
//   new thread or reply      5 files,    33 KB (one in 48 pours tier 0: about 83 files, 60 KB)
//   new thread removed       5 files,    48 KB
//   old thread removed     136 files, 1,260 KB (most seen: 326 files, 2,850 KB)
//
// What a reader downloads for a first search there (compressed as Cloudflare does): about 110-135 KB
// for two or three words, 190-230 KB for a whole question, 190-240 KB when a word is misspelled,
// in 20 to 32 requests. A later search only gets the files of words it has not seen.
//
// Fresh files: a <hash>.bin never changes, so it may be cached for ever. index.json and t/ are
// fetched with cache "no-cache" (the server answers 304 when they are the same). The browser
// asks for index.json again when its copy is over 5 seconds old and drops what that no longer
// names, so a removed post is gone from an open page's next search.
import { maskSpoilers, plainWords } from "../../public/js/shared/markdown-core.js";
import {
  ABOUT_PER_FILE, CARDS_PER_FILE, DATES_PER_FILE, GROUPS, IN_TITLE, SEARCH_DIR, authorTerm, boardTerm, groupOf, isPlainWord,
  packAbout, packWeight, readMore, readShard, readWords, termsOf, writeMore, writeShard, writeWords,
} from "../../public/js/shared/search-index.js";

const STATE_DIR = "search-state/";
const MANIFEST = `${SEARCH_DIR}index.json`;
const PART_CHARS = 6000;
const CARD_POST_CHARS = 1000;
const TIER_PARTS = [48, 512, Infinity];
const TIER_FILES = [1, 64];
const PARTS_PER_FILE = 32;
const THREADS_PER_STATE = 64;
// A word in more than a fifth of the big tier gets a file of its own, so nobody
// downloads "the" along with "theme", and a smaller one with only the threads that
// have it in their title: a long question makes do with that.
const COMMON_SHARE = 0.2;
const COMMON_FROM = 1000;
const WORD_LENGTHS = { least: 4, most: 20 };

// How much a word counts by where it stands, and how much a long text waters it down.
const FIELDS = {
  title: { weight: 3, usual: 9, water: 0.5 },
  first: { weight: 1, usual: 90, water: 0.6 },
  rest: { weight: 0.8, usual: 150, water: 0.35 },
  tags: { weight: 2, usual: 1, water: 0 },
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const toJson = (value) => encoder.encode(JSON.stringify(value));
const fromJson = (bytes) => JSON.parse(decoder.decode(bytes));

async function contentName(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return btoa(String.fromCharCode(...digest.subarray(0, 7))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** A short print of a post, to see whether it changed. */
function printOf(...values) {
  const text = JSON.stringify(values);
  let one = 0xdeadbeef;
  let two = 0x41c6ce57;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    one = Math.imul(one ^ code, 2654435761);
    two = Math.imul(two ^ code, 1597334677);
  }
  one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909);
  two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909);
  return `${(two >>> 0).toString(36)}.${(one >>> 0).toString(36)}`;
}

// ---- reading and writing -----------------------------------------------------------

const emptyManifest = () => ({ v: 1, parts: 0, next: 0, tiers: TIER_PARTS.map(() => ({ parts: 0, files: [] })), common: {}, words: {}, more: "", dates: [], about: [] });

/** The files as they will be: what this call wrote, over what was there. */
class Desk {
  constructor(read) {
    this.readOld = read;
    this.out = new Map();
  }
  async read(key) {
    return this.out.has(key) ? this.out.get(key) : ((await this.readOld(key)) ?? null);
  }
  async json(key, empty) {
    const bytes = await this.read(key);
    return bytes ? fromJson(bytes) : empty;
  }
  write(key, bytes) {
    this.out.set(key, bytes);
  }
  named(name) {
    return name ? this.read(`${SEARCH_DIR}${name}.bin`) : null;
  }
  async add(bytes) {
    const name = await contentName(bytes);
    this.write(`${SEARCH_DIR}${name}.bin`, bytes);
    return name;
  }
}

const namesIn = (manifest) => [...manifest.tiers.flatMap(({ files }) => files), ...Object.values(manifest.common).flatMap(({ all, titles }) => [all, titles]), ...Object.values(manifest.words), manifest.more, ...manifest.dates, ...manifest.about].filter(Boolean);

// ---- one thread to parts --------------------------------------------------------------

const withoutUrls = (text) => text.replace(/https?:\/\/(?:www\.)?/gu, " ");

/** The first post without its first line, when that line is the title. */
function firstText(body, title) {
  const text = maskSpoilers(body).trimStart();
  const end = text.indexOf("\n");
  const line = end < 0 ? text : text.slice(0, end);
  return line.trim() === title ? text.slice(line.length) : text;
}

const textOf = (post, title) => plainWords(post.first ? firstText(post.body, title) : post.body);

function count(weights, text, field) {
  const { weight, usual, water } = FIELDS[field];
  const terms = termsOf(text);
  const each = weight / (1 - water + (water * terms.length) / usual);
  for (const term of terms) weights.set(term, (weights.get(term) ?? 0) + each);
}

/** Every term of a part with its weight. `posts` carry their plain `text`. */
function weigh(thread, posts, hasFirst) {
  const weights = new Map();
  if (hasFirst) {
    count(weights, thread.title, "title");
    count(weights, (thread.tags ?? []).join(" "), "tags");
    count(weights, withoutUrls(posts[0].text), "first");
  }
  count(weights, withoutUrls(posts.slice(hasFirst ? 1 : 0).map(({ text }) => text).join("\n")), "rest");
  const title = new Set(hasFirst ? termsOf(thread.title) : []);
  const terms = new Map([...weights].map(([term, weight]) => [term, packWeight(weight) + (title.has(term) ? IN_TITLE : 0)]));
  terms.set(boardTerm(thread.board), 0);
  for (const { author } of posts) terms.set(authorTerm(author), 0);
  return { terms, about: packAbout(posts.length, title.size) };
}

function groupBits(terms) {
  const bits = new Uint8Array(GROUPS / 8);
  for (const term of terms.keys()) {
    const group = groupOf(term);
    bits[group >> 3] |= 1 << (group & 7);
  }
  return btoa(String.fromCharCode(...bits));
}
const groupsIn = (text) => [...atob(text)].flatMap((char, at) => Array.from({ length: 8 }, (_, bit) => (char.charCodeAt(0) >> bit) & 1 ? at * 8 + bit : -1)).filter((group) => group >= 0);

/** Posts in order, packed until a part is full. */
function pack(posts) {
  const parts = [];
  let size = Infinity;
  for (const post of posts) {
    if (size + post.text.length > PART_CHARS) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1).push(post);
    size += post.text.length;
  }
  return parts;
}

/** Which old parts still hold, which go, and which posts need a new one. */
function compare(old, thread, isFresh) {
  const head = printOf(thread.board, thread.tags, thread.title);
  const posts = thread.posts.map((post, at) => ({ ...post, first: at === 0, print: `${post.id}.${printOf(post.author, post.at, post.body, at === 0)}` }));
  const now = new Set(posts.map(({ print }) => print));
  const still = old?.head === head ? old.parts.filter((part) => part.prints.every((print) => now.has(print))) : [];
  const held = new Set(still.flatMap(({ prints }) => prints));
  const missing = posts.filter(({ print }) => !held.has(print));
  // The newest part takes a reply in while it has room and is still in the small file.
  const last = still.at(-1);
  const open = missing.length && last && isFresh(last.part) && last.chars < PART_CHARS ? last : null;
  const kept = still.filter((part) => part !== open);
  const loose = open ? posts.filter(({ print }) => !held.has(print) || open.prints.includes(print)) : missing;
  return { head, kept, gone: (old?.parts ?? []).filter((part) => !kept.includes(part)), loose };
}

// ---- the tiers -------------------------------------------------------------------------

const filesFor = (tier, parts) => TIER_FILES[tier] ?? Math.min(GROUPS, Math.max(64, 2 ** Math.ceil(Math.log2(parts / PARTS_PER_FILE))));

/** Cuts parts out of a sorted [part, weight, ...] list. */
function without(list, gone) {
  const out = [];
  for (let at = 0; at < list.length; at += 2) if (!gone.has(list[at])) out.push(list[at], list[at + 1]);
  return out;
}

function merge(one, two) {
  if (!one || !two) return one ?? two;
  if (one.at(-2) < two[0]) return one.concat(two);
  const pairs = [];
  for (const list of [one, two]) for (let at = 0; at < list.length; at += 2) pairs.push([list[at], list[at + 1]]);
  return pairs.sort((a, b) => a[0] - b[0]).flat();
}

const isTypable = (term) => term.length >= WORD_LENGTHS.least && term.length <= WORD_LENGTHS.most && isPlainWord(term);
const commonness = (parts) => Math.min(31, Math.round(2 * Math.log2(parts)));
const wordsKey = (tier, term) => `${tier}.${term.length}`;
// In a big forum a word in one part only is mostly a typo itself.
const leastParts = (tier) => (tier === 2 ? 2 : 1);

const COMMON_TIER = 2;

const allTerms = (bytes) => {
  const shard = readShard(bytes);
  return shard.terms.map((term, at) => [term, shard.list(at)]);
};

async function addCommon(desk, term, list) {
  const titles = list.flatMap((part, at) => (at % 2 === 0 && list[at + 1] >= IN_TITLE ? [part, list[at + 1]] : []));
  return {
    all: await desk.add(writeShard([[term, list]])),
    titles: titles.length ? await desk.add(writeShard([[term, titles]])) : "",
    parts: list.length / 2,
  };
}

/** Takes parts out of the files of one tier. `gone`: Map(part -> its groups). */
async function cutOut(desk, manifest, tier, gone) {
  const { files } = manifest.tiers[tier];
  const groups = new Set([...gone.values()].flat());
  const changed = new Map();
  const cut = async (name) => {
    const terms = new Map();
    for (const [term, list] of allTerms(await desk.named(name))) {
      const left = without(list, gone);
      if (left.length) terms.set(term, left);
      if (tier && left.length !== list.length && isTypable(term)) changed.set(term, left.length / 2);
    }
    return terms.size ? desk.add(writeShard(terms)) : "";
  };
  for (const place of new Set([...groups].map((group) => group % files.length))) if (files[place]) files[place] = await cut(files[place]);
  if (tier === COMMON_TIER) {
    for (const [term, { all: name }] of Object.entries(manifest.common)) {
      if (!groups.has(groupOf(term))) continue;
      const [[, list]] = allTerms(await desk.named(name));
      const left = without(list, gone);
      if (left.length === list.length) continue;
      if (left.length) manifest.common[term] = await addCommon(desk, term, left);
      else delete manifest.common[term];
      if (isTypable(term)) changed.set(term, left.length / 2);
    }
  }
  manifest.tiers[tier].parts -= gone.size;
  const byKey = Map.groupBy(changed, ([term]) => wordsKey(tier, term));
  for (const [key, terms] of byKey) {
    if (!manifest.words[key]) continue;
    const words = readWords(await desk.named(manifest.words[key]));
    for (const [term, parts] of terms) {
      if (parts >= leastParts(tier)) words.set(term, commonness(parts));
      else words.delete(term);
    }
    if (words.size) manifest.words[key] = await desk.add(writeWords(words));
    else delete manifest.words[key];
  }
}

/** Puts new parts in the first tier with room for them and everything in the tiers before it. */
async function pour(desk, manifest, added, size) {
  let tier = 0;
  let parts = size + manifest.tiers[0].parts;
  while (parts > TIER_PARTS[tier]) {
    tier++;
    parts += manifest.tiers[tier].parts;
  }
  const upper = manifest.tiers.slice(0, tier).flatMap(({ files }) => files).filter(Boolean);
  const target = manifest.tiers[tier];
  const total = filesFor(tier, parts);
  const step = Math.min(total, target.files.length || total);
  // New terms by where they go. Files are read in steps that hold whole old and new files.
  const incoming = Array.from({ length: step }, () => new Map());
  const take = (term, list) => {
    const bucket = incoming[groupOf(term) % step];
    bucket.set(term, merge(bucket.get(term), list));
  };
  for (const name of upper) for (const [term, list] of allTerms(await desk.named(name))) take(term, list);
  for (const [term, list] of added) take(term, list);

  const files = Array.from({ length: total }, () => "");
  const words = new Map();
  const wasCommon = tier === COMMON_TIER ? Map.groupBy(Object.entries(manifest.common), ([term]) => groupOf(term) % step) : new Map();
  const isCommon = (list) => tier === COMMON_TIER && parts >= COMMON_FROM && list.length / 2 > parts * COMMON_SHARE;
  if (tier === COMMON_TIER) manifest.common = {};
  for (let bucket = 0; bucket < step; bucket++) {
    const terms = incoming[bucket];
    for (let place = bucket; place < target.files.length; place += step) {
      if (!target.files[place]) continue;
      for (const [term, list] of allTerms(await desk.named(target.files[place]))) terms.set(term, terms.has(term) ? merge(list, terms.get(term)) : list);
    }
    for (const [term, { all: name }] of wasCommon.get(bucket) ?? []) for (const [, list] of allTerms(await desk.named(name))) terms.set(term, merge(list, terms.get(term)));
    for (const [term, list] of terms) if (isCommon(list)) manifest.common[term] = await addCommon(desk, term, list);
    const split = Map.groupBy([...terms].filter(([, list]) => !isCommon(list)), ([term]) => groupOf(term) % total);
    for (const [place, entries] of split) files[place] = await desk.add(writeShard(entries));
    if (tier) {
      for (const [term, list] of terms) {
        const found = list.length / 2;
        if (found < leastParts(tier) || !isTypable(term)) continue;
        const key = wordsKey(tier, term);
        if (!words.has(key)) words.set(key, new Map());
        words.get(key).set(term, commonness(found));
      }
    }
    incoming[bucket] = null;
  }
  for (let above = 0; above < tier; above++) manifest.tiers[above] = { parts: 0, files: [] };
  manifest.tiers[tier] = { parts, files };
  if (tier) {
    const isOld = (key) => Number(key.split(".")[0]) <= tier;
    manifest.words = Object.fromEntries(Object.entries(manifest.words).filter(([key]) => !isOld(key)));
    for (const [key, list] of [...words].sort((one, two) => (one[0] < two[0] ? -1 : 1))) manifest.words[key] = await desk.add(writeWords(list));
  }
  return tier;
}

// ---- cards and dates ---------------------------------------------------------------------

async function writeCards(desk, cards) {
  for (const [file, changed] of Map.groupBy(cards, ([part]) => Math.floor(part / CARDS_PER_FILE))) {
    const key = `${SEARCH_DIR}t/${file}.json`;
    const all = await desk.json(key, {});
    for (const [part, card] of changed) {
      if (card) all[part] = card;
      else delete all[part];
    }
    desk.write(key, Object.keys(all).length ? toJson(all) : null);
  }
}

/** One number for every part, `perFile` to a file: `kind` is the manifest's list of them. */
async function writeNumbers(desk, manifest, kind, NumberArray, perFile, numbers) {
  for (const [file, changed] of Map.groupBy(numbers, ([part]) => Math.floor(part / perFile))) {
    const old = await desk.named(manifest[kind][file]);
    const all = new NumberArray(perFile);
    if (old) new Uint8Array(all.buffer).set(old);
    for (const [part, number] of changed) all[part % perFile] = number;
    while (manifest[kind].length <= file) manifest[kind].push("");
    const end = all.findLastIndex(Boolean) + 1;
    manifest[kind][file] = end ? await desk.add(new Uint8Array(all.buffer, 0, end * NumberArray.BYTES_PER_ELEMENT)) : "";
  }
}

// ---- the update ------------------------------------------------------------------------------

/** See the top of this file. */
export async function updateSearch(read, { put = [], remove = [] }) {
  const desk = new Desk(read);
  const before = await desk.json(MANIFEST, null);
  const manifest = structuredClone(before ?? emptyManifest());
  const fresh = await desk.json(`${STATE_DIR}fresh.json`, [[], []]);
  const tierOf = (part) => (fresh[0].includes(part) ? 0 : fresh[1].includes(part) ? 1 : 2);
  const more = manifest.more ? readMore(await desk.named(manifest.more)) : new Map();

  const wanted = new Map([...remove.map((id) => [id, null]), ...put.map((thread) => [thread.id, thread.posts.length ? thread : null])]);
  const gone = [new Map(), new Map(), new Map()];
  const added = new Map();
  const newParts = [];
  const cards = new Map();
  const dates = new Map();
  const abouts = new Map();

  for (const [file, ids] of Map.groupBy([...wanted.keys()], (id) => Math.floor(id / THREADS_PER_STATE))) {
    const key = `${STATE_DIR}threads/${file}.json`;
    const states = await desk.json(key, {});
    for (const id of ids) {
      const thread = wanted.get(id);
      const old = states[id];
      const { head, kept, gone: leaving, loose } = thread
        ? compare(old, thread, (part) => tierOf(part) === 0)
        : { kept: [], gone: old?.parts ?? [], loose: [] };
      for (const { part, groups } of leaving) {
        gone[tierOf(part)].set(part, groupsIn(groups));
        cards.set(part, null);
        dates.set(part, 0);
        abouts.set(part, 0);
        more.delete(part);
      }
      const numbers = leaving.map(({ part }) => part).sort((one, two) => one - two);
      const made = pack(loose.map((post) => ({ ...post, text: textOf(post, thread.title) }))).map((posts) => {
        const part = numbers.shift() ?? manifest.next++;
        const { terms, about } = weigh(thread, posts, posts[0].first);
        for (const [term, weight] of terms) {
          if (!added.has(term)) added.set(term, []);
          added.get(term).push([part, weight]);
        }
        newParts.push(part);
        cards.set(part, {
          i: id, t: thread.title, b: thread.board, g: thread.tags ?? [],
          p: posts.map(({ id: post, author, at, text }) => [post, author, at, text.length > CARD_POST_CHARS ? text.slice(0, CARD_POST_CHARS).toWellFormed() : text]),
        });
        abouts.set(part, about);
        dates.set(part, Math.max(...posts.map(({ at }) => at)));
        return { part, prints: posts.map(({ print }) => print), chars: posts.reduce((sum, { text }) => sum + text.length, 0), groups: groupBits(terms) };
      });
      const parts = [...kept, ...made].sort((one, two) => one.part - two.part);
      for (const { part } of parts) {
        if (part === parts[0].part) more.delete(part);
        else more.set(part, parts[0].part);
      }
      if (parts.length) states[id] = { head, parts };
      else delete states[id];
    }
    desk.write(key, Object.keys(states).length ? toJson(states) : null);
  }

  for (const [tier, parts] of gone.entries()) if (parts.size) await cutOut(desk, manifest, tier, parts);
  const left = fresh.map((parts, tier) => parts.filter((part) => !gone[tier].has(part)));
  let tiers = left;
  if (newParts.length) {
    const sorted = [...added].map(([term, list]) => [term, list.sort((one, two) => one[0] - two[0]).flat()]);
    const tier = await pour(desk, manifest, sorted, newParts.length);
    tiers = [0, 1].map((place) => (place < tier ? [] : place > tier ? left[place] : [...left.slice(0, place + 1).flat(), ...newParts]));
  }
  desk.write(`${STATE_DIR}fresh.json`, toJson(tiers));
  await writeCards(desk, [...cards]);
  await writeNumbers(desk, manifest, "dates", Uint32Array, DATES_PER_FILE, [...dates]);
  await writeNumbers(desk, manifest, "about", Uint8Array, ABOUT_PER_FILE, [...abouts]);
  manifest.more = more.size ? await desk.add(writeMore(more)) : "";
  manifest.parts = manifest.tiers.reduce((sum, { parts }) => sum + parts, 0);
  desk.write(MANIFEST, toJson(manifest));

  // Only what is really new goes out, and files nothing points to any more go away.
  const used = new Set(namesIn(manifest));
  const had = new Set(before ? namesIn(before) : []);
  const isStray = (key) => key.endsWith(".bin") && !used.has(key.slice(SEARCH_DIR.length, -4));
  const isKnown = (key) => key.endsWith(".bin") && had.has(key.slice(SEARCH_DIR.length, -4));
  return new Map([
    ...[...desk.out].filter(([key]) => !isStray(key) && !isKnown(key)),
    ...[...had].filter((name) => !used.has(name)).map((name) => [`${SEARCH_DIR}${name}.bin`, null]),
  ]);
}

/** The whole search from nothing: Map(key -> bytes), public files and state. Threads go in by `step` at a time. */
export async function buildSearch(threads, step = 2000) {
  const all = new Map();
  for (let at = 0; at < threads.length; at += step) {
    const changes = await updateSearch(async (key) => all.get(key) ?? null, { put: threads.slice(at, at + step) });
    for (const [key, bytes] of changes) {
      if (bytes) all.set(key, bytes);
      else all.delete(key);
    }
  }
  return all;
}

/** Only the files readers may have. */
export const publicFiles = (files) => new Map([...files].filter(([key]) => key.startsWith(SEARCH_DIR)));
