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

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSearch, publicFiles, updateSearch } from "../api/ready/search-files.js";
import { markWords, openSearch } from "../public/js/read/static-search.js";
import { SEARCH_DIR, readShard, readWords, termsOf } from "../public/js/shared/search-index.js";

const COMMON = "server lamp window garden bread river music paper yellow quick silent bridge copper market winter planet engine button".split(" ");

/** The same numbers every run. */
function dice(seed) {
  let state = seed;
  return (sides) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return (state >>> 8) % sides;
  };
}

const thread = (id, title, replies = [], more = {}) => ({
  id, board: "general", tags: [], title,
  posts: [`${title}\n\n${more.body ?? ""}`, ...replies].map((body, at) => ({ id: id * 100 + at, author: `member${at}`, at: 1_700_000_000 + id * 60 + at, body })),
  ...(more.board ? { board: more.board } : {}),
});

function apply(files, changes) {
  const next = new Map(files);
  for (const [key, bytes] of changes) {
    if (bytes) next.set(key, bytes);
    else next.delete(key);
  }
  return next;
}
const update = async (files, change) => updateSearch(async (key) => files.get(key) ?? null, change);

function searchIn(files, seen = []) {
  return openSearch({ base: "/", fetch: async (address) => {
    seen.push(address);
    const bytes = files().get(address.slice(1));
    return { ok: Boolean(bytes), status: bytes ? 200 : 404, arrayBuffer: async () => bytes.slice().buffer };
  } });
}

const latin = (bytes) => Buffer.from(bytes).toString("latin1");

/** Every word, id and text that can be read out of the files. */
function everything(files) {
  const manifest = JSON.parse(Buffer.from(files.get(`${SEARCH_DIR}index.json`)));
  const file = (name) => files.get(`${SEARCH_DIR}${name}.bin`);
  const words = manifest.tiers.flatMap(({ files: names }) => names).filter(Boolean).flatMap((name) => readShard(file(name)).terms);
  const lists = Object.values(manifest.words).flatMap((name) => [...readWords(file(name)).keys()]);
  return [...words, ...lists, ...[...files].map(([key, bytes]) => key + latin(bytes))].join("\n");
}

test("words: accents, plurals of scripts without spaces, and names with signs", () => {
  assert.deepEqual(termsOf("Él código C++ y C#, Ёлка"), ["el", "codigo", "c++", "y", "c#", "елка"]);
  assert.deepEqual(termsOf("東京都"), ["東京", "京都", "東", "京", "都"]);
  assert.deepEqual(termsOf("ใช้งาน").length, 4);
});

test("finds the right thread: whole titles, forms of a word, typos and half-typed words", async () => {
  const files = await buildSearch([
    thread(1, "How do I install the printer driver?", ["restart the machine first"]),
    thread(2, "Best bread recipe", ["use more water"], { body: "the crust stays soft" }),
    thread(3, "プリンターが動かない", ["東京のお店で直しました"]),
    thread(4, "¿Cómo separar las palabras de una cadena?"),
    ...Array.from({ length: 40 }, (_, at) => thread(at + 10, `${COMMON[at % 18]} ${COMMON[(at * 7) % 18]} question`)),
  ]);
  const search = searchIn(() => files);
  const first = async (text, options) => (await search(text, options))[0]?.thread;
  assert.equal(await first("installing printer drivers"), 1);
  assert.equal(await first("pritner"), 1);
  assert.equal(await first("prin"), 1);
  assert.equal(await first("crust"), 2);
  assert.equal(await first("東京"), 3);
  assert.equal(await first("como separar cadenas"), 4);
  assert.equal(await first("nothinglikethis"), undefined);
  const [hit] = await search("restart machine");
  assert.deepEqual({ thread: hit.thread, post: hit.post, author: hit.author, title: hit.title }, { thread: 1, post: 101, author: "member1", title: "How do I install the printer driver?" });
  assert.match(hit.excerpt, /restart the machine/);
});

