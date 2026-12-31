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

// Links to the old forum that still work. An address that is no page here may
// be one of the old forum's, and then it leads to the topic or reply it became.
// The rules below read the old id out of the address, and one query looks it up
// in what the import kept anyway. (A row for every old address would cost a big
// forum weeks of the free plan's writes.)
//
// For this the old address has to lead here: the owner adds the old domain to
// the forum's Worker in Cloudflare, under Settings, Domains & Routes. A forum
// that lived in a folder needs nothing more, the first few folders are tried off
// too. Links to discord.com can't be caught, only the ones in imported posts.
//
// Somebody who can't see the post gets the plain 404.
import { db } from "../core/db.js";
import { viewableBySql } from "../core/visibility.js";

const MAX_FOLDERS = 3;
const MAX_ALIAS = 190;
const ID = "(\\d{1,15})";
const PAGE = "/?$";
const at = (path, end = PAGE) => new RegExp(`^${path}${end}`);

// How a rule finds the id: `topic` and `post` name a group of `path` (a number)
// or a key of the query (a text), or a list of them. A post wins. The first path
// that fits decides. `old`: the number may be from before an upgrade (vbulletin.js).
const XENFORO_TAIL = `(?:/page-\\d+|/post-${ID}|/latest|/unread)?`;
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
    { path: at(`/node/${ID}`), post: 1 },
    // vBSEO, the add-on most big ones had; its patterns that name no id can't be read.
    { path: at(`/(?:[^/]*-)?post${ID}(?:-\\d+)?\\.html`, "$"), post: 1 },
    { path: at(`/${ID}-[^/]*\\.html`, "$"), topic: 1, old: true },
    { path: at(`/(?:thread|t)${ID}(?:-[^/]*)?(?:\\.html|/(?:index\\d+\\.html)?)`, "$"), topic: 1, old: true },
    { path: at(`/${VB_FOLDER}(?!\\d+-)[^/]*?-t?${ID}(?:-${ID})?(?:-(?:print|new|new-post|last-post))?\\.html`, "$"), topic: biggest, old: true },
    { path: at(`/(?:[^/]*-)?f?\\d+/[^/]*-${ID}/(?:index\\d+\\.html)?`, "$"), topic: 1, old: true },
    // 5 and 6: /forum/board/deeper/12-title, and page 2 or ?p=99 after it.
    { path: at(`/(?:${VB_FOLDER})+${ID}-(?![^/]*\\.html)[^/]*(?:/page\\d+)?`), topic: 1, post: "p" },
  ],
  burningboard: [
    { path: at("/index\\.php", "$"), topic: "threadID", post: "postID" },
    { path: at(`/(?:index\\.php/)?[Tt]hread/(?:${ID}(?:-[^/]*)?)?`), topic: 1, post: "postID" },
    // Version 3's "SEO" add-on: /board3-news/12-title/, /p99-title/ and .html ones.
    { path: at(`/(?:${WBB_FOLDER})*p${ID}-[^/]*?(?:\\.html)?`), post: 1 },
    { path: at(`/${ID}-[^/]*\\.html`, "$"), topic: 1 },
    { path: at(`/(?:${WBB_FOLDER})+${ID}-[^/]*?(?:\\.html|/(?:(?:index|thread)\\d+|last-post|first-new-post)\\.html)?`), topic: 1 },
  ],
};

// XenForo can call "threads" anything: /brews/slug.12/. Tried last, because
// other forums' addresses can look like that too.
const RENAMED = { xenforo: [{ path: at(`/(?!(?:${XENFORO_WORDS})/)[^/]+/(?:[^/]*\\.)?${ID}${XENFORO_TAIL}`), topic: 1, post: 2 }] };

function applyRules(rules, path, query) {
  for (const rule of rules) {
    const match = rule.path.exec(path);
    if (!match) continue;
    for (const kind of ["post", "topic"]) {
      for (const from of [rule[kind]].flat()) {
        const id = typeof from === "function" ? from(match) : typeof from === "string" ? query.get(from) : match[from];
        if (/^\d{1,15}$/.test(id ?? "")) return { kind, id: String(Number(id)), ...(rule.old && kind === "topic" ? { old: true } : {}) };
      }
    }
    return null;
  }
  return null;
}

