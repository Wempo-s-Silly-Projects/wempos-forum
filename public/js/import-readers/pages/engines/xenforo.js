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

// Reads saved pages of XenForo 1.x and 2.0-2.3, whatever the theme.
//
// XenForo is paid software: it was never run or downloaded. What its pages look
// like comes from what is commonly known of them, class names that showed up in
// a GitHub code search, and open-source tools that read them, on 2026-12-31:
// - forum-dl 0.3.0, extractors/xenforo.py (MIT): https://pypi.org/project/forum-dl/0.3.0/
// - FanFicFare, base_xenforo2forum_adapter.py on main and
//   base_xenforoforum_adapter.py at v4.0.0 (Apache-2.0): https://github.com/JimmXinu/FanFicFare
// - https://docs.xenforo.com/manual/reference/template-syntax
//
// It leans on what XenForo's own scripts and links need: post ids, permalinks,
// data- attributes and "name.123" addresses. Route names ("threads") can be
// renamed by the owner and texts are in any language, so neither is trusted.
import { El } from "../html-tree.js";

export const id = "xenforo";

/** Routes that never are a board or a topic, though their pages list some. */
const ELSEWHERE = new Set(["account", "attachments", "conversations", "direct-messages", "find-new", "login", "logout", "members", "misc", "online", "recent-activity", "register", "search", "tags", "watched", "whats-new"]);
const SIGNATURE = ".signature, .message-signature, .message-fields";
/** Inside a message, but not written by its author. */
const DROP = ".messageTextEndMarker, .js-selectToQuoteEnd, .quoteExpand, .bbCodeBlock-expandLink, .bbCodeBlock-shrinkLink, .signature, .message-signature, .editDate, .message-lastEdit, .attachedFiles, .message-attachments, .adsbygoogle, .samBannerUnit, .samCodeUnit, .samTextUnit";
const POST_ID = /^(?:js-)?post-(\d{1,12})$/;

/** Only the values the page really gives. */
const clean = (facts) => Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined && value !== null));
const squash = (s) => s.replace(/\s+/g, " ").trim();
const last = (list) => list[list.length - 1];
/** Is `el`, or something around it, one of `set`? */
const within = (el, set) => { for (let at = el; at; at = at.up) if (set.has(at)) return true; return false; };

/** An element's text without the parts that fit `selector`. */
function textWithout(el, selector) {
  const read = (node) => (typeof node === "string" ? node : node.matches(selector) ? " " : node.kids.map(read).join(""));
  return squash(el.kids.map(read).join(""));
}