test("board, author, since and newest first", async () => {
  const files = await buildSearch([thread(1, "yellow lamp"), thread(2, "yellow lamp", ["yellow too"], { board: "art" }), thread(3, "yellow lamp")]);
  const search = searchIn(() => files);
  const ids = async (text, options) => (await search(text, options)).map((hit) => hit.thread);
  assert.deepEqual(await ids("yellow", { board: "art" }), [2]);
  assert.deepEqual(await ids("yellow", { sort: "new" }), [3, 2, 1]);
  assert.deepEqual((await search("yellow", { author: "Member1" })).map((hit) => hit.post), [201]);
  assert.deepEqual(await ids("yellow", { since: 1_700_000_000 + 180, sort: "new" }), [3]);
  assert.deepEqual(await ids("", { board: "art" }), [2]);
});

test("a word under a spoiler is in no file", async () => {
  const files = await buildSearch([thread(1, "the ending", ["it was ||zanzibarian|| all along"])]);
  assert.doesNotMatch(everything(files), /zanzibar/);
});

test("the same calls give the same bytes, and a new thread rewrites a few small files", async () => {
  const roll = dice(5);
  const threads = Array.from({ length: 700 }, (_, at) => thread(at + 1, `${COMMON[roll(18)]} ${COMMON[roll(18)]} w${roll(4000)}`, [`x${roll(4000)} ${COMMON[roll(18)]}`]));
  const [one, two] = [await buildSearch(threads, 300), await buildSearch(threads, 300)];
  assert.deepEqual(one, two);
  const changes = await update(one, { put: [thread(900, "brand new thread")] });
  const written = [...publicFiles(changes)].filter(([, bytes]) => bytes);
  assert.ok(written.length <= 5, `${written.length} files`);
});

test("a long thread is found by a late reply, once", async () => {
  const replies = Array.from({ length: 90 }, (_, at) => `${COMMON[at % 18]} `.repeat(40) + (at === 80 ? "marmalade" : ""));
  const files = await buildSearch([thread(1, "a long talk", replies), thread(2, "bread")]);
  const hits = await searchIn(() => files)("marmalade talk");
  assert.deepEqual(hits.map(({ thread: id, post }) => [id, post]), [[1, 181]]);
});

test("a reader with an open page sees a removal at once", async () => {
  let files = await buildSearch([thread(1, "yellow lamp"), thread(2, "yellow river")]);
  const search = searchIn(() => files);
  assert.equal((await search("yellow")).length, 2);
  files = apply(files, await update(files, { remove: [1] }));
  const late = Date.now() + 10_000;
  const { now } = Date;
  Date.now = () => late;
  try {
    assert.deepEqual((await search("yellow")).map((hit) => hit.thread), [2]);
  } finally {
    Date.now = now;
  }
});

/** Runs work with a clock that is far enough on for index.json to be asked for again. */
async function laterOn(work) {
  const late = Date.now() + 10_000;
  const { now } = Date;
  Date.now = () => late;
  try {
    return await work();
  } finally {
    Date.now = now;
  }
}

