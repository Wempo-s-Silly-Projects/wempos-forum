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

// Reads saved Vanilla Forums pages: 2.0 to 2023, whose server draws the page,
// and the layout pages after that, whose text sits in a script as JSON.
//
// A topic's opening post is no comment: it is Discussion 12, and comments count
// from 1 as well. So it gets the id "d-12" and a comment its plain number, the
// same ids as the backup reader (import-readers/vanilla.js). A category's
// number isn't on every page but its address is, so that is a board's id here.
import { El, parseHtml } from "../html-tree.js";

export const id = "vanilla";

const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
const digits = (s) => (/^\d{1,10}$/.test(s ?? "") ? s.replace(/^0+(?=\d)/, "") : undefined);
/** Leaves out what isn't known. */
const known = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const startId = (topicId) => `d-${topicId}`;
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
/** A time with its zone is exact, whoever's page it's on. */
const moment = (iso) => {
  const at = /^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)$/.test(iso ?? "") ? Date.parse(iso) : NaN;
  if (Number.isFinite(at)) return { unix: Math.floor(at / 1000) };
  return /^\d{4}-\d\d-\d\d/.test(iso ?? "") ? { iso } : undefined;
};
const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

// ---- addresses ----

/** What an address leads to: { to, tid, pid, slug, uid, page, target }. Forums
 *  without tidy addresses put the same path in ?p=. */
export function readLink(href) {
  const url = URL.parse(href ?? "", "http://x.invalid/");
  if (!url || !/^https?:$/.test(url.protocol)) return {};
  const asked = url.searchParams.get("p");
  const path = asked?.startsWith("/") ? asked.split("?")[0] : url.pathname;
  const parts = path.split("/").filter(Boolean).map(decode);
  const pageOf = (s) => { const n = digits(/^p(\d+)$/.exec(s ?? "")?.[1]); return n === undefined ? undefined : Number(n); };
  for (const [i, part] of parts.entries()) {
    const [next, after, last] = parts.slice(i + 1);
    if (part === "discussion") {
      if (next === "comment") return digits(after) ? { to: "post", pid: digits(after) } : {};
      if (digits(next)) return known({ to: "topic", tid: digits(next), page: pageOf(last) });
    } else if (part === "categories") {
      const inHash = decode(url.hash.slice(1)).replace(/^Category_/, "");
      return next && !/^(?:all|followed)$/.test(next) ? known({ to: "board", slug: next, page: pageOf(after) }) : known({ to: "index", heading: inHash || undefined });
    } else if (part === "discussions") return known({ to: "recent", page: pageOf(next) });
    else if (part === "profile" && next) return known({ to: "user", uid: after ? digits(next) : undefined });
    else if (part === "entry" && next) return known({ to: next.toLowerCase(), target: url.searchParams.get("Target") ?? undefined });
  }
  return {};
}

// ---- the page as a whole ----

/** The JSON value that starts at `at`: up to its own closing bracket. */
function jsonAt(text, at) {
  let depth = 0;
  let inText = false;
  for (let i = at; i < text.length; i += 1) {
    const c = text[i];
    if (inText) {
      if (c === "\\") i += 1;
      else if (c === '"') inText = false;
    } else if (c === '"') inText = true;
    else if (c === "{" || c === "[") depth += 1;
    else if (c === "}" || c === "]") {
      depth -= 1;
      if (depth === 0) return parseJson(text.slice(at, i + 1));
    }
  }
  return null;
}

