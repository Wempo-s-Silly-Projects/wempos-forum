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

// Saved pages of a dead forum -> the same batches as mybb.js and phpbb.js.
//
// Two rounds over the files. The first keeps facts only: who, when, where,
// which save of a post is the one to use, and what a visitor could read. The
// second reads the texts of the posts that may come, and nothing else. Emails
// are thrown out here, before anything is handed on.
import { attachmentParts, Batcher, DEFAULT_BATCH_SIZE, guestId, markupMissing, MemberBook, TopicOrderer } from "../common.js";
import { BACKUP_FILE_PREFIX } from "../discourse.js";
import { closedBoardItem, closedPostItem } from "../privacy.js";
import { bodyToMarkup } from "./body.js";
import { DateBook, isSameZone, readZone, zoneFromClock } from "./dates.js";
import { GenericReader } from "./engines/generic.js";
import { ENGINES } from "./engines/index.js";
import { parseHtml } from "./html-tree.js";
import { CLOSED_DETAIL, nameKey, NOT_SHOWN_DETAIL, scrubEmails, scrubPost, VisitorView } from "./private.js";

export const NEVER_SAVED_DETAIL = "topic was never saved";
export const PAGES_NEVER_SAVED_DETAIL = "pages of this topic were never saved";
export const TAKEN_DOWN_DETAIL = "taken down on the old forum before the last save";
export const ASKED_DETAIL = "left out because the person asked";
export const NO_DATE_DETAIL = "the page doesn't say when";
const NO_BODY_DETAIL = "the post's text couldn't be found on the page";
const HIDDEN_PART_DETAIL = "parts only some members could read";
const UNSORTED = "unsorted";
const SURE = 0.5;
/** The first pages all say which software this is, then every tenth. */
const VOTERS = 200;
const NEWS_NAME = /announce|news|updates/i;

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const clean = (text) => scrubEmails(text ?? "").text.replace(/\s+/g, " ").trim();
const byNumber = (a, b) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? Number(a) - Number(b) : 0);

/** Picks the reader for every page of the set: the one that is surest most often. */
class Readers {
  #votes = new Map();
  #generic = new GenericReader();
  #engine = null;
  #pages = 0;

  vote(page) {
    this.#pages += 1;
    for (const engine of ENGINES) {
      const sure = engine.detect(page);
      if (sure >= SURE) this.#votes.set(engine, (this.#votes.get(engine) ?? 0) + sure);
    }
  }