test("a later search doesn't wait for the list of files, and what changed meanwhile still counts", async () => {
  let files = await buildSearch([thread(1, "yellow lamp"), thread(2, "yellow river"), thread(3, "purple boat")]);
  const asked = [];
  let slow = null; // the answer to index.json comes after everything else
  const search = openSearch({ base: "/", fetch: async (address) => {
    asked.push(address);
    const bytes = files.get(address.slice(1));
    if (slow && address.endsWith("index.json")) await slow;
    return { ok: Boolean(bytes), status: bytes ? 200 : 404, arrayBuffer: async () => bytes.slice().buffer };
  } });
  const slowly = (words) => laterOn(async () => {
    let arrive;
    slow = new Promise((done) => { arrive = done; });
    let isDone = false;
    asked.length = 0;
    const answer = search(words).finally(() => { isDone = true; });
    await new Promise((done) => { setTimeout(done, 50); });
    const [early, wasDone] = [[...asked], isDone];
    arrive();
    slow = null;
    const hits = await answer;
    return { early, wasDone, found: hits.map((hit) => hit.thread), all: [...asked] };
  });
  await search.warm();
  const same = await slowly("yellow");
  assert.ok(same.early.some((address) => address.includes("/t/")), "the results were ready before the list came");
  assert.equal(same.wasDone, false, "but nobody saw them yet");
  assert.deepEqual([same.found.toSorted(), same.all.length], [[1, 2], same.early.length]);
  // A search with the old list ran alongside, and nothing of it is shown.
  files = apply(files, await update(files, { remove: [1] }));
  const { now } = Date;
  Date.now = () => now() + 60_000;
  try {
    assert.deepEqual((await slowly("yellow")).found, [2]);
  } finally {
    Date.now = now;
  }
});

test("search gets its list before anybody asks for something", async () => {
  const files = await buildSearch([thread(1, "yellow lamp")]);
  const asked = [];
  const search = searchIn(() => files, asked);
  await search.warm();
  assert.ok(asked.some((address) => address.endsWith("index.json")));
  asked.length = 0;
  assert.equal((await search("yellow")).length, 1);
  assert.ok(!asked.some((address) => address.endsWith("index.json")));
});

test("what is removed is in no file afterwards, whatever happened before", async () => {
  for (const seed of [1, 2, 3]) {
    const roll = dice(seed);
    let files = new Map();
    const live = new Map();
    let next = 1;
    let canary = 0;
    const secret = () => `${String(canary++).padStart(5, "0").split("").reverse().map((digit) => "bcdfghjklm"[digit]).join("")}${["qa", "wo", "ez", "ru", "ty"][roll(5)]}canary`;
    const words = () => Array.from({ length: 6 }, () => COMMON[roll(18)]).join(" ");
    const post = (id) => {
      const [word, author] = [secret(), secret()];
      return { secrets: [word, author, `${id}`], post: { id, author, at: 1_600_000_000 + id % 1000, body: `${words()} ${word} ${words()}` } };
    };
    const threadOf = ({ id, title, posts }) => ({ id, board: "general", tags: [title.tag], title: title.text, posts: posts.map((entry) => entry.post) });
    const gone = new Set();
    const lose = (secrets) => secrets.forEach((word) => gone.add(word));
    for (let turn = 0; turn < 60; turn++) {
      const put = new Map();
      const remove = [];
      // The last run starts big enough for every tier and for common words with their own files.
      const start = seed === 3 && turn === 0 ? 1200 : 0;
      for (let change = start || roll(turn % 20 === 7 ? 80 : 6); change >= 0; change--) {
        const ids = start ? [] : [...live.keys()].filter((id) => !remove.includes(id));
        const id = ids[roll(ids.length || 1)];
        const kind = start || ids.length < 5 ? 0 : roll(6);
        if (kind <= 1) {
          const made = { id: 70_000_000 + next++ * 13, title: { text: `${words()} ${secret()}`, tag: secret() }, posts: [] };
          for (let left = roll(3); left >= 0; left--) made.posts.push(post(80_000_000 + next++ * 7));
          live.set(made.id, made);
          put.set(made.id, made);
        } else if (kind === 2) {
          const old = live.get(id);
          lose([`${id}`, old.title.tag, old.title.text.split(" ").at(-1), ...old.posts.flatMap(({ secrets }) => secrets)]);
          live.delete(id);
          put.delete(id);
          remove.push(id);
        } else {
          const old = live.get(id);
          if (kind === 3) old.posts.push(post(80_000_000 + next++ * 7));
          else if (kind === 4 && old.posts.length > 1) lose(old.posts.splice(roll(old.posts.length), 1)[0].secrets);
          else {
            const at = roll(old.posts.length);
            const { post: { id: same }, secrets } = old.posts[at];
            old.posts[at] = post(same);
            lose(secrets.slice(0, 2));
          }
          put.set(id, old);
        }
      }
      const changes = await update(files, { put: [...put.values()].map(threadOf), remove });
      files = apply(files, changes);
    }
    const text = everything(files);
    assert.ok(gone.size > 100);
    if (seed === 3) assert.ok(Object.keys(JSON.parse(Buffer.from(files.get(`${SEARCH_DIR}index.json`))).common).length > 10);
    assert.deepEqual([...gone].filter((word) => text.includes(word)), []);
    // And what stayed is all still found.
    const search = searchIn(() => files);
    for (const { id, posts } of [...live.values()].slice(-300)) {
      const { secrets: [word], post: { id: wanted } } = posts.at(-1);
      const [hit] = await search(word);
      assert.deepEqual([hit?.thread, hit?.post], [id, wanted]);
    }
  }
});