/** What the page's own scripts hand to the browser: gdn.meta, window['name'] = {…}. */
function readScripts(tree) {
  const said = {};
  for (const el of tree.all("script")) {
    const text = el.kids[0] ?? "";
    for (const [name, sign] of [["meta", "gdn.meta="], ["layout", "window['vanillaInitialLayout'] = "], ["actions", "window['__ACTIONS__'] = "], ["actions", 'window["__ACTIONS__"]=']]) {
      const at = said[name] ? -1 : text.indexOf(sign);
      const from = at + sign.length;
      if (at >= 0 && /[[{]/.test(text[from] ?? "")) said[name] = jsonAt(text, from);
    }
  }
  return said;
}

class Page {
  constructor({ url, tree }) {
    this.tree = tree;
    this.url = url;
    this.said = readScripts(tree);
    this.address = readLink(url);
    this.canonical = readLink(tree.first('link[rel="canonical"]')?.attr("href"));
    this.posts = findPosts(tree);
    this.links = tree.all("a").filter((a) => a.attrs.href !== undefined && !this.inPost(a)).map((el) => ({ el, ...readLink(el.attr("href")) }));
  }

  inPost(el) {
    for (let up = el; up; up = up.up) if (this.posts.has(up)) return true;
    return false;
  }

  absolute(href) { return URL.parse(href, this.url || undefined)?.href ?? href; }

  /** Signed out only when the page says so. A way out beats everything else. */
  get signedIn() {
    if (this.links.some(({ to }) => to === "signout")) return true;
    const me = Array.isArray(this.said.actions) ? this.said.actions.find((one) => /GET_ME_DONE$/.test(one?.type ?? ""))?.payload?.result?.userID : undefined;
    const says = [me, this.said.meta?.SignedIn, this.tree.first("input#SignedIn")?.attr("value")].filter((one) => one !== undefined && one !== null && one !== "");
    if (says.length > 0) return !says.every((one) => /^(?:0|false)$/.test(String(one)));
    return !this.links.some(({ to }) => to === "signin" || to === "register");
  }

  get siteName() { return clean(this.tree.first('meta[property="og:site_name"]')?.attr("content")) || clean(this.tree.first(".SiteTitle")?.text) || undefined; }

  /** The categories in the trail on top, the outermost first. */
  get crumbs() {
    const found = new Map();
    for (const { el, slug, to } of this.links) if (to === "board" && el.closest(".Breadcrumbs, .breadcrumbs, .breadcrumb") && clean(el.text)) found.set(slug, { id: slug, name: clean(el.text) });
    return [...found.values()];
  }

  /** { page, pages } from the address, the page's own name for itself and its pager. */
  numbers(isOwn) {
    const lit = this.tree.first(".Pager a.Highlight, .NumberedPager a.Highlight");
    const own = [this.canonical, this.address].find((one) => isOwn(one) && one.page);
    const page = own?.page ?? (lit && isOwn(readLink(lit.attr("href"))) ? readLink(lit.attr("href")).page : undefined) ?? 1;
    let pages = page;
    for (const link of this.links) if (link.page > pages && isOwn(link)) pages = link.page;
    return { page, pages };
  }
}

// ---- posts ----

/** The boxes of posts, outermost only. What people type can hold the same ids;
 *  lists of topics have them too, but no text. */
function findPosts(tree) {
  const posts = new Map(); // El -> { id, topicId, body }
  const ids = new Set();
  const isInside = (el) => { for (let up = el.up; up; up = up.up) if (posts.has(up)) return true; return false; };
  for (const el of tree.walk()) {
    const [, kind, number] = /^(Discussion|Comment)_(w?\d{1,10})$/.exec(el.id) ?? [];
    if (!kind || ids.has(el.id) || isInside(el)) continue;
    // Questions show their best answers once more on top, wherever they stand.
    if (el.closest('.AcceptedAnswers, .DataBox-AcceptedAnswers, .SuggestedAnswers')) continue;
    const body = el.first(".Message") ?? el.first(".userContent");
    if (!body) continue;
    ids.add(el.id);
    posts.set(el, { id: kind === "Discussion" ? startId(number) : number, topicId: kind === "Discussion" ? number : undefined, body });
  }
  return posts;
}

/** A post's elements that aren't its text. */
function* around(root, body) {
  const stack = root.elements.toReversed();
  while (stack.length > 0) {
    const el = stack.pop();
    if (el === body) continue;
    yield el;
    for (const kid of el.elements.toReversed()) stack.push(kid);
  }
}

const EDITED = /\p{L}+\.? +\d{1,2},? +\d{4},? +\d{1,2}:\d{2} ?(?:[AP]M)?/iu;

function readAuthor(parts) {
  const isAuthor = (el) => el.closest(".Author") !== null;
  const links = parts.filter((el) => el.name === "a" && (el.hasClass("Username") || (isAuthor(el) && readLink(el.attr("href")).to === "user")));
  const link = links.find((el) => el.hasClass("Username")) ?? links.find((el) => clean(el.text));
  const box = parts.find((el) => el.hasClass("Author"));
  const name = clean(link?.text) || clean(links[0]?.attr("title")) || clean(box?.text);
  const uid = links.map((el) => digits(el.attr("data-userid")) ?? readLink(el.attr("href")).uid).find((one) => one !== undefined && one !== "0");
  return known({ id: uid, name, guest: links.length === 0 ? true : undefined });
}

function readDate(parts) {
  const spot = parts.find((el) => el.hasClass("DateCreated"));
  const time = spot?.first("time") ?? parts.find((el) => el.name === "time" && !el.closest(".DateUpdated, .AuthorInfo"));
  const exact = moment(time?.attr("datetime"));
  if (exact) return exact;
  const text = clean(time?.attr("title")) || clean(spot?.text);
  return text ? { text } : undefined;
}

function readEdited(parts) {
  const spot = parts.find((el) => el.hasClass("DateUpdated"));
  const exact = moment(spot?.first("time")?.attr("datetime"));
  if (exact) return exact;
  const text = EDITED.exec(clean(spot?.attr("title")))?.[0];
  return text ? { text } : undefined;
}

function readFiles(parts, page) {
  const files = [];
  for (const el of parts) {
    if (el.name !== "a" || !el.hasClass("filename")) continue;
    const box = el.closest(".editor-file-preview");
    if (!box || box.hasClass("in-body")) continue; // that one is a picture in the text
    files.push(known({
      id: /^media-id-(\d+)$/.exec(box.id)?.[1], name: clean(el.text), url: page.absolute(el.attr("href")),
      image: el.attrs["data-width"] !== undefined || el.attr("data-type").startsWith("image/"),
    }));
  }
  return files;
}

const MAX_QUOTES = 4;

const box = (name, attrs, kids) => {
  const el = new El(name, attrs, null);
  el.kids = kids;
  for (const kid of kids) if (typeof kid !== "string") kid.up = el;
  return el;
};
const swap = (el, other) => { const row = el.up.kids; row[row.indexOf(el)] = other; other.up = el.up; };

/** The post a quote says it is from. */
const quotedId = (type, number) => (digits(String(number ?? "")) ? (type === "discussion" ? startId(number) : String(number)) : undefined);

/** A post's text as body.js likes it: the editor's embeds, which hold their
 *  words in an attribute, become quotes and files; a quote's label gets a name. */
function readBody(body, page, depth = 0) {
  const quotes = [];
  const attachments = [];
  const drop = [];
  for (const el of body.all("[data-embedjson]")) {
    const data = parseJson(el.attr("data-embedjson"));
    if (data?.embedType === "quote" && typeof data.body === "string" && depth < MAX_QUOTES) {
      const inner = parseHtml(data.body);
      const more = readBody(inner, page, depth + 1);
      const name = clean(data.insertUser?.name);
      swap(el, box("blockquote", { class: "Quote", ...(name ? { "data-author": name } : {}) }, inner.kids));
      quotes.push(quotedId(data.recordType, data.recordID), ...more.quotes);
      attachments.push(...more.attachments);
      drop.push(...more.drop);
    } else if (data?.embedType === "file" && data.url) {
      attachments.push(known({ id: digits(String(data.mediaID ?? "")), name: clean(data.name) || "file", url: page.absolute(data.url), image: /^image\//.test(data.type ?? "") }));
      drop.push(el);
    }
  }
  for (const el of body.all("blockquote")) {
    if (el.attr("rel") && !el.first(".QuoteAuthor")) el.attrs["data-author"] = el.attr("rel");
    const line = el.first(".QuoteAuthor") ?? el;
    const from = line === el ? undefined : line.all("a").map((a) => readLink(a.attr("href"))).find(({ to }) => to === "post");
    if (from) quotes.push(from.pid);
    nameQuote(el);
  }
  return { quotes: [...new Set(quotes.filter(Boolean))], attachments, drop };
}

/** Typed quotes start with "@Mira said:", the name often half a link. */
function nameQuote(quote) {
  if (quote.attr("data-author") || quote.first(".QuoteAuthor")) return;
  const line = quote.elements.length > 0 && quote.elements[0].name === "p" && !clean(quote.kids.slice(0, quote.kids.indexOf(quote.elements[0])).filter((kid) => typeof kid === "string").join("")) ? quote.elements[0] : quote;
  const end = line.kids.findIndex((kid) => typeof kid !== "string" && kid.name === "br");
  const label = line.kids.slice(0, end < 0 ? line.kids.length : end);
  const name = /^@(.{1,60}?)\s+said:$/.exec(clean(label.map((kid) => (typeof kid === "string" ? kid : kid.text)).join("")))?.[1];
  if (!name) return;
  quote.attrs["data-author"] = name;
  line.kids = end < 0 ? [] : line.kids.slice(end + 1);
}

function readPosts(page) {
  const posts = [];
  for (const [root, { id: postId, body }] of page.posts) {
    const parts = [...around(root, body)];
    const { quotes, attachments, drop } = readBody(body, page);
    const at = readDate(parts);
    // 2.0 has no exact dates, but counts its posts from one.
    const number = at && !at.text ? undefined : digits(/^Item_(\d+)$/.exec(parts.find((el) => el.name === "a" && /^Item_\d+$/.test(el.attr("name")))?.attr("name") ?? "")?.[1]);
    posts.push(known({
      id: postId, number: number === undefined ? undefined : Number(number) + (root.hasClass("ItemComment") ? 1 : 0), author: readAuthor(parts), at, edited: readEdited(parts), body,
      drop, attachments: [...readFiles(parts, page), ...attachments], quotes,
      deleted: body.elements.length === 1 && body.elements[0].hasClass("Deleted") ? true : undefined,
      // A whisper is a private message shown between the comments.
      hidden: /^w/.test(postId) || root.hasClass("Whisper") ? true : undefined,
    }));
  }
  return posts;
}

const isRising = (posts) => {
  const ids = posts.map((post) => Number(post.id)).filter(Number.isFinite);
  return ids.every((one, i) => i === 0 || one > ids[i - 1]);
};

function readTopic(page, base) {
  const { tree, said, canonical, address } = page;
  const topicId = [...page.posts.values()].find((post) => post.topicId)?.topicId ?? canonical.tid ?? address.tid
    ?? digits(String(said.meta?.DiscussionID ?? "")) ?? digits(tree.first("input#DiscussionID")?.attr("value"));
  if (!topicId) return base;
  const posts = readPosts(page);
  const crumbs = page.crumbs;
  const link = page.links.find(({ el, to }) => to === "board" && el.closest(".Tabs"));
  const inHead = tree.all(".Category a").filter((a) => !a.closest(".Message") && !a.closest(".Panel, .PanelColumn")).map((el) => ({ el, ...readLink(el.attr("href")) })).find(({ to }) => to === "board");
  const tab = inHead ?? link;
  const board = crumbs.at(-1) ?? (tab ? { id: tab.slug, name: clean(tab.el.text) } : undefined);
  const title = clean((tree.first("#Item_0 h1") ?? tree.first(".PageTitle h1") ?? tree.first(".SubTab") ?? tree.first(".MessageList h1"))?.text)
    || clean(tree.first('meta[property="og:title"]')?.attr("content"));
  // To a member the same note can mean that they may not answer.
  const isShut = base.signedIn === false && tree.first((el) => el.hasClass("Note") && el.hasClass("Closed") && !el.hasClass("SignInOrRegister")) !== null;
  const poll = tree.first(".DP_ResultsForm, .DP_AnswerForm, .Poll") ? title : undefined;
  return known({
    ...base, kind: "topic", board, parents: crumbs.length > 1 ? crumbs.slice(0, -1) : undefined, posts,
    topic: known({ id: topicId, title, ...page.numbers(({ tid }) => tid === topicId), locked: isShut || undefined, poll, unordered: isRising(posts) ? undefined : true }),
  });
}

// ---- lists ----

/** "7,590 views" in a title, or "12 comments"; "7.6K" says too little. */
function countIn(el) {
  const text = el?.first("[title]")?.attr("title") || (el?.text ?? "");
  const found = /\d[\d.,\u00a0' ]*(?![\d.,]*[KMB]\b)/.exec(text)?.[0];
  return found && !/\d\s*[KMB]\b/.test(text) ? Number(found.replace(/\D/g, "")) : undefined;
}

function readTopics(page) {
  const rows = new Map();
  for (const { el, to, tid } of page.links) {
    if (to !== "topic" || rows.has(tid) || !el.closest(".Title, .DiscussionName")) continue;
    const row = el.closest("li.Item, tr.Item, tr");
    if (!row || el.closest(".CategoryList, .CategoryTable, .Panel, .PanelColumn")) continue;
    const board = row.all("a").filter((a) => a.hasClass("Category") || a.closest(".Category")).map((a) => readLink(a.attr("href"))).find((link) => link.to === "board" && !link.page);
    const comments = countIn(row.first(".CommentCount, td.CountComments"));
    rows.set(tid, known({
      // 2.0 counts the opening post as a comment, and gives its rows no id.
      id: tid, title: clean(el.text), boardId: board?.slug, postCount: comments === undefined ? undefined : comments + (row.id === `Discussion_${tid}` || row.name === "tr" ? 1 : 0),
      pinned: row.hasClass("Announcement") || row.first(".Tag-Announcement, span.Announcement") !== null,
      locked: row.hasClass("Closed") || row.first(".Tag-Closed, span.Closed") !== null,
    }));
  }
  return [...rows.values()];
}

/** The category lists, nested by their DepthN and by the box around a table. */
function readBoards(page, own) {
  const boards = new Map();
  const add = (board) => { if (board.id && board.name && board.id !== own && !boards.has(board.id)) boards.set(board.id, known(board)); };
  let above = [];
  let group;
  for (const el of page.tree.walk()) {
    if (el.id.startsWith("CategoryGroup-")) {
      const outer = el.up?.closest('[id^="CategoryGroup-"]')?.id.slice(14);
      group = { el, id: el.id.slice(14) };
      above = [];
      add({ id: group.id, name: clean(el.first("h2")?.text), parentId: outer ?? own });
      continue;
    }
    const depth = Number(/(?:^|\s)Depth-?(\d{1,2})(?:\s|$)/.exec(el.attr("class"))?.[1] ?? NaN);
    if (!(depth >= 0) || !(el.name === "tr" || (el.name === "li" && el.hasClass("Item", "CategoryHeading")))) continue; // the side column has a list too
    const links = el.all("a").map((a) => ({ el: a, ...readLink(a.attr("href")) })).filter(({ to, page: at }) => to === "board" && !at);
    const inChildren = (a) => a.closest(".ChildCategories") !== null;
    const link = links.find((one) => !inChildren(one.el) && !one.el.closest(".LatestPost, .Meta") && one.el.hasClass("Title")) ?? links.find((one) => !inChildren(one.el) && !one.el.closest(".LatestPost, .Meta, .Item-Icon") && !/feed\.rss/.test(one.el.attr("href")));
    const slug = link?.slug ?? /(?:^|\s)Item-Category-(\S+)/.exec(el.attr("class"))?.[1] ?? /(?:^|\s)Category-(\S+)/.exec(el.attr("class"))?.[1];
    if (!slug) continue;
    const name = clean(link ? link.el.text : (el.first(".ItemContent") ?? el.first("h2, h3, h4"))?.lines.trim().split("\n")[0]);
    above = above.filter((one) => one.depth < depth);
    const topicCount = countIn(el.first(".DiscussionCount, td.CountDiscussions"));
    const comments = countIn(el.first(".CommentCount, td.CountComments"));
    add({ id: slug, name, parentId: above.at(-1)?.slug ?? (group?.el.contains(el) ? group.id : own), topicCount, postCount: topicCount === undefined || comments === undefined ? undefined : topicCount + comments });
    above.push({ depth, slug });
    for (const child of links) if (inChildren(child.el)) add({ id: child.slug, name: clean(child.el.text), parentId: slug });
  }
  return [...boards.values()];
}

// ---- pages whose text is JSON ----

const MAX_THINGS = 200_000;

/** Every object in what the page hands to its scripts, in order. */
function* things(root) {
  const stack = [root];
  let left = MAX_THINGS;
  while (stack.length > 0 && left > 0) {
    const one = stack.pop();
    left -= 1;
    if (!Array.isArray(one)) yield one;
    const kids = Object.values(one).filter((kid) => kid !== null && typeof kid === "object");
    for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
  }
}

const slugOf = (category) => { const link = readLink(category?.url ?? category?.to); return link.to === "board" ? link.slug : link.heading; };

function jsonPost(one, page) {
  const body = parseHtml(one.body);
  const { quotes, attachments, drop } = readBody(body, page);
  const { userID, name } = one.insertUser ?? {};
  return known({
    id: one.commentID === undefined ? startId(one.discussionID) : String(one.commentID),
    author: known({ id: userID > 0 ? String(userID) : undefined, name: clean(name), guest: userID > 0 ? undefined : true }),
    at: moment(one.dateInserted), edited: moment(one.dateUpdated), body, drop, attachments, quotes,
  });
}

/** Topics and categories out of JSON. */
function jsonLists(roots, ownTopic) {
  const topics = new Map();
  const boards = new Map();
  const slugs = new Map(); // category number -> slug
  for (const root of roots) {
    for (const one of things(root)) {
      if ((one.categoryID > 0 || Array.isArray(one.counts)) && typeof one.name === "string" && one.discussionID === undefined && slugOf(one)) {
        if (one.categoryID > 0) slugs.set(one.categoryID, slugOf(one));
        const count = (label) => (Array.isArray(one.counts) ? one.counts.find((each) => each?.labelCode?.toLowerCase?.() === label)?.count : undefined);
        const topicCount = one.countDiscussions ?? count("discussions");
        const comments = one.countComments ?? count("comments");
        const board = known({
          id: slugOf(one), name: clean(one.name), above: one.parentCategoryID, topicCount,
          postCount: count("posts") ?? (topicCount === undefined || comments === undefined ? undefined : topicCount + comments),
        });
        boards.set(board.id, { ...boards.get(board.id), ...board });
      } else if (Number.isInteger(one.discussionID) && one.commentID === undefined && typeof one.name === "string" && one.countComments !== undefined && String(one.discussionID) !== ownTopic) {
        topics.set(String(one.discussionID), known({
          id: String(one.discussionID), title: clean(one.name), category: one.categoryID, postCount: one.countComments + 1, pinned: one.pinned === true, locked: one.closed === true,
          movedTo: one.type === "redirect" ? "" : undefined,
        }));
      }
    }
  }
  return {
    slugs,
    topics: [...topics.values()].map(({ category, ...topic }) => known({ ...topic, boardId: slugs.get(category) })),
    boards: [...boards.values()].map(({ above, ...board }) => known({ ...board, parentId: slugs.get(above) })),
  };
}

function readLayout(page, base) {
  const { layout } = page.said;
  let start;
  let thread;
  let flat;
  for (const one of things(layout.data ?? layout)) {
    if (one.commentID === undefined && Number.isInteger(one.discussionID) && typeof one.body === "string" && one.insertUser && (one.dateInserted ?? "") !== "") start ??= one;
    if (one.commentsThread) thread ??= one;
    else if (Array.isArray(one.comments?.data)) flat ??= one;
  }
  const own = start && [page.canonical.tid, page.address.tid].every((tid) => tid === undefined || tid === String(start.discussionID)) ? start : undefined;
  const { slugs, topics, boards } = jsonLists([layout.data ?? layout], own && String(own.discussionID));
  const crumbs = [];
  for (const one of things(layout.data ?? layout)) {
    if (!Array.isArray(one.breadcrumbs) || crumbs.length > 0) continue;
    for (const crumb of one.breadcrumbs) if (slugOf(crumb)) crumbs.push({ id: slugOf(crumb), name: clean(crumb.name) });
  }
  if (!own) {
    const slug = [page.canonical, page.address].find(({ to }) => to === "board")?.slug;
    const { to } = page.address;
    if (slug) return known({ ...base, kind: "board", board: known({ id: slug, name: boards.find((one) => one.id === slug)?.name ?? crumbs.at(-1)?.name, ...pick(flatPaging(layout)) }), parents: crumbs.filter((one) => one.id !== slug), topics, boards: boards.filter((one) => one.id !== slug) });
    return topics.length > 0 || boards.length > 0 ? { ...base, kind: to === "topic" ? "other" : "index", topics, boards } : base;
  }
  const topicId = String(own.discussionID);
  const shown = thread ?? flat;
  const comments = thread ? Object.values(thread.commentsThread.data?.commentsByID ?? thread.commentsThread.commentsByID ?? {}) : flat?.comments.data ?? [];
  const isOwn = (one) => typeof one?.body === "string" && one.commentID !== undefined && (one.discussionID ?? topicId).toString() === topicId
    && (one.parentRecordType === undefined || (one.parentRecordType === "discussion" && String(one.parentRecordID) === topicId));
  const paging = thread ? thread.commentsThread.paging : flat?.comments.paging;
  const boardId = slugOf(own.category) ?? slugs.get(own.categoryID) ?? crumbs.at(-1)?.id;
  const board = boardId && { id: boardId, name: clean(own.category?.name) || boards.find((one) => one.id === boardId)?.name || crumbs.find((one) => one.id === boardId)?.name };
  const posts = [own, ...comments.filter(isOwn)].map((one) => jsonPost(one, page));
  return known({
    ...base, kind: "topic", board, parents: crumbs.filter((one) => one.id !== boardId), posts, topics: topics.length > 0 ? topics : undefined,
    topic: known({
      id: topicId, title: clean(own.name), ...pick(paging), postCount: Number.isInteger(own.countComments) ? own.countComments + 1 : undefined, pinned: own.pinned === true, locked: own.closed === true,
      poll: own.type === "poll" ? clean(own.name) : undefined,
      // Answers stand under what they answer, so a page is no stretch of numbers.
      unordered: thread || !isRising(posts) || (shown?.apiParams?.sort ?? "dateInserted") !== "dateInserted" ? true : undefined,
    }),
  });
}

const pick = (paging) => ({ page: Number.isInteger(paging?.page) ? paging.page : 1, pages: Math.max(paging?.pageCount ?? 1, Number.isInteger(paging?.page) ? paging.page : 1) });

function flatPaging(layout) {
  for (const one of things(layout.data ?? layout)) if (Array.isArray(one.discussions)) return one.discussionsPaging ?? one.paging ?? one.apiParams;
  return undefined;
}

// ---- the reader ----

export function detect({ url, tree }) {
  let [topics, boards, assets] = [0, 0, 0];
  for (const a of tree.all("a").slice(0, 3000)) {
    const { to } = readLink(a.attr("href"));
    if (to === "topic" || to === "post") topics = 1;
    else if (to === "board") boards = 1;
  }
  let scripts = 0;
  for (const el of tree.all("script, link")) {
    if (/\/applications\/(?:dashboard|vanilla)\//.test(el.attr("src") || el.attr("href"))) assets = 1;
    if (/gdn\.meta=|window\['vanillaInitialLayout'\]/.test(el.kids[0] ?? "")) scripts = 1;
  }
  const isTopic = ["topic", "post", "board"].includes(readLink(url).to);
  const hasMarks = tree.first('[id^="Comment_"], [id^="Discussion_"], .Item-Header, .CategoryList') !== null;
  const score = 0.15 * topics + 0.15 * boards + 0.6 * scripts + 0.4 * assets + (hasMarks ? 0.3 : 0) + (isTopic ? 0.1 : 0)
    + (tree.first("#Definitions, input#TransientKey") ? 0.3 : 0) + (tree.first(".PoweredByVanilla, .Vanilla") ? 0.4 : 0);
  return Math.min(1, score);
}

export function read(source) {
  if (detect(source) < 0.3) return null;
  const page = new Page(source);
  const { address, canonical, tree } = page;
  const base = known({ engine: id, kind: "other", signedIn: page.signedIn, siteName: page.siteName });
  // Who may not read a page is sent here, but so is whoever clicks "Sign In" on
  // an open one. The page looks the same, so it names no topic or board as closed.
  if (address.to === "signin" || address.to === "register") {
    const wanted = readLink(`/${(address.target ?? "").replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "")}`).to;
    return wanted === "topic" || wanted === "post" ? { ...base, kind: "closed", closed: { what: "topic" } } : wanted === "board" ? { ...base, kind: "closed", closed: { what: "board" } } : base;
  }
  if (["user", "signout", "password", "passwordrequest"].includes(address.to)) return base;
  if (page.said.layout) return readLayout(page, base);
  if (page.posts.size > 0 && address.to !== "board") return readTopic(page, base);
  if (address.to === "topic" || address.to === "post") {
    // "Not found" and "no permission" look alike; neither was open when it was saved.
    return tree.first(".SplashInfo, #Message, .Center") && address.tid ? { ...base, kind: "closed", closed: { what: "topic", id: address.tid } } : base;
  }
  const own = [address, canonical].find(({ to }) => to === "board")?.slug;
  const props = tree.all("[data-props]").slice(0, 200).map((el) => parseJson(el.attr("data-props"))).filter((one) => one !== null && typeof one === "object");
  const more = jsonLists(props);
  const both = (first, second) => [...first, ...second.filter((one) => !first.some((other) => other.id === one.id))];
  const topics = both(readTopics(page), more.topics);
  const boards = both(readBoards(page, own), more.boards);
  if (own) {
    if (topics.length === 0 && boards.length === 0 && tree.first(".SplashInfo")) return { ...base, kind: "closed", closed: { what: "board", id: own } };
    const crumbs = page.crumbs;
    const name = crumbs.find((one) => one.id === own)?.name || clean((tree.first("h1.H") ?? tree.first("h1") ?? tree.first(".SubTab"))?.text);
    return { ...base, kind: "board", board: known({ id: own, name: name || undefined, ...page.numbers(({ slug }) => slug === own) }), parents: crumbs.filter((one) => one.id !== own), topics, boards: boards.filter((one) => one.id !== own) };
  }
  return topics.length > 0 || boards.length > 0 ? { ...base, kind: "index", topics, boards } : base;
}