  learn(page) { this.#generic.learn(page); }

  /** The readers to try, null being the last resort. A forum's own software
   *  shows on nearly every page; many others share an address like viewforum.php. */
  settle() {
    const [best] = [...this.#votes].sort((a, b) => b[1] - a[1]);
    if (!best) return [null];
    return best[1] >= this.#pages / 2 ? [best[0]] : [best[0], null];
  }

  use(engine) { this.#engine = engine; }

  get engine() { return this.#engine; }

  get name() { return this.#engine?.id ?? "generic"; }

  read(page) {
    try {
      return (this.#engine ?? this.#generic).read(page);
    } catch {
      return { kind: "other", broken: true }; // one odd page never stops the rest
    }
  }
}

/** Everything the first round learns. */
class Facts {
  boards = new Map(); // id -> { id, name, parentId, topicCount, postCount }
  topics = new Map(); // id -> { id, title, boardId, pages, seen, postCount, pinned, locked, poll, posts, listed }
  posts = new Map(); // id -> { id, topicId, number, author, rawAt, rawEdited, pageAt, zone, save, member, size, ... }
  names = new Map(); // author id -> { name, at }
  saidNames = new Map(); // author id -> every name they had, as nameKey()
  struck = new Map(); // post id -> the last save that showed it deleted or waiting
  guestSawFiles = false;
  zones = []; // what visitors' pages say; a member's page has that member's zone
  memberZones = [];
  siteNames = new Map();
  counts = { pages: 0, topicPages: 0, boardPages: 0, signedIn: 0, broken: 0, otherSite: 0, unread: 0 };

  /** The name visitors saw beats the one members did, then the newest. */
  board({ id, name, parentId, topicCount, postCount }, at, member = false) {
    if (!id) return;
    const known = this.boards.get(id) ?? { id, name: "", at: -1, isShown: false };
    const isBetterName = name && (known.isShown === member ? known.name === "" || !member : (at ?? 0) >= known.at);
    this.boards.set(id, {
      ...known, ...(isBetterName ? { name, isShown: !member, at: at ?? 0 } : {}),
      parentId: parentId ?? known.parentId, topicCount: Math.max(topicCount ?? 0, known.topicCount ?? 0), postCount: Math.max(postCount ?? 0, known.postCount ?? 0),
    });
  }

  topic(id) {
    let topic = this.topics.get(id);
    if (!topic) {
      topic = { id, title: "", titleShown: false, titleAt: -1, boardId: undefined, pages: 0, seen: new Set(), postCount: 0, at: -1, boardAt: -1, boardSure: false, claims: new Set(), posts: new Map() };
      this.topics.set(id, topic);
    }
    return topic;
  }

  /** What a page says about a topic. The newest page wins on title, board and state. */
  aboutTopic({ id, title, boardId, page, pages, postCount, pinned, locked, poll, movedTo }, at, { isOwnPage = false, member = false } = {}) {
    if (!id || movedTo !== undefined) return null; // the row left behind in the old board
    const topic = this.topic(id);
    const when = at ?? 0;
    if (when >= topic.at) {
      if (pinned !== undefined) topic.pinned = pinned;
      if (locked !== undefined) topic.locked = locked;
      topic.at = when;
    }
    if (boardId) topic.claims.add(boardId);
    // The title visitors saw beats the one members did, then the newest.
    if (title && (topic.titleShown === member ? topic.title === "" || !member : when >= topic.titleAt)) Object.assign(topic, { title, titleShown: !member, titleAt: when });
    // The topic's own page beats a list: announcements are listed in every board.
    const isNewer = (isOwnPage || !topic.boardSure) && (when >= topic.boardAt || (isOwnPage && !topic.boardSure));
    // A print page has only the board's name: the same board as the number another page gave.
    const isSame = (named, id) => Boolean(id) && named === nameId(this.boards.get(id)?.name);
    if (boardId && !isSame(boardId, topic.boardId) && (isNewer || isSame(topic.boardId, boardId))) Object.assign(topic, { boardId, boardAt: when, boardSure: isOwnPage });
    topic.poll ??= poll;
    topic.pages = Math.max(topic.pages, pages ?? 0);
    topic.postCount = Math.max(topic.postCount, postCount ?? 0);
    if (page) topic.seen.add(page);
    return topic;
  }
}

/** Is save `a` the better one of a post? A visitor's always beats a member's:
 *  it shows only what visitors saw. Then the newest, the author's last word. */
function isBetter(a, b) {
  if (a.member !== b.member) return !a.member;
  return (a.pageAt ?? 0) > (b.pageAt ?? 0);
}

function noteZone(facts, page) {
  const zone = facts.zone ? readZone(facts.zone) : null;
  return zone ?? (facts.clock ? zoneFromClock(facts.clock, page.at) : null);
}

/** A bare "UTC+1" is the offset on the day of the save, so dates half a year
 *  off from it can be an hour out (summer time). */
function isSureZone(zone, at, pageAt) {
  return zone?.name !== undefined || Math.abs((pageAt ?? 0) - at) < 28 * 86_400;
}

/** Archive and print pages number their posts but give no ids. */
const withId = (post, topicId) => (post.id || post.number === undefined ? post : { ...post, id: `${topicId}n${post.number}`, isNumberOnly: true });

/** Seen by staff or members only: it waits for approval, or its whole text is a members' part. */
const isHidden = ({ hidden, memberOnly, body }) => hidden === true || memberOnly === true || (Array.isArray(memberOnly) && memberOnly.includes(body));

/** Boards without a number (renamed addresses, vBulletin 5) go by their name. */
const nameId = (name) => `n:${clean(name).toLowerCase()}`;
const boardWithId = (board) => (!board || board.id || !board.name ? board : { ...board, id: nameId(board.name) });

/** One topic page of the first round. */
function takeTopicPage(all, facts, page, save, member) {
  const topic = all.aboutTopic({ ...facts.topic, boardId: facts.board?.id }, page.at, { isOwnPage: true, member });
  if (!topic) return;
  const ids = [];
  const zone = noteZone(facts, page);
  if (zone) (member ? all.memberZones : all.zones).push(zone);
  for (const [index, one] of (facts.posts ?? []).entries()) {
    const post = withId(one, topic.id);
    if (!post.id || post.ignored) continue;
    ids.push(post.id);
    const found = {
      id: post.id, topicId: topic.id, number: post.number, index, page: facts.topic.page ?? 1, author: post.author, rawAt: post.at, rawEdited: post.edited,
      pageAt: page.at, ownZone: zone, save, member, gone: post.deleted === true, hidden: isHidden(post), isNumberOnly: post.isNumberOnly === true,
    };
    if (found.gone || found.hidden) all.struck.set(post.id, Math.max(all.struck.get(post.id) ?? 0, page.at ?? 0));
    if (!member && post.attachments?.length > 0) all.guestSawFiles = true;
    const known = all.posts.get(post.id);
    if (!known || isBetter(found, known)) all.posts.set(post.id, found);
    all.dates.note(post.at, page.at, topic.id, post.number ?? (facts.topic.page ?? 1) * 10_000 + index);
    const { id, name } = post.author ?? {};
    if (id && name) all.saidNames.set(id, (all.saidNames.get(id) ?? new Set()).add(nameKey(name)));
    if (id && name && (all.names.get(id)?.at ?? -1) <= (page.at ?? 0)) all.names.set(id, { name, at: page.at ?? 0, joined: post.author.joined, ownZone: zone, member, pageAt: page.at });
  }
  topic.views ??= [];
  // Answers sorted under each other, or by votes: a page is no stretch of ids then.
  if (!facts.topic.unordered) topic.views.push({ at: page.at ?? 0, page: facts.topic.page ?? 1, ids });
}

/** Posts an earlier save had and a later one of the same stretch doesn't: taken down. */
export function takenDown(topic, posts) {
  const gone = new Set();
  const views = (topic.views ?? []).filter(({ at, ids }) => at > 0 && ids.length > 1);
  for (const late of views) {
    // A topic's opening post can have an id of its own kind ("d-12"), and then the page starts at the start.
    const isStart = late.page === 1 && late.ids.some((id) => id.startsWith("d-"));
    const numbers = late.ids.map(Number).filter(Number.isFinite);
    const [low, high] = [isStart ? 0 : Math.min(...numbers), Math.max(...numbers)];
    const there = new Set(late.ids);
    for (const early of views) {
      if (early.at >= late.at) continue;
      for (const id of early.ids) if (Number(id) > low && Number(id) < high && !there.has(id) && (posts.get(id)?.pageAt ?? 0) < late.at) gone.add(id);
    }
  }
  return gone;
}

/** The posts of a topic in the forum's own order. */
function inOrder(posts) {
  const numbers = new Set(posts.map(({ number }) => number));
  if (!numbers.has(undefined) && numbers.size === posts.length) return posts.toSorted((a, b) => a.number - b.number);
  const dated = posts.every(({ at }) => at !== null);
  return posts.toSorted((a, b) => (dated ? a.at - b.at : 0) || byNumber(a.id, b.id) || a.page - b.page || a.index - b.index);
}

/** Posts that share a minute get a second each, so their order stays. */
function spread(posts) {
  let last = null;
  for (const post of posts) {
    if (post.at !== null && last !== null && post.at <= last.at && post.at >= last.at - (last.at % 60) && post.unit !== "second") {
      post.at = Math.min(last.at + 1, post.at - (post.at % 60) + 59);
    }
    if (post.at !== null) last = post;
  }
}

/** Reads a set of saved pages. `open()` starts over from the first file each time. */
export async function surveyPages(open, options = {}) {
  const readers = new Readers();
  const hosts = new Map();
  let pages = 0;
  for await (const page of open()) {
    if (pages < VOTERS || pages % 10 === 0) {
      page.tree = parseHtml(page.html);
      readers.vote(page);
    }
    const host = hostOf(page.url);
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
    pages += 1;
    options.onProgress?.({ step: "look", pages });
  }
  const host = [...hosts].filter(([name]) => name !== "").sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  const engines = readers.settle();
  let best = null;
  for (const engine of engines) {
    readers.use(engine);
    if (engine === null) await learnAll(open, readers, host);
    const all = await readAll(open, { readers, host, pages }, options);
    if (!best || all.posts.size > best.posts.size) best = all;
    if (best.posts.size === 0 && engine !== null && !engines.includes(null)) engines.push(null);
  }
  readers.use(best.reader);
  settle(best, options);
  return best;
}

/** The reader of last resort works out a forum's shape from all its pages first. */
async function learnAll(open, readers, own) {
  for await (const page of open()) {
    if (![own, ""].includes(hostOf(page.url))) continue;
    page.tree = parseHtml(page.html);
    readers.learn(page);
  }
}

/** The whole set with one reader. */
async function readAll(open, { readers, host: own, pages }, options) {
  const all = new Facts();
  all.dates = new DateBook();
  all.view = new VisitorView(options);
  all.readers = readers;
  all.reader = readers.engine;
  all.engine = readers.name;
  all.host = own;
  let save = -1;
  for await (const page of open()) {
    save += 1;
    const host = hostOf(page.url);
    if (host !== "" && host !== own) { all.counts.otherSite += 1; continue; }
    page.tree = parseHtml(page.html);
    const facts = readers.read(page) ?? { kind: "other" };
    takePage(all, facts, page, save);
    options.onProgress?.({ step: "read", pages: save + 1, total: pages, posts: all.posts.size });
  }
  return all;
}

/** The owner's answers after a first look: which boards visitors could read,
 *  who asked to be left out, the time zone. Nothing is read again. */
export function decide(all, answers) {
  all.view.decide(answers);
  settle(all, answers);
  return coverage(all);
}

/** Words a theme puts where the forum's name goes. */
const NO_NAME = /^(?:home|index|index page|board index|forums?|forum index|main page|portal|community)\b[\s\p{P}\p{S}]*$|^powered by /iu;

/** The name most pages give. A single page may have a theme's word there. */
export function siteNameOf(names) {
  const said = [...names].filter(([name]) => !NO_NAME.test(name));
  return said.length === 0 ? "" : said.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

function takePage(all, read, page, save) {
  const facts = { ...read, board: boardWithId(read.board), parents: read.parents?.map(boardWithId), boards: read.boards?.map(boardWithId) };
  const { counts } = all;
  if (facts.clock) all.dates.noteClock(facts.clock, page.at);
  const member = facts.signedIn !== false || facts.signedInUnsure === true; // no sign either way counts as signed in
  counts.pages += 1;
  if (facts.broken) counts.broken += 1;
  if (member) counts.signedIn += 1;
  const site = clean(facts.siteName);
  if (site !== "") all.siteNames.set(site, (all.siteNames.get(site) ?? 0) + 1);
  // What a member may not read, no visitor may either.
  if (facts.closed) all.view.refused(facts.closed.what, facts.closed.id, page.at);
  if (facts.board) {
    const above = facts.parents?.at(-1);
    all.board({ ...facts.board, ...(above ? { parentId: above.id } : {}) }, page.at, member);
  }
  (facts.parents ?? []).forEach((parent, i, row) => all.board({ ...parent, ...(i > 0 ? { parentId: row[i - 1].id } : {}) }, page.at, member));
  for (const board of facts.boards ?? []) if (!board.link) all.board(board, page.at, member);
  // A moderator's page shows deleted topics and ones that wait for approval.
  for (const one of [facts.topic, ...(facts.topics ?? [])]) if (one?.deleted || one?.memberOnly || one?.hidden) all.view.refused("topic", one.id, page.at);
  for (const listed of facts.topics ?? []) all.aboutTopic({ ...listed, boardId: listed.boardId ?? facts.board?.id }, page.at, { member });
  if (facts.kind === "board") counts.boardPages += 1;
  if (facts.kind === "topic" && facts.topic?.id) {
    counts.topicPages += 1;
    if (!member && (facts.posts?.length ?? 0) > 0) all.view.read(facts.board?.id, facts.topic.id, page.at);
    takeTopicPage(all, facts, page, save, member);
  } else if (facts.kind === "other") counts.unread += 1;
}

/** A post known by its number alone goes when the topic's own page has it too.
 *  Numbers can shift (posts waiting for approval), so who and when count as well. */
export function dropDoubles(topic) {
  const whoWhen = ({ author, at }) => `${Math.floor(at / 60)} ${clean(author?.name ?? "").trim().toLowerCase()}`;
  const real = [...topic.posts.values()].filter(({ isNumberOnly }) => !isNumberOnly);
  if (real.length === 0) return;
  const numbers = new Set(real.map(({ number }) => number));
  const moments = new Set(real.filter(({ at }) => at !== null).map(whoWhen));
  for (const [id, post] of topic.posts) {
    if (post.isNumberOnly && (numbers.has(undefined) || numbers.has(post.number) || moments.has(whoWhen(post)))) topic.posts.delete(id);
  }
}

function mostCommon(zones) {
  const votes = new Map();
  for (const zone of zones) votes.set(JSON.stringify(zone), [(votes.get(JSON.stringify(zone))?.[0] ?? 0) + 1, zone]);
  return [...votes.values()].sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
}

/** After the first round: dates, order, and what may come. */
function settle(all, { leaveOut = {}, keepTakenDown = false, zone = null }) {
  const people = new Set((leaveOut.members ?? []).map(String));
  const askedFor = new Set((leaveOut.names ?? []).map(nameKey));
  const asked = new Set((leaveOut.posts ?? []).map(String));
  const idOf = new Map(); // a name that only one member id ever had
  for (const [id, names] of all.saidNames) {
    for (const name of names) idOf.set(name, idOf.has(name) ? null : id);
    if ([...names].some((name) => askedFor.has(name))) people.add(id);
  }
  // Whoever asked goes under every name they ever had.
  const names = new Set([...askedFor, ...[...people].flatMap((id) => [...all.saidNames.get(id) ?? []])]);
  all.askedNames = names;
  // A page that names no zone gets the one the others have, or the owner's word.
  const usual = { true: zone ?? mostCommon(all.memberZones), false: zone ?? mostCommon(all.zones) };
  for (const one of [...all.posts.values(), ...all.names.values()]) one.zone = !one.ownZone || isSameZone(zone, one.ownZone, one.pageAt) ? usual[one.member === true] : one.ownZone;
  for (const post of all.posts.values()) {
    const read = all.dates.read(post.rawAt, post.pageAt, post.zone);
    Object.assign(post, { at: read?.at ?? null, unit: read?.unit, zoneSure: read?.exact === true && (post.rawAt.unix !== undefined || isSureZone(post.zone, read.at, post.pageAt)), dateUnsure: read?.unsure === true, noZone: read?.exact === false });
    all.topics.get(post.topicId)?.posts.set(post.id, post);
    const { id, name = "", guest } = post.author ?? {};
    post.authorId = id || (!guest && idOf.get(nameKey(name))) || guestId(clean(name));
  }
  for (const topic of all.topics.values()) {
    dropDoubles(topic);
    const gone = keepTakenDown ? new Set() : takenDown(topic, all.posts);
    const boardId = topic.boardId ?? UNSORTED;
    const { open, askFor } = mayRead(all, topic);
    // The reader of last resort doesn't know the boxes only members see, so a
    // member's copy of a post needs the owner's word even on an open board.
    const isBlind = all.engine === "generic" && !all.view.isTicked(boardId);
    topic.order = inOrder([...topic.posts.values()]);
    spread(topic.order);
    for (const post of topic.order) {
      const name = nameKey(post.author?.name);
      if (asked.has(post.id) || people.has(post.authorId) || askedFor.has(name) || (!post.author?.id && names.has(name))) post.why = "asked";
      else if (post.gone || gone.has(post.id) || all.struck.get(post.id) >= (post.pageAt ?? 0)) post.why = post.hidden ? "closed" : "taken-down";
      else if (open === false || post.hidden) post.why = "closed";
      else if (open === null || (isBlind && post.member === true)) post.why = "not-shown";
      else post.why = null;
    }
    topic.placeId = boardId;
    topic.askFor = askFor ?? boardId;
    // The first post that may come starts the topic.
    topic.start = topic.order.find(({ why }) => why === null)?.id ?? null;
    if (!topic.boardId && topic.order.length > 0) all.board({ id: UNSORTED, name: "unsorted" }, 0);
  }
}

/** Could a visitor read this topic? { open, askFor }. A topic only members'
 *  pages show has to be open in every board those pages put it in: a page in an
 *  odd theme can name the wrong one. askFor: the board in doubt. */
function mayRead(all, topic) {
  const open = all.view.topic(topic.id, topic.boardId);
  if (open !== true || all.view.wasRead(topic.id)) return { open };
  const others = [...topic.claims].filter((id) => id !== topic.boardId && id !== nameId(all.boards.get(topic.boardId)?.name));
  const doubt = others.find((id) => all.view.board(id) === false) ?? others.find((id) => all.view.board(id) === null);
  return doubt === undefined ? { open } : { open: all.view.board(doubt), askFor: doubt };
}

/** Boards whose posts wait for the owner's word: nothing shows a visitor could read them. */
export function boardsToAsk(all) {
  const ask = new Map();
  for (const topic of all.topics.values()) {
    const waiting = topic.order.filter(({ why }) => why === "not-shown").length;
    if (waiting === 0) continue;
    const id = topic.askFor;
    const known = ask.get(id) ?? { id, name: clean(all.boards.get(id)?.name) || `Forum ${id}`, topics: 0, posts: 0 };
    ask.set(id, { ...known, topics: known.topics + 1, posts: known.posts + waiting });
  }
  return [...ask.values()];
}

const OLD_PATHS = {
  phpbb: [(t) => `/viewtopic.php?t=${t}`, (p) => `/viewtopic.php?p=${p}`],
  mybb: [(t) => `/showthread.php?tid=${t}`, (p) => `/showthread.php?pid=${p}`],
  vbulletin: [(t) => `/showthread.php?t=${t}`, (p) => `/showthread.php?p=${p}`],
  smf: [(t) => `/index.php?topic=${t}.0`, (p) => `/index.php?msg=${p}`],
  invision: [(t) => `/index.php?showtopic=${t}`, (p) => `/index.php?act=findpost&pid=${p}`],
  xenforo: [(t) => `/threads/${t}/`, (p) => `/posts/${p}/`],
  vanilla: [(t) => `/discussion/${t}`, (p) => (p.startsWith("d-") ? "" : `/discussion/comment/${p}`)], // the opening post's address is the topic's
};
const oldPath = (engine, kind, id) => {
  const make = OLD_PATHS[engine]?.[kind];
  const path = make?.(id);
  return path ? { oldPaths: [path] } : {};
};

const WHY = {
  "taken-down": { reason: "taken_down", detail: TAKEN_DOWN_DETAIL },
  asked: { reason: "opted_out", detail: ASKED_DETAIL },
};

class Second {
  constructor(all, options) {
    this.all = all;
    this.takeFile = options.takeFile ?? (() => false);
    this.out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
    this.members = new MemberBook();
    this.orderer = new TopicOrderer();
    this.places = new Set();
    this.emails = 0;
    for (const [id, known] of all.names) {
      const name = clean(known.name) || `member ${id}`;
      const joined = known.joined ? all.dates.read(known.joined, known.pageAt, known.zone)?.at : undefined;
      this.members.add({ sourceId: id, displayName: name, sourceUsername: name, ...(joined ? { joinedAt: joined } : {}) });
    }
  }

  placeName(id) { return clean(this.all.boards.get(id)?.name) || `Forum ${id}`; }

  place(id) {
    if (this.places.has(id)) return;
    this.places.add(id);
    const name = this.placeName(id);
    const parentId = this.all.boards.get(id)?.parentId;
    const parent = this.all.boards.get(parentId);
    const isKnown = parent?.isShown || this.all.view.board(parentId) === true || this.all.counts.signedIn === this.all.counts.pages;
    const isShown = parent?.name && isKnown && this.all.view.board(parentId) !== false;
    this.out.place({ sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum", ...(isShown ? { category: this.placeName(parentId) } : {}) });
  }

  /** The report's part that needs no texts. A closed board's topic titles stay out of it. */
  listMissing() {
    const { all, out } = this;
    for (const [id, board] of all.boards) if (all.view.board(id) === false) out.missing(closedBoardItem(id, clean(board.name), CLOSED_DETAIL));
    for (const topic of all.topics.values()) {
      const place = this.placeName(topic.placeId);
      for (const post of topic.order) {
        if (post.why === "closed") out.missing(closedPostItem(post.id, place, CLOSED_DETAIL));
        else if (post.why === "not-shown") out.missing(closedPostItem(post.id, place, NOT_SHOWN_DETAIL));
        else if (post.why) out.missing({ kind: "post", ...WHY[post.why], sourceId: post.id, place });
      }
      const saved = topic.order.length;
      const lost = Math.max(0, topic.postCount - saved);
      if (saved === 0) out.missing({ kind: "topic", reason: "never_saved", sourceId: topic.id, place, detail: `${NEVER_SAVED_DETAIL}${lost ? ` (${lost} posts)` : ""}` });
      else if (topic.pages > topic.seen.size) out.missing({ kind: "topic", reason: "never_saved", sourceId: topic.id, place, detail: `${PAGES_NEVER_SAVED_DETAIL}: ${topic.pages - topic.seen.size}${lost ? ` (${lost} posts)` : ""}` });
      if (topic.poll && topic.start) out.missing({ kind: "other", reason: "poll", sourceId: topic.start, place, detail: clean(topic.poll).slice(0, 200) });
    }
  }

  extras(topic) {
    return { ...(topic.pinned ? { pinned: true } : {}), ...(topic.locked ? { locked: true } : {}), ...oldPath(this.all.engine, 0, topic.id) };
  }

  scrub(text) {
    const { text: left, count } = scrubPost(text);
    this.emails += count;
    return left;
  }

  /** Is this a quote of somebody who asked to be left out? */
  isAsked({ author, postId }) {
    const { posts, askedNames } = this.all;
    return askedNames.has(nameKey(author)) || posts.get(String(postId))?.why === "asked";
  }

  /** A post's text, from the page picked in the first round. */
  post(known, post, topic, page) {
    const { all, out } = this;
    const id = known.id;
    const place = this.placeName(topic.placeId);
    this.place(topic.placeId);
    if (!post.body) {
      out.missing({ kind: "post", reason: "unsupported", sourceId: id, place, detail: NO_BODY_DETAIL });
      return;
    }
    const made = bodyToMarkup(post.body, { drop: post.drop, memberOnly: post.memberOnly, engine: all.engine, pageUrl: page.url, isLeftOut: (quote) => this.isAsked(quote) });
    const files = (post.attachments ?? []).map((file) => ({
      id: String(file.id ?? file.url), filename: clean(file.name) || "file", size: 0, mime: file.image ? "image/jpeg" : "", url: file.url,
    }));
    // A picture saved with a member's page: only where visitors were shown such files too.
    const takeFile = (url) => (!known.member || all.guestSawFiles) && this.takeFile(url);
    const { images: attached, missing } = attachmentParts(files, id, place);
    // A picture in the text was often on another site. It comes when its file was saved along with the page.
    const inText = [...new Set(made.remoteImages)].filter((url) => takeFile(url) && !attached.some((image) => image.url === url));
    const found = [...attached.map((image) => (takeFile(image.url) ? { ...image, url: BACKUP_FILE_PREFIX + image.url } : image)), ...inText.map(savedPicture)];
    // An address of a picture can hold an email address, and it is kept with the post.
    const images = found.filter(({ url }) => scrubEmails(url).count === 0);
    for (const { url } of found) if (scrubEmails(url).count > 0) out.missing({ kind: "image", reason: "unsupported", sourceId: id, place, detail: clean(url.replace(BACKUP_FILE_PREFIX, "")).slice(0, 300) });
    const shown = { ...made, remoteImages: made.remoteImages.filter((url) => !inText.includes(url)).map((url) => clean(url)), embeds: made.embeds.map((url) => clean(url)) };
    [...missing, ...markupMissing(shown, id, place)].forEach((item) => out.missing(item));
    if (made.hiddenParts > 0) out.missing({ kind: "other", reason: "private_place", sourceId: id, place, detail: `${HIDDEN_PART_DETAIL}: ${made.hiddenParts}` });
    const isFirst = topic.start === id;
    const body = this.scrub(made.text);
    if (body === "" && images.length === 0 && !isFirst) {
      out.missing({ kind: "post", reason: "empty_message", sourceId: id, place });
      return;
    }
    if (known.at === null) out.missing({ kind: "other", reason: "unsupported", sourceId: id, place, detail: NO_DATE_DETAIL });
    const edited = known.rawEdited ? all.dates.read(known.rawEdited, known.pageAt, known.zone)?.at : undefined;
    const target = isFirst ? undefined : [...(post.quotes ?? []), ...(made.quotes ?? []).map(({ postId }) => postId)].find((to) => to && to !== id && to !== topic.start && topic.posts.get(to)?.why === null);
    const authorId = this.members.use(known.authorId, clean(known.author?.name) || "Guest", out);
    const createdAt = known.at ?? this.nearDate(topic, id);
    const ready = {
      sourceId: id, placeId: topic.placeId, authorId, createdAt, body, topicId: null, images, ...oldPath(all.engine, 1, id),
      ...(edited && edited > createdAt ? { editedAt: edited } : {}), ...(target ? { replyToId: target } : {}),
    };
    this.orderer.add(topic.id, topic.start, ready, this.scrub(topic.title), this.extras(topic)).forEach((one) => out.post(one));
  }

  /** No date on the page: the post before it, else the one after, else the day of the save. */
  nearDate(topic, id) {
    const at = topic.order.findIndex((post) => post.id === id);
    const before = topic.order.slice(0, at).findLast((post) => post.at !== null);
    return before?.at ?? topic.order.slice(at).find((post) => post.at !== null)?.at ?? topic.order[at]?.pageAt ?? 0;
  }
}

/** A picture from the text whose file was saved with the page. Its bytes say what it is, later. */
const savedPicture = (url) => ({
  sourceId: url, url: BACKUP_FILE_PREFIX + url, filename: clean(url.split(/[?#]/)[0].split("/").at(-1)) || "picture", size: 0, contentType: "image/jpeg",
});

/** The second round: batches for readForum(). `options.takeFile(url)` says
 *  whether that picture's file is there, and that it's wanted then. */
export async function* rescuedBatches(open, all, options = {}) {
  const second = new Second(all, options);
  second.listMissing();
  let save = -1;
  const done = new Set();
  const wanted = new Set([...all.posts.values()].filter(({ why }) => why === null).map((post) => post.save));
  for await (const page of open()) {
    save += 1;
    if (!wanted.has(save)) continue;
    page.tree = parseHtml(page.html);
    const facts = all.readers.read(page);
    for (const one of facts?.posts ?? []) {
      const post = withId(one, facts.topic?.id);
      const known = all.posts.get(post.id);
      if (known?.save !== save || known.why !== null || done.has(post.id)) continue;
      done.add(post.id);
      second.post(known, post, all.topics.get(known.topicId), page);
    }
    options.onProgress?.({ step: "write", pages: save + 1, total: all.counts.pages, posts: done.size });
    const full = second.out.take();
    if (full) yield full;
  }
  all.emailsRemoved = second.emails;
  const last = second.out.take(true);
  if (last) yield last;
}

/** Counts for the owner's page. */
export function coverage(all) {
  const sum = { topics: 0, topicsListed: all.topics.size, posts: 0, promised: 0, closed: 0, waiting: 0, takenDown: 0, asked: 0, fromMemberPages: 0, topicsNeverSaved: 0, datesUnsure: 0, datesNoZone: 0, datesHourOff: 0 };
  for (const topic of all.topics.values()) {
    const coming = topic.order.filter(({ why }) => why === null);
    sum.posts += coming.length;
    if (coming.length > 0) sum.topics += 1;
    if (topic.order.length === 0) sum.topicsNeverSaved += 1;
    sum.promised += Math.max(topic.postCount, topic.order.length);
    for (const { why, dateUnsure, noZone, zoneSure, at, member } of topic.order) {
      if (why === null && member) sum.fromMemberPages += 1;
      if (why === "closed") sum.closed += 1;
      if (why === "not-shown") sum.waiting += 1;
      if (why === "taken-down") sum.takenDown += 1;
      if (why === "asked") sum.asked += 1;
      if (why === null && dateUnsure) sum.datesUnsure += 1;
      const mayCome = why === null || why === "not-shown"; // the zone and the boards are asked about at the same time
      if (mayCome && noZone) sum.datesNoZone += 1;
      else if (mayCome && at !== null && !zoneSure) sum.datesHourOff += 1; // in the other half of the year
    }
  }
  return { ...sum, engine: all.engine, siteName: siteNameOf(all.siteNames), ask: boardsToAsk(all), ...all.counts };
}
