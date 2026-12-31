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

// The dry run of a NodeBB forum: which boards a visitor can read, which topics
// they hold, how many posts. Nothing is written. Each topic says how many posts
// it has, so posts aren't opened yet; pictures are only known once they are.
//
// A board that is listed but won't open for a visitor is listed as private. One
// that visitors can't even see never turns up here at all.
import { TOPIC_HIDDEN_DETAIL } from "../../../public/js/import-readers/common.js";
import { NOTHING_YET, SourceError, listMissing, listOf, readPages, summarise } from "../source.js";

// Newest first by when it was made, so a reply made meanwhile can't push a
// topic past a page we already read. (Versions before 4 keep their own order.)
const ORDER = "recently_created";
const SEEN = 200; // topics remembered between ticks, so none is taken twice
// The cursor has to fit in one database value.
const MAX_AUTHORS = 20_000;
const MAX_BOARDS = 2000;
const MAX_NAME = 200;
const MAX_DEPTH = 20;
const NEWS = /announce|news|updates/i;

/** NodeBB says yes as true or as 1. */
export const isOn = (flag) => flag === true || (typeof flag === "number" && flag !== 0);
/** "12/my-topic", or "" to ask by number. */
const slugOf = (slug) => (typeof slug === "string" && slug.length <= MAX_NAME * 2 ? slug : "");
/** The address of a board or a topic. */
export const apiPath = (kind, id, slug) => `/api/${kind}/${slug.startsWith(`${id}/`) ? slug : id}`;

export const newScanCursor = (baseUrl) => ({
  phase: "config", plan: { baseUrl, communityName: "", places: [], units: [], placeMissing: [] },
  queue: [], catIndex: 0, catPage: 1, stats: {}, authors: [], seen: [], missing: {},
});

/** Boards inside boards, as one list. Boards that only link elsewhere hold nothing. */
function boardsIn(list, parent, depth = 0) {
  return listOf(list).filter((board) => typeof board?.cid === "number").flatMap((board) => {
    const name = String(board.name ?? board.cid).slice(0, MAX_NAME);
    const isLink = typeof board.link === "string" && board.link.trim() !== "";
    const own = isLink || isOn(board.disabled) ? [] : [{ cid: board.cid, slug: slugOf(board.slug), name, ...(parent === undefined ? {} : { parent }) }];
    return [...own, ...(depth < MAX_DEPTH ? boardsIn(board.children, name, depth + 1) : [])];
  });
}

const visitorsMayRead = ({ privileges }) => privileges?.["topics:read"] !== false && privileges?.read !== false;

const lostBoard = (board, reason, detail) => ({
  kind: "place", reason, sourceId: String(board.cid), place: board.name, ...(detail ? { detail } : {}),
});

function addTopics(scan, authors, board, topics) {
  const placeId = String(board.cid);
  const known = new Set([...scan.seen, ...scan.plan.units.map(({ tid }) => tid)]);
  for (const topic of topics) {
    if (typeof topic?.tid !== "number" || known.has(topic.tid) || isOn(topic.scheduled)) continue;
    if (typeof topic.cid === "number" && topic.cid !== board.cid) continue; // shown here, but lives elsewhere
    known.add(topic.tid);
    if (isOn(topic.deleted)) {
      listMissing(scan, { kind: "post", reason: "unsupported", sourceId: `topic:${topic.tid}`, place: board.name, detail: TOPIC_HIDDEN_DETAIL });
      continue;
    }
    const posts = Math.max(0, Number(topic.postcount) || 0);
    scan.plan.units.push({
      tid: topic.tid, slug: slugOf(topic.slug), placeId, title: String(topic.title ?? "").slice(0, MAX_NAME * 2), pinned: isOn(topic.pinned), locked: isOn(topic.locked), posts,
    });
    scan.stats[placeId].posts += posts;
    if (typeof topic.uid === "number" && topic.uid > 0) authors.add(topic.uid);
  }
}

