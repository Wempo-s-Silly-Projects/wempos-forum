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


// Reads an old forum that is still open, the way a guest sees it, with its
// owner's yes. It runs in the owner's browser; the forum's Worker
// (api/import/crawl.js) only fetches, a few pages a call and at its own pace.
//
// It goes from the front page to the boards, reads every board page, and then
// the topics, the shortest first: if the old forum dies halfway, most topics
// are safe by then. Ways on are the links the pages themselves have, so it
// works in any theme. The engine readers say what a page is and how much is
// still to come.
import { MAX_PAGES_PER_CALL, readAddress, readFrames, robotsAllow } from "./crawl-rules.js";
import { parseHtml } from "./html-tree.js";

const SURE_ENOUGH = 0.5;
const USUAL_POSTS_PER_PAGE = 15;
const FIRST_WAIT_MS = 5000;
const LONGEST_WAIT_MS = 5 * 60_000;
/** Waits in a row with nothing in between (5 s, 10 s ... 5 min: about 15 minutes), then it stops. */
const MAX_ROUNDS = 8;
/** Longer than this isn't a break anymore: the owner can come back later. */
const LONGEST_BREAK_MS = 60 * 60_000;
const MAX_TRIES = 3;
/** Seconds of pages one call to the Worker takes at most. */
const CALL_MS = 25_000;

/**
 * The crawl can't go on now. The same state goes on later.
 * code: "budget" (until midnight UTC), "slow", "down", "guard" (a "are you
 * human" page), or the Worker's own code. waitMs: how long, when known.
 */
export class CrawlStopped extends Error {
  constructor(code, waitMs = 0, cause = undefined) {
    super(`the crawl stopped: ${code}`, { cause });
    this.name = "CrawlStopped";
    this.code = code;
    this.waitMs = waitMs;
  }
}

/** A new crawl of what /crawl/verify answered. Only plain values, so IndexedDB takes it as it is. */
export function newCrawl({ base, robots, gapMs = 1000 }) {
  const front = { url: base, kind: "index", id: "", key: "index:" };
  return {
    version: 1, base, robots: robots ?? { rules: [], delay: 0 }, gapMs, engine: "generic", isEngineSure: false, root: null,
    seen: { [front.key]: true }, // every page asked for or waiting, by its key
    todo: { boards: [front], more: [], topics: [] },
    flying: [], // handed out, not finished yet: asked again when a stopped crawl goes on
    boards: {}, topics: {}, // by id: { name, topics } and { posts, pages, got }
    done: 0, workMs: 0, perPage: 0, isSorted: true, isOver: false,
    closed: [], // [{ url, kind, id }]: a guest may not read these
    blocked: [], // [{ url, kind, id, name }]: robots.txt says no
    failed: [], // [{ url, kind, id, why }]
  };
}

// ---- reading a page ----

const label = (name) => {
  try {
    return new TextDecoder(name);
  } catch {
    return null;
  }
};