test("the list of which parts are in which tier always matches the files", async () => {
  const roll = dice(9);
  const thread = (id, word) => ({ id, board: "general", tags: [], title: `${COMMON[roll(18)]} ${COMMON[roll(18)]}`, posts: [{ id, author: `m${id % 9}`, at: 1_600_000_000 + id, body: `${COMMON[roll(18)]} ${word}` }] });
  let files = new Map();
  const reached = new Set();
  let next = 1;
  const live = new Set();
  for (let turn = 0; turn < 24; turn++) {
    const put = Array.from({ length: turn % 6 === 0 ? 300 : 1 + roll(30) }, () => thread(next++, "extra"));
    const old = [...live];
    const remove = Array.from({ length: roll(20) }, () => old[roll(old.length || 1)]).filter(Boolean);
    const again = [...new Set(Array.from({ length: roll(10) }, () => old[roll(old.length || 1)]))].filter((id) => id && !remove.includes(id)).map((id) => thread(id, "changed"));
    files = apply(files, await update(files, { put: [...put, ...again], remove }));
    for (const { id } of put) live.add(id);
    for (const id of remove) live.delete(id);

    const fresh = JSON.parse(new TextDecoder().decode(files.get("search-state/fresh.json")));
    const { tiers } = JSON.parse(new TextDecoder().decode(files.get("ready/search/index.json")));
    const inTier = tiers.map(({ files: names }) => new Set(names.filter(Boolean).flatMap((name) => {
      const shard = readShard(files.get(`ready/search/${name}.bin`));
      return shard.terms.flatMap((_, at) => shard.list(at).filter((__, place) => place % 2 === 0));
    })));
    assert.deepEqual(inTier.map(({ size }) => size), tiers.map(({ parts }) => parts), `turn ${turn}`);
    for (const tier of [0, 1]) assert.deepEqual([...inTier[tier]].sort(), [...fresh[tier]].sort(), `turn ${turn}, tier ${tier}`);
    assert.equal(inTier.reduce((sum, { size }) => sum + size, 0), live.size);
    for (const [tier, { size }] of inTier.entries()) if (size) reached.add(tier);
  }
  assert.deepEqual([...reached].sort(), [0, 1, 2]);
});

test("the words that were found are marked, whole words and in any script", () => {
  const marked = (text, terms) => markWords(text, terms).filter(({ hit }) => hit).map((part) => part.text);
  assert.deepEqual(marked("Go on, a good Café or two CAFE", ["go", "cafe"]), ["Go", "Café", "CAFE"]);
  assert.deepEqual(marked("我在东京都工作", ["东京", "京都"]), ["东京"]);
  assert.deepEqual(marked("nothing here", ["cat"]), []);
  assert.equal(markWords("a <b> cat!", ["cat"]).map(({ text }) => text).join(""), "a <b> cat!");
});