/** A page of a board, or the missing item that stands for it. */
async function boardPage(client, board, page) {
  const path = apiPath("category", board.cid, board.slug);
  const rest = page > 1 ? `the rest of it, from page ${page}` : undefined;
  try {
    const body = await client.get(path, { page, sort: ORDER });
    // Just a text is NodeBB's "that moved".
    if (body === null || typeof body !== "object") return { lost: lostBoard(board, "unsupported", rest ?? "category gone") };
    return page === 1 && !visitorsMayRead(body) ? { lost: lostBoard(board, "private_place") } : { body };
  } catch (error) {
    if (error.code === "not_allowed") return { lost: lostBoard(board, "private_place", rest) };
    if (error.code === "not_found" || error.code === "too_big") return { lost: lostBoard(board, "unsupported", rest ?? "category gone") };
    throw error;
  }
}

// Each step makes one request, and changes the scan only after its answer came.
const STEPS = {
  async config(client, scan) {
    const title = (await client.get("/api/config"))?.siteTitle;
    scan.plan.communityName = typeof title === "string" ? title.slice(0, MAX_NAME) : "";
    scan.phase = "categories";
  },

  async categories(client, scan) {
    const boards = boardsIn((await client.get("/api/categories"))?.categories);
    scan.queue = boards.slice(0, MAX_BOARDS);
    for (const board of boards.slice(MAX_BOARDS)) listMissing(scan, lostBoard(board, "unsupported", "too many boards"));
    scan.phase = "topics";
  },

  async topics(client, scan, authors) {
    const board = scan.queue[scan.catIndex];
    if (!board) {
      scan.phase = "done";
      return;
    }
    const page = scan.catPage;
    const { body, lost } = await boardPage(client, board, page);
    const topics = listOf(body?.topics);
    const isLast = lost || page >= (Number(body.pagination?.pageCount) || 1);
    if (lost) listMissing(scan, lost);
    if (!lost && page === 1) {
      const sourceId = String(board.cid);
      scan.plan.places.push({
        sourceId, name: board.name, kind: NEWS.test(board.name) ? "announcements" : "forum", ...(board.parent === undefined ? {} : { category: board.parent }),
      });
      scan.stats[sourceId] = { ...NOTHING_YET };
    }
    addTopics(scan, authors, board, topics);
    if (!topics.length && !isLast) listMissing(scan, lostBoard(board, "unsupported", `the rest of it, from page ${page}`));
    const goesOn = topics.length > 0 && !isLast;
    scan.catPage = goesOn ? page + 1 : 1;
    if (!goesOn) scan.catIndex += 1;
  },
};

/**
 * Goes on from `before` until done or out of requests. The topics found come
 * apart from the cursor: a big forum's list is too long for one database value.
 * Answers { cursor, found: { units, missing }, summary, error }.
 */
export async function scanNodebb(client, before) {
  const scan = structuredClone(before);
  const authors = new Set(scan.authors);
  const { error } = await readPages({ done: scan.phase === "done" }, async () => {
    await STEPS[scan.phase](client, scan, authors);
    return { done: scan.phase === "done" };
  });
  if (error && !(error instanceof SourceError)) throw error;
  scan.authors = [...authors];
  const summary = summarise("nodebb", scan);
  const { units, placeMissing: missing } = scan.plan;
  const ids = (isPinned) => units.filter(({ pinned }) => pinned === isPinned).map(({ tid }) => tid);
  const isDone = scan.phase === "done";
  const cursor = {
    ...scan, plan: { ...scan.plan, units: [], placeMissing: [] }, queue: isDone ? [] : scan.queue,
    // Pinned topics lead every first page, so they are remembered first.
    seen: isDone ? [] : [...new Set([...ids(true), ...ids(false).reverse(), ...scan.seen])].slice(0, SEEN),
    authors: isDone ? [] : scan.authors.slice(0, MAX_AUTHORS),
  };
  return { cursor, found: { units, missing }, summary, error };
}