/** The page's text, by its own word for how it is written. */
export function decodePage(bytes, type = "") {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder().decode(bytes);
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const named = /charset\s*=\s*["']?([\w-]{2,40})/i;
  const [, name] = named.exec(type) ?? named.exec(start) ?? [];
  if (name) return (label(name) ?? new TextDecoder("windows-1252")).decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The reader that knows this page best, and what it reads there. */
function readPage(state, readers, page) {
  if (!state.isEngineSure) {
    const scores = readers.map((reader) => [reader.detect(page), reader]).filter(([score]) => score > 0);
    const [score, reader] = scores.sort(([one], [other]) => other - one)[0] ?? [0, null];
    if (score >= SURE_ENOUGH && reader.id !== "generic") {
      Object.assign(state, { engine: reader.id, isEngineSure: true });
      // What was listed before we knew: the Worker takes only this software's addresses now.
      for (const [name, list] of Object.entries(state.todo)) state.todo[name] = list.filter(({ url }) => readAddress(url, state.engine, state.base));
    }
  }
  return readers.find(({ id }) => id === state.engine)?.read(page) ?? null;
}

function* linksOf(page) {
  const from = URL.parse(page.tree.first("base")?.attr("href") ?? "", page.url)?.href ?? page.url;
  for (const el of page.tree.all('a[href], link[rel="next"]')) {
    const url = URL.parse(el.attr("href"), from);
    if (url) yield url.href;
  }
}

// ---- where to go next ----

/** Renamed addresses have words for ids, and a member can call a topic "constructor" or "__proto__". */
const own = (map, id, fresh) => {
  if (!Object.hasOwn(map, id)) Object.defineProperty(map, id, { value: fresh, writable: true, enumerable: true, configurable: true });
  return Object.getOwnPropertyDescriptor(map, id).value;
};
const topicOf = (state, id) => own(state.topics, id, { posts: 0, pages: 1, got: 0 });
const boardOf = (state, id) => own(state.boards, id, { name: "", topics: 0 });

/** Takes over what the reader says about sizes. */
function noteFacts(state, facts) {
  for (const { id, name, topicCount, link } of facts?.boards ?? []) {
    const board = boardOf(state, id);
    Object.assign(board, { name: name || board.name, topics: topicCount || board.topics, ...(link ? { isLink: true } : {}) });
  }
  for (const { id, postCount, movedTo } of facts?.topics ?? []) if (postCount && !movedTo) topicOf(state, id).posts = postCount;
  if (facts?.topic?.id) {
    const topic = topicOf(state, facts.topic.id);
    topic.pages = Math.max(topic.pages, facts.topic.pages || 1);
    topic.posts = facts.topic.postCount || topic.posts;
    state.perPage = Math.max(state.perPage, facts.posts?.length ?? 0);
  }
}

/** Puts a page on the list, once. */
function add(state, list, { url, kind, id, key, root }) {
  if (state.seen[key] || (kind === "board" && boardOf(state, id).isLink)) return;
  if (kind === "board" || kind === "topic") state.root ??= root;
  if (kind !== "index" && root !== state.root) return; // another forum on the same site
  state.seen[key] = true;
  if (!robotsAllow(state.robots.rules, url)) {
    state.blocked.push({ url, kind, id, name: kind === "board" ? boardOf(state, id).name : "" });
    return;
  }
  if (kind === "topic") topicOf(state, id);
  if (list === "topics") state.isSorted = false;
  state.todo[list].push({ url, kind, id, key });
}

/** The ways on from a page. From a topic only to its own other pages: links in posts lead anywhere. */
function follow(state, from, page) {
  for (const href of linksOf(page)) {
    const link = readAddress(href, state.engine, state.base);
    if (!link || link.kind === "image") continue;
    if (from.kind === "topic") {
      if (link.kind === "topic" && link.id === from.id) add(state, "more", link);
    } else add(state, link.kind === "topic" ? "topics" : "boards", link);
  }
}

const postsIn = (state, { id }) => topicOf(state, id).posts || state.perPage || USUAL_POSTS_PER_PAGE;

/** The next few pages: boards, then the rest of topics already begun, then new ones. */
function take(state, count, order) {
  const { boards, more, topics } = state.todo;
  if (!boards.length && !state.isSorted) {
    if (order === "small") topics.sort((one, other) => postsIn(state, one) - postsIn(state, other));
    state.isSorted = true;
  }
  const list = [boards, more, topics].find(({ length }) => length) ?? [];
  const first = list.splice(0, count);
  return list === more ? [...first, ...topics.splice(0, count - first.length)] : first;
}

// ---- how far it is ----

const pagesOf = (state, { posts, pages }) => Math.max(pages, Math.ceil(posts / (state.perPage || USUAL_POSTS_PER_PAGE)) || 1);

export function crawlProgress(state) {
  const { todo, topics, boards, done, workMs, gapMs, flying } = state;
  const known = Object.values(topics);
  const begun = known.filter(({ got }) => got > 0);
  const onList = todo.boards.length + flying.filter(({ kind }) => kind !== "topic").length;
  const promised = todo.boards.length ? Object.values(boards).reduce((sum, board) => sum + (board.isLink ? 0 : board.topics), 0) : 0;
  const perTopic = known.length ? known.reduce((sum, topic) => sum + pagesOf(state, topic), 0) / known.length : 1;
  const topicPages = known.reduce((sum, topic) => sum + Math.max(0, pagesOf(state, topic) - topic.got), 0);
  const left = state.isOver ? 0 : Math.round(onList + topicPages + Math.max(0, promised - known.length) * perTopic);
  const eachMs = Math.max(gapMs, done >= 20 ? workMs / done : 0);
  return {
    pages: done, pagesLeft: left, topics: begun.length, topicsKnown: Math.max(known.length, promised),
    secondsLeft: Math.ceil((left * eachMs) / 1000), closed: state.closed.length, blocked: state.blocked.length, failed: state.failed.length,
  };
}

/** Topics whose own page count is higher than what came: [{ id, pages, got }] */
export const shortTopics = (state) => Object.entries(state.topics).filter(([, { pages, got }]) => got < pages).map(([id, { pages, got }]) => ({ id, pages, got }));

// ---- the crawl ----

const placeOf = ({ url, kind, id }) => ({ url, kind, id });
/** These say something about the old forum, not about the page. */
const FORUM_TROUBLE = new Set(["slow", "down", "guard", "later"]);

/** What a refusal of the Worker itself means: { code, waitMs } to wait it out, or it throws. */
function readRefusal(error) {
  const code = String(error?.code ?? "");
  const waitMs = (Number(error?.waitSeconds) || 0) * 1000;
  if (code === "import_crawl_budget") throw new CrawlStopped("budget", waitMs, error);
  if (code === "import_crawl_wait") return { code: "slow", waitMs };
  if (code === "rate_limited") return { code: "slow", waitMs: waitMs || 60_000 };
  const status = Number(error?.status) || 0;
  if (code === "import_crawl_down" || status === 0 || status >= 500) return { code: "down", waitMs: 0 };
  throw new CrawlStopped(code || "refused", 0, error);
}

/**
 * Every page a guest can reach, one by one: { url, html, at, from, status, tree }.
 *   state    newCrawl(what verify answered), or the one kept from last time.
 *            It is changed in place; keep it now and then (a page still being
 *            handled is asked again). When it ends: closed, blocked, failed.
 *   readers  the engine readers: [{ id, detect, read }]
 *   io       pages({ urls, engine }) -> the Worker's answer as a ReadableStream
 *            (throws { status, code, waitSeconds }), sleep(ms), now()
 *   order    "small": the shortest topics first; "new": the way the boards have them
 */
export async function* crawl({ state, readers, io, onProgress = () => {}, order = "small" }) {
  const back = state.flying.splice(0);
  state.todo.more.unshift(...back.filter(({ kind }) => kind === "topic"));
  state.todo.boards.unshift(...back.filter(({ kind }) => kind !== "topic"));
  const perCall = Math.max(1, Math.min(MAX_PAGES_PER_CALL, 1 + Math.floor(CALL_MS / state.gapMs)));
  let rounds = 0;

  const land = (entry) => { state.flying = state.flying.filter(({ key }) => key !== entry.key); };
  const again = (entry) => {
    land(entry);
    state.todo[entry.kind === "topic" ? "more" : "boards"].unshift(entry);
  };
  const giveUp = (entry, why) => {
    land(entry);
    if (why === "closed") state.closed.push(placeOf(entry));
    else if (why === "robots") state.blocked.push({ ...placeOf(entry), name: entry.kind === "board" ? boardOf(state, entry.id).name : "" });
    else state.failed.push({ ...placeOf(entry), why });
  };

  for (;;) {
    const batch = take(state, perCall, order);
    if (!batch.length) break;
    state.flying = batch;
    // After a round without an answer the front page goes along: if it comes, the forum is fine and the page is broken.
    const probe = rounds > 0 && batch.length < MAX_PAGES_PER_CALL && !batch.some(({ url }) => url === state.base) ? [state.base] : [];
    const startedAt = io.now();
    const down = [];
    let trouble = null;
    let landed = 0;
    try {
      for await (const { head, bytes } of readFrames(await io.pages({ urls: [...batch.map(({ url }) => url), ...probe], engine: state.engine }))) {
        const entry = state.flying.find(({ url }) => url === head.asked);
        if (!entry) {
          if (head.asked === state.base && !head.error) landed += 1;
          continue;
        }
        if (FORUM_TROUBLE.has(head.error)) {
          const waitMs = (Number(head.wait) || 0) * 1000;
          if (head.error !== "later" || !trouble) trouble = { code: head.error, waitMs: Math.max(waitMs, trouble?.waitMs ?? 0) };
          if (head.error === "down") down.push(entry);
          else again(entry);
          continue;
        }
        landed += 1;
        if (head.error) {
          giveUp(entry, head.error);
          continue;
        }
        const { page, isClosed } = readFrame(state, readers, entry, head, bytes);
        if (page) yield page;
        if (isClosed) giveUp(entry, "closed");
        else if (entry.kind === "topic") topicOf(state, entry.id).got += 1;
        land(entry);
        state.done += 1;
      }
    } catch (error) {
      if (!isRefusal(error)) throw error;
      trouble = readRefusal(error);
    }
    // One page that always breaks mustn't stop the rest, and a forum that is down mustn't cost any page.
    for (const entry of down) {
      if (landed) entry.tries = (entry.tries ?? 0) + 1;
      if (entry.tries >= MAX_TRIES) giveUp(entry, "down");
      else again(entry);
    }
    // Asked for, but the answer broke off before it came.
    const lost = [...state.flying];
    lost.forEach(again);
    if (lost.length && !trouble) trouble = { code: "down", waitMs: 0 };
    if (landed) {
      rounds = 0;
      state.workMs += io.now() - startedAt;
    }
    onProgress(crawlProgress(state));
    // "later" alone: the Worker ran out of time for this call, not the old forum.
    if (trouble && (trouble.code !== "later" || !landed || trouble.waitMs)) await rest(trouble, landed);
    else if (state.gapMs > CALL_MS) await io.sleep(state.gapMs);
  }
  state.isOver = true;
  onProgress(crawlProgress(state));

  async function rest({ code, waitMs }, landed) {
    const isHopeless = rounds >= MAX_ROUNDS || waitMs > LONGEST_BREAK_MS || (code === "guard" && !landed);
    if (isHopeless) throw new CrawlStopped(code, waitMs);
    const ms = Math.max(waitMs, Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** rounds));
    rounds += 1;
    onProgress({ ...crawlProgress(state), waiting: code, waitMs: ms });
    await io.sleep(ms);
  }
}

/** The Worker's no, or the network's. Anything else is a mistake of ours and must be seen. */
const isRefusal = (error) => error?.status !== undefined || (error?.name === "TypeError" && /fetch|network|load failed|stream/i.test(error.message));

/** Reads one page that came and lists the ways on: { page, isClosed } */
function readFrame(state, readers, entry, head, bytes) {
  if (/^image\//.test(head.type)) {
    state.failed.push({ ...placeOf(entry), why: "type" });
    return { page: null, isClosed: false };
  }
  const html = decodePage(bytes, head.type);
  const page = { url: head.url, html, at: head.at, from: "crawl", status: head.status, tree: parseHtml(html) };
  let facts = null;
  try {
    facts = readPage(state, readers, page);
  } catch {
    // The page is kept, and its links still lead on.
    state.failed.push({ ...placeOf(entry), why: "unreadable" });
  }
  const isClosed = facts?.kind === "closed" || head.status === 401 || head.status === 403;
  if (!isClosed) {
    const here = readAddress(head.url, state.engine, state.base);
    if (here) state.seen[here.key] = true;
    noteFacts(state, facts);
    follow(state, entry, page);
  }
  return { page, isClosed };
}