/** "/forum/t/12" -> itself, "/t/12", "/12". */
function withoutFolders(path) {
  const parts = path.split("/").filter(Boolean);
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

/** Everything the address may mean, best guess first: [{ source, kind, id }]. */
export function parseOldPath(pathname, search) {
  const plain = search.replaceAll("&amp;", "&"); // copied out of a page's source
  // XenForo and MyBB's archive can hold the path in the query: /index.php?threads/slug.12/, "index.php" or not
  const [whole, inQuery] = (/(^|\/)(?:index\.php)?$/.test(pathname) && /^\?([a-z][a-z0-9_-]*\/[^&=?]*|thread-[\d-]+\.html)/i.exec(plain)) ||
    // vBulletin 4: /showthread.php?12-title/page2&p=99
    (/\/(?:showthread|printthread)\.php$/.test(pathname) && /^\?(\d{1,15}(?:-[^&=]*)?)(?=&|$)/.exec(plain)) || [""];
  const path = decoded(inQuery ? pathname.replace(/index\.php$/, "").replace(/\.php$/, "$&/") + inQuery : pathname);
  if (path === null) return [];
  // MyBB's plain-text copy of every topic: only what follows says which one.
  const short = path.replace(/^.*\/archive\/index\.php(?=\/thread-)/, "");
  const query = new URLSearchParams(plain.slice(whole.length));
  const hits = [RULES, RENAMED].flatMap((sources) => withoutFolders(short).flatMap((shorter) =>
    Object.entries(sources).map(([source, rules]) => ({ source, ...applyRules(rules, shorter, query) })))).filter((hit) => hit.id)
    // A topic that vBulletin 5 took over from 4 is known by its old number first.
    .flatMap(({ old, ...hit }) => (old ? [{ ...hit, id: `old:${hit.id}` }, hit] : [hit]));
  return [...new Map(hits.map((hit) => [`${hit.source}:${hit.kind}:${hit.id}`, hit])).values()];
}

/**
 * Some topics had other addresses that follow no rule (Discourse permalinks,
 * MyBB's Google SEO), so those are kept whole, without the slashes around them.
 */
function wholePaths(pathname, search) {
  const path = decoded(pathname);
  if (path === null) return [];
  return withoutFolders(path).map((shorter) => shorter.slice(1).replace(/\/$/, ""))
    .flatMap((shorter) => (search ? [shorter + search, shorter] : [shorter]))
    .flatMap((shorter) => [...new Set([shorter, shorter.toLowerCase()])])
    .filter((shorter) => shorter && shorter.length <= MAX_ALIAS)
    .flatMap((shorter) => ["discourse", "mybb"].map((source) => ({ source, kind: "topic", id: `path:${shorter}` })));
}

/** Our own posts never have a slash at the end, XenForo's always do: /posts/99/ may be an old one. */
export const isXenforoPostPath = (pathname) => /^\/posts\/\d{1,15}\/$/.test(pathname);

// Best guess first, newest import first. Every step goes by a primary key.
// CROSS JOIN keeps SQLite in that order. Left alone it reads every post, for
// every page that isn't found. Who may see the post is asked in the same go, so
// one they can't see takes no more work than an address that leads nowhere.
const LOOKUP = `WITH guess AS (
  SELECT CAST(key AS INTEGER) AS n, json_extract(value, '$.source') AS source, json_extract(value, '$.kind') AS kind, json_extract(value, '$.id') AS id FROM json_each(?)
), hit AS (
  SELECT g.n, j.id AS job, ip.post_id, ip.root_post_id FROM guess g CROSS JOIN import_jobs j ON j.source = g.source AND j.status = 'done'
    CROSS JOIN import_posts ip ON ip.job_id = j.id AND ip.source_id = g.id WHERE g.kind = 'post'
  UNION ALL
  SELECT g.n, j.id AS job, it.root_post_id, it.root_post_id FROM guess g CROSS JOIN import_jobs j ON j.source = g.source AND j.status = 'done'
    CROSS JOIN import_topics it ON it.job_id = j.id AND it.source_topic_id = g.id WHERE g.kind = 'topic'
) SELECT p.id, hit.root_post_id FROM hit CROSS JOIN posts p ON p.id = hit.post_id WHERE`;

/** Where an old address leads this viewer now: "/posts/<topic>", with "#reply-<id>" for a reply. Or null. */
export async function oldLinkLocation(env, url, viewer) {
  const guesses = [...parseOldPath(url.pathname, url.search), ...(isXenforoPostPath(url.pathname) ? [] : wholePaths(url.pathname, url.search))];
  if (!guesses.length) return null;
  const viewable = viewableBySql("p", viewer);
  const post = await db(env).prepare(`${LOOKUP} ${viewable.sql} ORDER BY hit.n, hit.job DESC LIMIT 1`).bind(JSON.stringify(guesses), ...viewable.binds).first();
  if (!post) return null;
  const topic = `/posts/${Number(post.root_post_id)}`;
  return Number(post.id) === Number(post.root_post_id) ? topic : `${topic}#reply-${Number(post.id)}`;
}