/** "1,204" and "1.204" are 1204. "1.2K" is only about right, so it's nothing. */
function wholeNumber(text) {
  const s = squash(text).slice(0, 20);
  return /^\d+$/.test(s) || /^\d{1,3}(?:[.,\s'’]\d{2,3}){0,3}[.,\s'’]\d{3}$/.test(s) ? Number(s.replace(/\D/g, "")) : undefined;
}

// ---- addresses ----

const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** What an address points at: `/community/threads/some-title.31/page-2#post-9`,
 *  `index.php?threads/31/post-9`, `forums/#general.2`, `goto/post?id=9`. */
function readLink(href, base) {
  let url;
  try { url = new URL(href, base || "http://unknown.invalid/"); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  let path = decoded(url.pathname);
  let query = url.search.slice(1);
  if (path.includes("?")) [path, query] = [path.slice(0, path.indexOf("?")), path.slice(path.indexOf("?") + 1)]; // saved as a file name
  const first = decoded(query.split("&")[0]);
  if (first.includes("/") && !first.includes("=")) path = first.split("?")[0];
  const parts = path.split("/").filter(Boolean).map((part) => part.replace(/\.html?$/i, "")).filter((part) => part !== "index" && part !== "index.php");
  const hash = decoded(url.hash.slice(1));
  const at = parts.findLastIndex((part) => /^(?:.*\.)?\d{1,12}$/.test(part));
  const number = (re) => { for (const part of parts) { const m = re.exec(part); if (m) return m[1]; } return undefined; };
  return {
    href: base ? url.href : href,
    parts,
    route: at > 0 ? parts[at - 1] : "",
    id: at >= 0 ? /(\d+)$/.exec(parts[at])[1] : /^(?:.*\.)?(\d{1,12})$/.exec(hash)?.[1],
    after: at >= 0 ? parts.slice(at + 1) : [],
    page: Number(number(/^page-(\d{1,7})$/)) || undefined,
    postId: POST_ID.exec(hash)?.[1] ?? number(POST_ID)
      ?? (parts[at - 1] === "posts" ? parts[at] : undefined)
      ?? (last(parts) === "post" ? /(?:^|&)id=(\d{1,12})/.exec(query)?.[1] : undefined),
  };
}

// ---- small readers ----

function rawDate(el) {
  if (!el) return undefined;
  const unix = [el.attr("data-timestamp"), el.attr("data-time")].find((v) => /^\d{8,11}$/.test(v));
  const text = squash(el.attr("title") || el.attr("data-original-title") || el.text);
  return clean({ text: text || undefined, iso: el.attr("datetime") || undefined, unix: unix && Number(unix) });
}

const isDate = (el) => el.name === "time" || el.hasClass("DateTime", "u-dt") || /^\d{8,11}$/.test(el.attr("data-time"));

/** What the page tells search engines (2.x): a second source. */
function readLd(root, link) {
  const ld = { posts: new Map() };
  for (const script of root.all('script[type="application/ld+json"]')) {
    let stack;
    try { stack = [JSON.parse(script.kids.join(""))]; } catch { continue; }
    for (let n = 0; stack.length > 0 && n < 5000; n += 1) {
      const node = stack.pop();
      if (node === null || typeof node !== "object") continue;
      if (Array.isArray(node)) { stack.push(...node.slice(0, 1000)); continue; }
      for (const key of ["@graph", "mainEntity", "comment", "acceptedAnswer", "suggestedAnswer"]) if (node[key]) stack.push(node[key]);
      const type = String(node["@type"]);
      if (!["DiscussionForumPosting", "Question", "Comment", "Answer"].includes(type)) continue;
      const str = (v) => (typeof v === "string" && v !== "" ? v : undefined);
      const author = [node.author].flat()[0];
      const who = str(author?.["@id"]) ?? str(author?.url);
      const said = { name: str(author?.name), userId: who && link(who)?.id, iso: str(node.datePublished) };
      const at = str(node["@id"]) ?? str(node.url);
      const postId = at && link(at)?.postId;
      if (postId) ld.posts.set(postId, said);
      if (type === "Comment" || type === "Answer") continue;
      ld.start = said;
      ld.title = str(node.headline) ?? str(node.name);
      const count = [node.interactionStatistic].flat().find((c) => /(?:Comment|Reply)Action$/.test(String(c?.interactionType?.["@type"] ?? c?.interactionType)));
      if (Number.isInteger(count?.userInteractionCount)) ld.replies = count.userInteractionCount;
    }
  }
  return ld;
}

/** What the readers below share about one page. */
function open(page) {
  const root = page.tree;
  const html = root.first("html") ?? root;
  let base = page.url;
  try { base = new URL(root.first("base[href]")?.attr("href") ?? "", page.url || undefined).href; } catch { /* no address at all */ }
  const link = (href) => readLink(href, base);
  const meta = (name) => root.first(`meta[property="${name}"]`)?.attr("content") || undefined;
  const canonical = root.first('link[rel="canonical"]')?.attr("href") || meta("og:url");
  return {
    root, html, link, meta,
    of: (a) => link(a.attr("href")),
    template: html.attr("data-template"),
    canonical: canonical ? link(canonical) : null,
    asked: page.url ? readLink(page.url, "") : null,
    key: (attr, kind) => new RegExp(`^${kind}-(\\d{1,12})$`).exec(html.attr(attr))?.[1],
    ld: readLd(root, link),
  };
}

// ---- posts ----

/** The elements that are posts, in page order. A post never sits in a post. */
function findPosts(root) {
  const found = [];
  const taken = new Set();
  const add = (el, postId) => {
    if (el.hasClass("searchResult") || within(el, taken)) return;
    taken.add(el);
    found.push({ el, postId });
  };
  for (const el of root.walk()) {
    const postId = POST_ID.exec(el.id)?.[1] ?? POST_ID.exec(el.attr("data-content"))?.[1];
    // 2.x also has an empty <span id="post-1"> as the target for links.
    if (postId && el.elements.length > 0) add(el, postId);
  }
  if (found.length > 0) return found;
  for (const el of root.walk()) {
    const postId = POST_ID.exec(el.id)?.[1] ?? POST_ID.exec(el.attr("data-lb-id"))?.[1];
    const around = postId && (el.closest(".message") ?? (el.elements.length > 0 ? el : null));
    if (around) add(around, postId);
  }
  return found;
}

function findBody(el) {
  for (const selector of [".messageText", ".message-body .bbWrapper", ".bbWrapper", '[itemprop="text"]', ".message-body", ".messageContent blockquote", ".messageContent"]) {
    const body = el.all(selector).find((one) => !one.closest(SIGNATURE));
    if (body && el.contains(body)) return body;
  }
  return null;
}

/** Add-ons that hide a part until you sign in or reply all name it so. A
 *  visitor's page has their "please log in" in the same place. */
const HIDES = /^(?:bbcode(?:block)?[-_]{0,2}|message)?hid(?:e|den)(?!narrow|medium|wide)/i;
const hidesPart = (el) => el.classes.some((name) => name.length < 60 && HIDES.test(name));
const outermost = (list) => { const all = new Set(list); return list.filter((el) => !within(el.up, all)); };

function readAuthor(el, body, said) {
  const outside = (one) => !body?.contains(one) && !one.closest(".bbCodeQuote, .bbCodeBlock, .signature, .message-signature");
  const box = el.first(".message-user, .messageUserInfo");
  const names = [...(box?.all(".username") ?? []), ...el.all(".username").filter(outside)];
  let name = squash(el.attr("data-author"));
  // In a stub the first name can be the moderator's, so names must agree, or
  // stand beside the post's own date.
  const shown = name ? names.find((one) => one.text === name) ?? (body && box?.first(".username"))
    : names.find((one) => body || one.closest(".message-attribution, .messageMeta, .message-user, .messageUserInfo"));
  name ||= shown?.text || said?.name || "";
  const avatar = box?.first(".avatar");
  const idOf = (one) => {
    if (!one) return undefined;
    const own = one.attr("data-user-id");
    const user = /^\d+$/.test(own) ? own : one.attr("href") ? said.link(one.attr("href"))?.id : undefined;
    return user === "0" ? undefined : user;
  };
  const user = idOf(shown) ?? idOf(shown?.closest("a")) ?? idOf(avatar) ?? said.userId;
  // The join date comes first in the box: a day and a year, in any language.
  const joined = box?.all("dd").map((dd) => (dd.first(isDate) ? rawDate(dd.first(isDate)) : { text: dd.text }))
    .slice(0, 1).find((date) => date.unix || date.iso || (date.text?.length < 40 && /(?:19|20)\d\d/.test(date.text) && /\d\D+\d/.test(date.text)));
  return clean({ id: user, name, guest: shown && !user ? true : undefined, joined });
}

function readAttachments(el, body, hidden, link) {
  const found = new Map();
  const add = (a, name, image) => {
    const to = link(a.attr("href"));
    if (!to?.id || found.has(to.id)) return;
    found.set(to.id, clean({ id: to.id, name: squash(name), url: to.href, image: image || /\.(?:jpe?g|png|gif|webp|bmp|avif)$/i.test(squash(name)) }));
  };
  for (const item of el.all(".attachedFiles li, .message-attachments li, .attachmentList li")) {
    const a = item.all("a[href]").find((one) => link(one.attr("href"))?.id);
    const label = item.first(".file-name, .filename");
    if (a) add(a, label?.attr("title") || label?.text || item.attr("title") || item.first("img")?.attr("alt") || a.text, item.hasClass("image"));
  }
  for (const a of body?.all("a[href]") ?? []) {
    if (hidden.some((part) => part.contains(a)) || !link(a.attr("href"))?.parts.includes("attachments")) continue;
    const img = a.first("img");
    add(a, img?.attr("alt") || a.text, img !== null);
  }
  for (const img of body?.all("img[src]") ?? []) {
    if (hidden.some((part) => part.contains(img)) || !link(img.attr("src"))?.parts.includes("attachments") || img.closest("a")) continue;
    const to = link(img.attr("src"));
    if (to.id && to.route === "attachments" && !found.has(to.id)) found.set(to.id, { id: to.id, name: img.attr("alt"), url: to.href, image: true });
  }
  return found.size > 0 ? [...found.values()] : undefined;
}

function readPost({ el, postId }, { link, ld }, isStart) {
  const body = findBody(el);
  const said = { link, ...(isStart ? ld.start : undefined), ...ld.posts.get(postId) };
  const outside = (one) => !body?.contains(one) && !one.closest(SIGNATURE);
  const permalinks = el.all("a[href]").filter((a) => outside(a) && link(a.attr("href"))?.postId === postId);
  const written = permalinks.map((a) => a.text).find((text) => /^[^#]*\d/.test(text));
  const edited = el.all(".editDate, .message-lastEdit").find(outside);
  const dates = el.all(isDate).filter((one) => outside(one) && !edited?.contains(one));
  const at = permalinks.map((a) => a.first(isDate) ?? (isDate(a) ? a : null)).find(Boolean)
    ?? el.first(".message-attribution, .messageMeta")?.first(isDate)
    ?? (body ? dates.find((one) => !one.closest(".message-user, .messageUserInfo, .message-footer, .messageNotice")) : undefined);

  const has = (...names) => el.hasClass(...names);
  const gone = has("deleted", "message--deleted", "is-deleted") || el.first(".messageNotice--deleted, .deletedNotice") !== null;
  const waiting = has("moderated", "is-moderated") || el.first(".messageNotice--moderated, .moderatedNotice") !== null;
  const hidden = body ? outermost(body.all(hidesPart)) : [];
  const drop = body ? outermost(body.all(DROP)) : [];
  const quotes = body?.all(".bbCodeQuote, .bbCodeBlock--quote").map((quote) => {
    const source = /^post:\s*(\d{1,12})$/.exec(quote.attr("data-source"))?.[1];
    return source ?? quote.all("a[href]").find((a) => a.closest(".bbCodeQuote, .bbCodeBlock--quote") === quote && a.matches(".AttributionLink, .bbCodeBlock-sourceJump, [data-content-selector]"));
  }).map((from) => (typeof from === "object" ? from && link(from.attr("href"))?.postId : from)).filter(Boolean);
  const number = [...el.all(".postNumber"), ...permalinks].map((a) => a.text).find((text) => /^#\s?\d/.test(text));
  return clean({
    id: postId,
    number: number && wholeNumber(number.slice(1)),
    author: readAuthor(el, body, said),
    at: rawDate(at) ?? (said.iso ? { iso: said.iso } : written ? { text: written } : {}),
    edited: rawDate(edited?.first(isDate)),
    body: body ?? new El("div", Object.create(null), null),
    drop: drop.length > 0 ? drop : undefined,
    attachments: readAttachments(el, body, hidden, link),
    quotes: quotes?.length > 0 ? [...new Set(quotes)] : undefined,
    deleted: gone || undefined,
    // The words of someone you ignore are mostly on the page, only not shown.
    ignored: !body && has("ignored", "is-ignored") ? true : undefined,
    memberOnly: body && waiting ? [body] : hidden.length > 0 ? hidden : undefined,
  });
}

// ---- pages ----

/** The boards above this page, top first. */
function readCrumbs({ root, of }) {
  for (const box of root.all('.p-breadcrumbs, .crumbs, .breadcrumb, [itemtype$="BreadcrumbList"]')) {
    const crumbs = box.all("a[href]").map((a) => ({ to: of(a), name: a.text })).filter(({ to, name }) => to?.id && name !== "");
    if (crumbs.length > 0) return crumbs.map(({ to, name }) => ({ id: to.id, name, route: to.route }));
  }
  return [];
}

const plain = ({ id: board, name }) => ({ id: board, name });

function readHeading({ root, meta, ld }) {
  const h1 = root.first("h1.p-title-value, .p-title h1, .titleBar h1") ?? undefined;
  return (h1 && textWithout(h1, ".label, .label-append, .prefix, .labelLink, .prefixLink")) || ld.title || meta("og:title") || root.first("h1")?.text || "";
}

function isSignedIn({ root, html, link }, posts) {
  const mark = html.attr("data-logged-in");
  if (mark === "true" || html.hasClass("LoggedIn")) return true;
  const mine = (el) => !within(el, posts);
  const goes = (route) => root.all("a[href], form[action]").some((el) => link(el.attr("href") || el.attr("action"))?.parts.includes(route) && mine(el));
  if (goes("logout") || root.first(".p-navgroup-link--user, .accountUsername")) return true;
  if (mark === "false" || html.hasClass("LoggedOut")) return false;
  return !goes("login"); // nobody can tell: then it isn't a visitor's page
}

function readTopic(ctx, found, postEls) {
  const { root, of, key, canonical, asked, ld } = ctx;
  const inPost = (el) => within(el, postEls);
  const permalink = found.flatMap(({ el, postId }) => el.all("a[href]").map(of).filter((to) => to?.postId === postId && to.id && to.route !== "posts"))[0];
  const known = [canonical, permalink, asked].find((to) => to?.id && to.route !== "posts" && !ELSEWHERE.has(to.route));
  const topicId = key("data-content-key", "thread") ?? /^thread-(\d{1,12})$/.exec(root.first('[data-lb-id^="thread-"]')?.attr("data-lb-id") ?? "")?.[1] ?? known?.id;
  if (!topicId) return null;

  const crumbs = readCrumbs(ctx).filter((crumb) => crumb.id !== topicId || crumb.route !== (permalink ?? known)?.route);
  const own = key("data-container-key", "node");
  const at = own ? crumbs.findLastIndex((crumb) => crumb.id === own) : crumbs.length - 1;

  // A reader or threadmark view shows some of the posts, on pages of its own.
  const view = asked?.id === topicId && asked.after.some((part) => !/^(?:page|post)-\d+$|^(?:latest|unread|preview)$/.test(part));
  const nav = root.first(".PageNav[data-last]");
  const current = Number(nav?.attr("data-page")) || wholeNumber(root.first(".pageNav-page--current")?.text ?? "")
    || (canonical?.id === topicId && canonical.page) || (asked?.id === topicId && asked.page) || 1;
  const links = root.all("a[href], link[rel=\"next\"], link[rel=\"prev\"]").filter((a) => !inPost(a)).map(of).filter((to) => to?.id === topicId && to.page && to.route !== "posts");
  const pages = Math.max(current, Number(nav?.attr("data-last")) || 1, Number(root.first(".js-pageJumpPage")?.attr("max")) || 1, ...links.map((to) => to.page));

  const status = (...names) => root.all(names.join(", ")).some((el) => !inPost(el)) || undefined;
  const question = root.first(".PollContainer .questionText, .PollContainer .question") ?? root.all(".block-header").find((el) => el.closest('[class*="js-pollContainer"]'));
  const posts = new Map();
  for (const one of found) {
    const post = readPost(one, ctx, current === 1 && one === (found.find((other) => ld.posts.size > 0 && !ld.posts.has(other.postId)) ?? found[0]));
    // A solution is shown at the top as well: its own place comes later.
    const before = posts.get(post.id);
    posts.delete(post.id);
    posts.set(post.id, before && before.body.text.length > post.body.text.length ? before : post);
  }
  return clean({
    board: at >= 0 ? plain(crumbs[at]) : own ? { id: own } : undefined,
    parents: at > 0 ? crumbs.slice(0, at).map(plain) : undefined,
    topic: clean({
      id: topicId,
      title: readHeading(ctx),
      page: view ? undefined : current,
      pages: view ? undefined : pages,
      postCount: ld.replies === undefined ? undefined : ld.replies + 1,
      locked: status(".lockedAlert", ".blockStatus-message--locked"),
      deleted: status(".deletedAlert", ".blockStatus-message--deleted"),
      memberOnly: status(".moderatedAlert", ".blockStatus-message--moderated"),
      poll: (question && textWithout(question, ".block-desc, .label, .questionMark")) || undefined,
    }),
    posts: [...posts.values()],
  });
}

const ROW_CLASS = /^js-threadListItem-(\d{1,12})$/;
const rowId = (el) => /^thread-(\d{1,12})$/.exec(el.id)?.[1] ?? el.classes.map((name) => ROW_CLASS.exec(name)?.[1]).find(Boolean);

function readRows({ root, link }, boardId) {
  const rows = new Map();
  for (const el of root.all((one) => rowId(one) !== undefined || one.hasClass("structItem--thread", "discussionListItem"))) {
    if (el.closest("[data-widget-key], [data-widget-id], .p-body-sidebar, .sidebar")) continue;
    const links = el.all("a[href]").filter((a) => !a.hasClass("labelLink", "prefixLink"));
    const title = links.find((a) => a.matches("[data-tp-primary], .PreviewTooltip, [data-preview-url], [data-previewurl]"))
      ?? links.find((a) => a.text !== "" && !a.hasClass("username", "avatar") && link(a.attr("href"))?.id === rowId(el));
    const to = title && link(title.attr("href"));
    const topicId = rowId(el) ?? to?.id;
    if (!topicId || rows.has(topicId)) continue;
    const says = (word) => el.hasClass(word, `is-${word}`) || el.first(`.structItem-status--${word}, .iconKey .${word}`) !== null;
    const moved = says("redirect") || says("moved");
    const replies = moved ? undefined : wholeNumber((el.first(".structItem-cell--meta dd, .stats dd") ?? el.first("dd"))?.text ?? "");
    rows.set(topicId, clean({
      id: topicId,
      title: title?.text ?? "",
      boardId,
      postCount: replies === undefined ? undefined : replies + 1,
      pinned: says("sticky") || el.closest(".structItemContainer-group--sticky") ? true : undefined,
      locked: says("locked") || undefined,
      // "" says it moved, and that the page doesn't tell where to.
      movedTo: moved ? (to?.id && to.id !== topicId ? to.id : "") : undefined,
      author: squash(el.attr("data-author")) || el.first(".username")?.text || undefined,
      lastPostId: links.filter((a) => a.closest(".lastPost, .structItem-cell--latest")).map((a) => link(a.attr("href"))?.postId).find(Boolean),
      deleted: says("deleted") || undefined,
      memberOnly: says("moderated") || undefined, // waits for a moderator
    }));
  }
  return [...rows.values()];
}

/** The boards listed on a page, each with the one it is listed under. */
function readNodes({ root, link }, parentId) {
  const idOf = (el) => {
    for (const name of el.classes) {
      const m = /^(?:node--id|node_|block--category)(\d{1,12})$/.exec(name);
      if (m) return m[1];
    }
    if (el.hasClass("node")) return /\.(\d{1,12})$/.exec(el.id)?.[1] ?? link(el.first(".nodeTitle a, .node-title a")?.attr("href") ?? "")?.id;
    return el.hasClass("subNodeLink") || el.attr("data-shortcut") === "node-description" ? link(el.attr("href"))?.id : undefined;
  };
  const boards = new Map();
  const seen = new Map();
  for (const el of root.walk()) {
    const own = idOf(el);
    if (!own) continue;
    seen.set(el, own);
    if (boards.has(own) || el.hasClass("page", "node--page", "subNodeLink--page")) continue;
    let up = el.up;
    while (up && (!seen.has(up) || seen.get(up) === own)) up = up.up;
    const mine = (one) => { let at = one; while (at !== el && idOf(at) === undefined) at = at.up; return at === el || idOf(at) === own; };
    const title = el.name === "a" ? el : el.all(".node-title a, .nodeTitle a, .block-header a").find(mine) ?? el.all("a[href]").find((a) => link(a.attr("href"))?.id === own);
    const name = title?.text || el.all(".nodeTitle, .node-title, .block-header").find(mine)?.text;
    if (!name) continue;
    const counts = el.all(".nodeStats dd, .node-stats dd, .node-statsMeta dd").filter(mine).slice(0, 2).map((dd) => wholeNumber(dd.text));
    boards.set(own, clean({
      id: own, name, parentId: up ? seen.get(up) : parentId, topicCount: counts[0], postCount: counts[1],
      link: el.hasClass("link", "node--link", "subNodeLink--link") ? link(title?.attr("href") ?? "")?.href : undefined,
    }));
  }
  return [...boards.values()];
}

/** The page says no: a login form of its own, or an error. */
function readClosed({ root, template, asked, link }) {
  if (template ? !/^(?:login|error)$/.test(template) : !root.first(".errorOverlay, .errorPanel, #pageLogin")) return null;
  const parts = asked?.parts ?? [];
  if (asked?.id && !ELSEWHERE.has(asked.route) && asked.route !== "posts") {
    const what = { threads: "topic", forums: "board", categories: "board" }[asked.route];
    return clean({ what, id: asked.id }); // a renamed route doesn't tell which
  }
  const form = root.all("form[action]").map((el) => link(el.attr("action"))).find((to) => to?.parts.slice(-2).join("/") === "login/login");
  const home = form ? form.parts.slice(0, -2) : [];
  const rest = parts.slice(home.length);
  return asked && home.every((part, i) => part === parts[i]) && (rest.length === 0 || rest.join("/") === "forums") ? { what: "site" } : null;
}

export function detect(page) {
  const html = page.tree.first("html");
  if (html && /^(?:XF|XenForo)$/.test(html.id)) return 1;
  if (html?.attr("data-app") && html.attr("data-template")) return 0.9;
  if (page.tree.first('[data-xf-init], input[name="_xfToken"], .messageUserBlock, .structItem--thread, .p-breadcrumbs, .discussionListItem, .nodeList .nodeTitle, #pageLogin')) return 0.8;
  return page.tree.first('li[id^="post-"][data-author], [data-content^="post-"][data-author]') ? 0.6 : 0;
}

export function read(page) {
  if (detect(page) === 0) return null;
  const ctx = open(page);
  const { root, template, key, canonical, asked } = ctx;
  const found = findPosts(root);
  const postEls = new Set(found.map((post) => post.el));
  const facts = {
    engine: id,
    kind: "other",
    signedIn: isSignedIn(ctx, postEls),
    siteName: ctx.meta("og:site_name"),
  };
  const place = [canonical, asked].find((to) => to?.parts.length > 0);
  const elsewhere = place?.parts.some((part) => ELSEWHERE.has(part)) ?? false;

  const closed = found.length === 0 ? readClosed(ctx) : null;
  if (closed) return clean({ ...facts, kind: "closed", closed });
  if (template === "login" || template === "error" || elsewhere) return clean(facts);
  if (found.length > 0 || template.includes("thread_view")) {
    const topic = readTopic(ctx, found, postEls);
    return clean({ ...facts, ...topic, kind: topic ? "topic" : "other" });
  }

  const isBoard = /forum_view|category_view/.test(template);
  const pager = root.first(".PageNav[data-baseurl]")?.attr("data-baseurl") || root.first(".pageNav a[href]")?.attr("href");
  const boardId = key("data-container-key", "node") ?? [canonical, pager ? ctx.link(pager) : null, asked].find((to) => to?.id)?.id;
  const rows = isBoard || template === "" ? readRows(ctx, boardId) : [];
  const boards = isBoard || template === "" || template.includes("forum_list") ? readNodes(ctx, boardId) : [];
  if (isBoard || rows.length > 0 || root.first(".discussionList") || (boardId && boards.length > 0)) {
    const crumbs = readCrumbs(ctx).filter((crumb) => crumb.id !== boardId).map(plain);
    return clean({
      ...facts, kind: "board", board: boardId && { id: boardId, name: readHeading(ctx) }, parents: crumbs.length > 0 ? crumbs : undefined,
      topics: rows, boards: boards.filter((board) => board.id !== boardId),
    });
  }
  return boards.length > 0 ? clean({ ...facts, kind: "index", boards }) : clean(facts);
}
