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

// Reading the old id out of an old forum's address. api/import/old-links.js
// looks up what it became.
const MAX_FOLDERS = 3;
const MAX_ALIAS = 190;
/** No old forum wrote longer ones, and some rules take four times as long for one twice as long. */
const MAX_ADDRESS = 2000;
const ID = "(\\d{1,15})";
const PAGE = "/?$";
const at = (path, end = PAGE) => new RegExp(`^${path}${end}`);

// How a rule finds the id: `topic` and `post` name a group of `path` (a number)
// or a key of the query (a text), or a list of them. A post wins. The first path
// that fits decides. `old`: the number may be from before an upgrade (vbulletin.js).
// `search` is for addresses that keep more than "a=b&c=d" in the query: it has to
// fit too, and the numbers are its groups.
const XENFORO_TAIL = `(?:/page-\\d+|/post-${ID}|/latest|/unread|/preview)?`;
const XENFORO_WORDS = "account|albums|attachments|categories|conversations|direct-messages|find-new|forums|goto|help|link-forums|login|logout|" +
  "lost-password|media|members|misc|online|pages|posts|profile-posts|register|resources|search|search-forums|tags|watched|whats-new";

// Folders of vBulletin and WoltLab that hold no topics: /members/12-sam is a person.
const VB_FOLDER = "(?!(?:members?|forums|blogs?|entries|groups?|albums?|content|tags?|attachments?|articles?|calendar|user|profile|threads|[^/]*\\.php)/)[^/]+/";
// Version 4 wrote them with a capital: /index.php/User/12-Sam/.
const WBB_WORDS = "user|board|attachment|entry|article|category|image|album|file|event|calendar|team|tag|group|page|news|gallery|blog|thread";
const WBB_FOLDER = `(?!(?:${WBB_WORDS.replace(/\b[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`)}|[^/]*\\.php)/)[^/]+/`;
// /title-12-2.html is page 2 of topic 12; /windows-7-12.html is topic 12 too. A
// topic's number is nearly always bigger than its page.
const biggest = (match) => match.slice(1).filter(Boolean).sort((a, b) => b - a)[0];

/** The forum's front page, in whatever folder; the query says the rest. */
const FRONT = /(?:^|\/)(?:index\.php)?$/;
const INVISION_TOPIC = at(`(?:/index\\.php)?/topic/${ID}(?:-[^/]*)?(?:/[^]*)?`, "$");

const RULES = {
  phpbb: [
    { path: at("/viewtopic\\.php", "$"), topic: "t", post: "p" },
    // The "SEO URL" add-on: /some-title-t12.html, and -15 or -s15 for later pages.
    { path: at(`/(?:topic|[^/]*-t)${ID}(?:-s?\\d+)?\\.html`, "$"), topic: 1 },
    { path: at(`/post${ID}\\.html`, "$"), post: 1 },
  ],
  xenforo: [
    { path: at("/goto/post"), post: "id" },
    { path: at(`/threads/(?:[^/]*\\.)?${ID}${XENFORO_TAIL}`), topic: 1, post: 2 },
    { path: at(`/posts/${ID}(?:/permalink)?`), post: 1 },
  ],
  mybb: [
    { path: at("/printthread\\.php", "$"), topic: "tid" },
    { path: at("/showthread\\.php", "$"), topic: "tid", post: "pid" },
    { path: at(`/thread-${ID}(?:-page-\\d+|-post-${ID}|-lastpost|-newpost|-\\d+)?\\.html`, "$"), topic: 1, post: 2 },
    { path: at(`/post-${ID}\\.html`, "$"), post: 1 },
    // The "Google SEO" add-on: a topic at any address, and ?pid= for a post in it.
    { path: /^(?![^]*\.php$)/, post: "pid" },
  ],
  // The number after the title counts posts, and only ids are kept: the topic.
  flarum: [{ path: at(`/(?:d|blog)/${ID}(?:-[^/]*)?(?:/(?:\\d+|reply))?`), topic: 1 }],
  discourse: [
    { path: at("/t/external_id/", "") }, // another system's id
    { path: at(`/raw/${ID}(?:/\\d+)?`), topic: 1 }, // a post's plain text
    { path: at(`/[tn]/0/${ID}(?:/\\d+)?`), topic: 1 }, // no topic is number 0, so that's the title
    { path: at(`/posts/by_number/${ID}/\\d+(?:\\.json)?`), topic: 1 },
    { path: at(`/p/${ID}(?:/\\d+)?`), post: 1 },
    { path: at(`/[tn]/(?:[^/]*[^/\\d][^/]*/)?${ID}(?:/(?:\\d+|last|print|summary|unread))?(?:\\.(?:rss|json))?`), topic: 1 },
  ],
  nodebb: [
    { path: at(`/topic/${ID}(?:/[^/]+(?:/\\d+)?)?`), topic: 1 },
    { path: at(`/post/${ID}`), post: 1 },
  ],
  vbulletin: [
    { path: at(`/(?:showthread|showpost|printthread)\\.php/?(?:${ID}(?:-[^/]*)?(?:/page\\d+)?)?`), topic: [1, "t", "threadid"], post: ["p", "postid"], old: true },
    { path: at(`/threads/${ID}(?:-[^/]*)?(?:/page\\d+)?`), topic: 1, post: "p", old: true },
    { path: at(`/t-${ID}(?:-p-\\d+)?\\.html`, "$"), topic: 1, old: true }, // the archive
    { path: at(`/node/${ID}`), post: 1, also: "topic" }, // a moved topic keeps a number of its own
    // vBSEO, the add-on most big ones had; its patterns that name no id can't be read.
    { path: at(`/(?:[^/]*-)?post${ID}(?:-\\d+)?\\.html`, "$"), post: 1 },
    { path: at(`/${ID}-[^/]*\\.html`, "$"), topic: 1, old: true },
    { path: at(`/(?:thread|t)${ID}(?:-[^/]*)?(?:\\.html|/(?:index\\d+\\.html)?)`, "$"), topic: 1, old: true },
    { path: at(`/${VB_FOLDER}(?!\\d+-)[^/]*?-t?${ID}(?:-${ID})?(?:-(?:print|new|new-post|last-post))?\\.html`, "$"), topic: biggest, old: true },
    { path: at(`/(?:[^/]*-)?f?\\d+/[^/]*-${ID}/(?:index\\d+\\.html)?`, "$"), topic: 1, old: true },
    // 5 and 6: /forum/board/deeper/12-title, and page 2 or ?p=99 after it.
    { path: at(`/(?:${VB_FOLDER})+${ID}-(?![^/]*\\.html)[^/]*(?:/page\\d+)?`), topic: 1, post: "p" },
  ],
  vanilla: [
    { path: at(`/discussion/comment/${ID}`, "(?:/|$)"), post: 1 },
    { path: at(`/discussion/${ID}`, "(?:/|$)"), topic: 1 }, // a title and /p3 may follow
    { path: at("/comments\\.php", "$"), topic: "DiscussionID" }, // Vanilla 1
    // It answers for vBulletin and phpBB forums that moved to it, by the same numbers.
    { path: at("/(?:showthread|showpost|viewtopic)\\.php", "$"), topic: "t", post: "p" },
  ],
  // Topics go by their title here, those addresses are kept whole (wholePaths).
  bbpress: [
    { path: at(`/reply/${ID}(?:/edit)?`), post: 1 },
    // bbPress 1.x, a program of its own.
    { path: at("/topic\\.php", "$"), topic: "id" },
    { path: at(`/topic/${ID}(?:/page/\\d+)?`), topic: 1 },
    // WordPress' short form, ?post_type=topic&p=12: topics and replies share their numbers. A reply is called by its number: ?reply=12.
    { path: /^\/(?:[^/]+\/)*(?:index\.php)?$/, post: ["p", "reply"] },
  ],
  burningboard: [
    { path: at("/index\\.php", "$"), topic: "threadID", post: "postID" },
    // Version 2, whose numbers stayed: https://manual.woltlab.com/en/migration-url-rewrites/
    { path: at("/(?:thread|print)\\.php", "$"), topic: "threadid", post: "postid" },
    { path: at(`/(?:index\\.php/)?[Tt]hread/(?:${ID}(?:-[^/]*)?)?`), topic: 1, post: "postID" },
    // Version 3's "SEO" add-on: /board3-news/12-title/, /p99-title/ and .html ones.
    { path: at(`/(?:${WBB_FOLDER})*p${ID}-[^/]*?(?:\\.html)?`), post: 1 },
    { path: at(`/${ID}-[^/]*\\.html`, "$"), topic: 1 },
    { path: at(`/(?:${WBB_FOLDER})+${ID}-[^/]*?(?:\\.html|/(?:(?:index|thread)\\d+|last-post|first-new-post)\\.html)?`), topic: 1 },
  ],
  // SMF puts ";" between the parts, and a reply in the topic's own number:
  // ?threadid=12 (YaBB SE, before it), ?topic=12.0, ?topic=12.msg34#msg34, ?action=printpage;topic=12.0, ?msg=34
  smf: [
    { path: FRONT, search: new RegExp(`[?;&](?:topic|threadid)=${ID}(?:(?:\\.|%2e)(?:msg${ID}|\\w*))?(?=[;&]|$)`, "i"), topic: 1, post: 2 },
    { path: FRONT, search: new RegExp(`[?;&]msg=${ID}(?=[;&]|$)`, "i"), post: 1 },
    // Its "search engine friendly URLs", and the "Pretty URLs" add-on's replies.
    // The rest of the query follows as folders: /topic,12.0/all.html.
    { path: at(`(?:/index\\.php)?(?:/action,[a-z]+)?/topic,${ID}(?:\\.(?:msg${ID}|\\w+))?(?:\\.html|/[^]*)?`), topic: 1, post: 2 },
    { path: new RegExp(`/msg${ID}/?$`), post: 1 },
  ],
  // Invision: ?showtopic=12&view=findpost&p=34 (2, 3), /topic/12-title/ (3 and
  // up, in the query without rewriting), ?do=findComment&comment=34 (4 and up).
  invision: [
    { path: FRONT, search: new RegExp(`[?&]showtopic=${ID}(?=&|$)`), topic: 1, post: "p" },
    { path: FRONT, search: /[?&]act=ST(?=&|$)/i, topic: "t", post: "p" },
    // 4 and up, without any rewriting.
    { path: FRONT, search: /[?&]controller=topic(?=&|$)/i, topic: "id", post: ["comment", "pid"] },
    { path: FRONT, search: /[?&](?:act=(?:findpost|print)|app=forums)(?=&|$)/i, topic: "t", post: "pid" },
    { path: INVISION_TOPIC, search: new RegExp(`[?&](?:comment|p|pid)=${ID}(?=&|$)`), post: 1 },
    { path: new RegExp(`^(?:/index\\.php)?/topic/\\d{1,15}(?:-[^/]*)?/page__(?:[^/]*__)?p(?:id)?__${ID}(?:__[^/]*)?/?$`), post: 1 },
    { path: INVISION_TOPIC, topic: 1 },
    { path: at("/lofiversion/index\\.php", "$"), search: new RegExp(`^\\?t${ID}(?:-\\d+)?\\.html`), topic: 1 },
    { path: at(`/lofiversion/index\\.php/t${ID}(?:-\\d+)?\\.html`, "$"), topic: 1 },
  ],
};

// XenForo can call "threads" anything: /brews/slug.12/. Tried last, because
// other forums' addresses can look like that too.
const RENAMED = { xenforo: [{ path: at(`/(?!(?:${XENFORO_WORDS})/)[^/]+/(?:[^/]*\\.)?${ID}${XENFORO_TAIL}`), topic: 1, post: 2 }] };

function applyRules(rules, path, query, search) {
  for (const rule of rules) {
    const fits = rule.path.exec(path);
    const match = fits && rule.search ? rule.search.exec(search) : fits;
    if (!match) continue;
    for (const kind of ["post", "topic"]) {
      for (const from of [rule[kind]].flat()) {
        const id = typeof from === "function" ? from(match) : typeof from === "string" ? query.get(from) : match[from];
        if (/^\d{1,15}$/.test(id ?? "")) return { kind, id: String(Number(id)), ...(rule.old ? { old: true } : {}), ...(rule.also ? { also: rule.also } : {}) };
      }
    }
    return null;
  }
  return null;
}

/** "/forum/t/12" -> itself, "/t/12", "/12". */
export function withoutFolders(path) {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return ["/"];
  const end = path.endsWith("/") ? "/" : "";
  return Array.from({ length: Math.min(MAX_FOLDERS + 1, Math.max(1, parts.length)) }, (_, drop) => `/${parts.slice(drop).join("/")}${end}`);
}

function decoded(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

/** An address with the path where it belongs: { path, rest, query }, or null. `rest` is what is left of the query. */
export function readAddress(pathname, search) {
  if (pathname.length + search.length > MAX_ADDRESS) return null;
  const plain = search.replaceAll("&amp;", "&"); // copied out of a page's source
  // XenForo, Invision and MyBB's archive can hold the path in the query: /index.php?threads/slug.12/, "index.php" or not. Vanilla too: ?p=/discussion/12
  const [whole, inQuery] = (/(^|\/)(?:index\.php)?$/.test(pathname) && /^\?(?:p=(?:\/|%2F))?(\/?[a-z][a-z0-9_-]*(?:\/|%2F)[^&=?]*|(?:t|f|thread|forum)-[\d-]+(?:p-\d+)?\.html)/i.exec(plain)) ||
    // vBulletin 4: /showthread.php?12-title/page2&p=99
    (/\/(?:showthread|printthread)\.php$/.test(pathname) && /^\?(\d{1,15}(?:-[^&=]*)?)(?=&|$)/.exec(plain)) || [""];
  const path = decoded(inQuery ? pathname.replace(/index\.php$/, "").replace(/\.php$/, "$&/") + inQuery : pathname);
  if (path === null) return null;
  const rest = plain.slice(whole.length);
  // MyBB's plain-text copy of every topic: only what follows says which one.
  return { path: path.replace(/^.*\/archive\/index\.php(?=\/thread-)/, ""), rest, query: new URLSearchParams(rest) };
}

/** Everything the address may mean, best guess first: [{ source, kind, id }]. */
export function parseOldPath(pathname, search) {
  const address = readAddress(pathname, search);
  if (!address) return [];
  const { path: short, rest, query } = address;
  const hits = [RULES, RENAMED].flatMap((sources) => withoutFolders(short).flatMap((shorter) =>
    Object.entries(sources).map(([source, rules]) => ({ source, ...applyRules(rules, shorter, query, rest) })))).filter((hit) => hit.id)
    // What vBulletin 5 took over from 4 is known by its old number first.
    .flatMap(({ old, also, ...hit }) => [...(old ? [{ ...hit, id: `old:${hit.id}` }] : []), hit, ...(also ? [{ ...hit, kind: also }] : [])]);
  return [...new Map(hits.map((hit) => [`${hit.source}:${hit.kind}:${hit.id}`, hit])).values()];
}

const LATER_PAGE = /\/(?:page\/\d+|feed|embed)$/;

/**
 * Some topics had other addresses that follow no rule (Discourse permalinks,
 * MyBB's Google SEO, SMF's Pretty URLs, bbPress), so those are kept whole, without the slashes around them.
 */
function wholePaths(pathname, search) {
  const path = decoded(pathname);
  if (path === null) return [];
  return withoutFolders(path).map((shorter) => shorter.slice(1).replace(/\/$/, ""))
    .flatMap((shorter) => (search ? [shorter + search, shorter + (decoded(search) ?? ""), shorter] : [shorter]))
    .flatMap((shorter) => [shorter, shorter.toLowerCase()])
    .filter((shorter, at, all) => all.indexOf(shorter) === at)
    .filter((shorter) => shorter && shorter.length <= MAX_ALIAS)
    .flatMap((shorter) => [["discourse", "post"], ["discourse"], ["mybb"], ["smf"], ["bbpress"]].map(([source, kind = "topic"]) => ({ source, kind, id: `path:${source === "bbpress" ? shorter.replace(LATER_PAGE, "") : shorter}` })));
}

/** Our own posts never have a slash at the end, XenForo's always do: /posts/99/ may be an old one. */
export const isXenforoPostPath = (pathname) => /^\/posts\/\d{1,15}\/$/.test(pathname);

/** All an address may have meant on an old forum, best guess first. */
export function oldPathGuesses(pathname, search) {
  const whole = isXenforoPostPath(pathname) ? [] : wholePaths(pathname, search);
  // bbPress: /forums/topic/2026/ is the topic called "2026" before it is number 2026.
  const isTitle = (hit) => hit.source === "bbpress";
  return [...whole.filter(isTitle), ...parseOldPath(pathname, search), ...whole.filter((hit) => !isTitle(hit))];
}
