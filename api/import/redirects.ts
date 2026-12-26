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

// Community import: old links that still work. A visit to an old forum
// address (phpBB, XenForo, MyBB, Flarum, Discourse, NodeBB) that is a 404
// here gets a 301 to the imported topic or reply, worked out by rule from
// the path, not from one stored row per old address. A big forum has
// millions of old addresses; writing a row for each would eat the free
// plan's 100,000 written rows a day many times over. Instead:
//   - parseOldPath() turns the path + query into { kind, id } candidates
//     (no database);
//   - one read looks the id up in the import maps the writer keeps anyway:
//     import_posts (source post id -> post) and import_topics (source topic
//     id -> topic start, one row per topic, migration 0160);
//   - only finished ('done') import jobs of the matching source count, the
//     newest first.
// Staff permalinks (api/permalinks.ts) are checked first and win.
// Discord has no old paths to catch: nobody but Discord can redirect
// discord.com links (imported posts get their links rewritten instead).
//
// Getting old links to arrive here: the old forum's address has to point at
// this forum. The owner adds the old domain (say forum.example.com) as a
// Custom Domain on this forum's Worker: Cloudflare dashboard -> Workers &
// Pages -> the forum's Worker -> Settings -> Domains & Routes -> Add ->
// Custom domain. That needs the domain's DNS on Cloudflare (a free plan is
// fine). If the old forum lived under a folder (forum.example.com/forum/...)
// nothing extra is needed: the first few folders are tried off as well.
// Old addresses on a domain the community doesn't control can't be caught.
//
// Visibility: the target goes through canViewPost for the visitor, so a
// hidden post 404s exactly like an unknown id; guests on a login-required
// forum are never redirected (api/permalinks.ts checks that first).
import { forumDb } from "../core/forum-db.ts";
import { readSession } from "../core/auth.ts";
import { canViewPost } from "../core/visibility.ts";

export type OldPathKind = "topic" | "post";
export interface OldPathHit { readonly source: string; readonly kind: OldPathKind; readonly id: string }

/** How many leading folders are tried off ("/forum/viewtopic.php"). */
export const MAX_PREFIX_SEGMENTS = 3;
const MAX_ID_DIGITS = 15;
const ID = "(\\d{1," + MAX_ID_DIGITS + "})";

type Parser = (path: string, query: URLSearchParams) => { kind: OldPathKind; id: string } | null;

const queryId = (query: URLSearchParams, key: string): string | null => {
  const value = query.get(key);
  return value !== null && new RegExp("^" + ID + "$").test(value) ? String(Number(value)) : null;
};
const match = (path: string, pattern: string): RegExpExecArray | null => new RegExp("^" + pattern + "/?$").exec(path);
const topic = (id: string | undefined) => (id ? { kind: "topic" as const, id: String(Number(id)) } : null);
const post = (id: string | undefined) => (id ? { kind: "post" as const, id: String(Number(id)) } : null);

// phpBB: /viewtopic.php?t=12 (&f=3, &start=50 = a later page), ?p=99 (a post).
// The "SEO URL" extension: /some-title-t12.html, /some-title-t12-15.html
// (a later page, also -s15.html), /topic12.html, /post99.html.
const phpbb: Parser = (path, query) => {
  if (path !== "/viewtopic.php") {
    const pretty = new RegExp("^/(?:topic|[^/]*-t)" + ID + "(?:-s?\\d+)?\\.html$").exec(path);
    return pretty ? topic(pretty[1]) : post(new RegExp("^/post" + ID + "\\.html$").exec(path)?.[1]);
  }
  const p = queryId(query, "p");
  if (p) return post(p);
  return topic(queryId(query, "t") ?? undefined);
};

// XenForo: /threads/slug.12/ (/page-3, /post-99, /latest, /unread),
// /threads/12/, /posts/99/ (1.x: /posts/99/permalink), /goto/post?id=99.
// Without friendly URLs: /index.php?threads/slug.12/.
const XF_TAIL = "(?:/page-\\d+|/post-" + ID + "|/latest|/unread)?";
const XF_ROUTES = "(?!(?:account|albums|attachments|categories|conversations|direct-messages|find-new|forums|goto|help|link-forums|login|logout|" +
  "lost-password|media|members|misc|online|pages|posts|profile-posts|register|resources|search|search-forums|tags|watched|whats-new)/)";
const xenforo: Parser = (path, query) => {
  if (match(path, "/goto/post")) return post(queryId(query, "id") ?? undefined);
  const thread = match(path, "/threads/(?:[^/]*\\.)?" + ID + XF_TAIL);
  if (thread) return thread[2] ? post(thread[2]) : topic(thread[1]);
  return post(match(path, "/posts/" + ID + "(?:/permalink)?")?.[1]);
};

// A route filter can rename "threads" to anything ("/brews/slug.12/"), so any
// word counts that isn't one of XenForo's other routes. Tried last: other
// forums' addresses can look like this too.
const xenforoRenamed: Parser = (path) => {
  const thread = match(path, "/" + XF_ROUTES + "[^/]+/(?:[^/]*\\.)?" + ID + XF_TAIL);
  if (!thread) return null;
  return thread[2] ? post(thread[2]) : topic(thread[1]);
};

// MyBB: /showthread.php?tid=12 (&pid=99), /showthread.php?pid=99,
// /thread-12.html, /thread-12-page-2.html, /thread-12-post-99.html, /post-99.html,
// /thread-12-lastpost.html, /printthread.php?tid=12, and the text archive's
// /archive/index.php/thread-12.html (-2 = a later page).
const mybb: Parser = (path, query) => {
  if (path === "/printthread.php") return topic(queryId(query, "tid") ?? undefined);
  if (path === "/showthread.php") {
    const pid = queryId(query, "pid");
    return pid ? post(pid) : topic(queryId(query, "tid") ?? undefined);
  }
  const thread = new RegExp("^/thread-" + ID + "(?:-page-\\d+|-post-" + ID + "|-lastpost|-newpost|-\\d+)?\\.html$").exec(path);
  if (thread) return thread[2] ? post(thread[2]) : topic(thread[1]);
  const alone = new RegExp("^/post-" + ID + "\\.html$").exec(path);
  if (alone) return post(alone[1]);
  // The Google SEO plugin: /Thread-some-title, or any shape the owner set, is
  // a topic's other name (pathAliases), and ?pid=99 on it names the post.
  return path.endsWith(".php") ? null : post(queryId(query, "pid") ?? undefined);
};

// Flarum: /d/12-slug (/blog/12-slug with the blog add-on), /d/12, /d/12-slug/3 (post number 3: the topic), /d/12-slug/reply.
const flarum: Parser = (path) => topic(match(path, "/(?:d|blog)/" + ID + "(?:-[^/]*)?(?:/(?:\\d+|reply))?")?.[1]);

// Discourse: /t/slug/12, /t/12, /t/slug/12/3 (post number 3: the topic; the
// import keeps post ids, not numbers), /p/99 (a post; /p/99/7 = shared by
// member 7). Discourse never makes a slug of digits alone, so /t/12/3 is
// topic 12. /raw/12/3 is a post's plain text. /n/ is the nested view of the same topic. /last, /print, /summary, .rss and .json hang off any of them.
const discourse: Parser = (path) => {
  // Named by another system's id: one of the topic's other names.
  if (path.startsWith("/t/external_id/")) return null;
  const raw = match(path, "/raw/" + ID + "(?:/\\d+)?");
  if (raw) return topic(raw[1]);
  const share = match(path, "/p/" + ID + "(?:/\\d+)?");
  if (share) return post(share[1]);
  return topic(match(path, "/[tn]/(?:[^/]*[^/\\d][^/]*/)?" + ID + "(?:/(?:\\d+|last|print|summary|unread))?(?:\\.(?:rss|json))?")?.[1]);
};

// NodeBB: /topic/12/slug (/5 = post index: the topic), /topic/12, /post/99.
const nodebb: Parser = (path) => {
  const hit = match(path, "/topic/" + ID + "(?:/[^/]+(?:/\\d+)?)?");
  if (hit) return topic(hit[1]);
  return post(match(path, "/post/" + ID)?.[1]);
};

/** Parsers by import source. */
export const OLD_PATH_PARSERS: Readonly<Record<string, Parser>> = Object.freeze({
  phpbb, xenforo, mybb, flarum, discourse, nodebb,
});

// "/forum/board/viewtopic.php" -> ["/forum/board/viewtopic.php", "/board/viewtopic.php", "/viewtopic.php"].
function withoutPrefixes(path: string): string[] {
  const parts = path.split("/").filter((part) => part !== "");
  const out: string[] = [];
  for (let drop = 0; drop <= Math.min(MAX_PREFIX_SEGMENTS, parts.length - 1); drop += 1) {
    out.push("/" + parts.slice(drop).join("/") + (path.endsWith("/") ? "/" : ""));
  }
  return out;
}

/** parseOldPath("/viewtopic.php", "?t=12") -> [{ source: "phpbb", kind: "topic", id: "12" }, ...].
 *  Every source whose rules match, nearest-to-the-root match first. */
export function parseOldPath(pathname: string, search: string): OldPathHit[] {
  let path = pathname;
  // Links copied out of a page's source keep "&amp;" between the keys.
  const plain = search.replaceAll("&amp;", "&");
  let query = new URLSearchParams(plain);
  // XenForo without friendly URLs carries the route as the first query key.
  // MyBB's text archive does the same with thread-12.html.
  const route = /^\?([a-z][a-z0-9_-]*\/[^&=]*|thread-[\d-]+\.html)/i.exec(plain);
  if (route && /(^|\/)index\.php$/.test(pathname)) {
    path = pathname.replace(/index\.php$/, "") + route[1];
    query = new URLSearchParams(plain.slice(route[0].length));
  }
  let decoded: string;
  try { decoded = decodeURIComponent(path); } catch { return []; }
  const hits: OldPathHit[] = [];
  const seen = new Set<string>();
  const tryAll = (parsers: readonly (readonly [string, Parser])[]): void => {
    for (const candidate of withoutPrefixes(decoded)) {
      for (const [source, parser] of parsers) {
        const hit = parser(candidate, query);
        const key = hit ? source + ":" + hit.kind + ":" + hit.id : "";
        if (hit && !seen.has(key)) { seen.add(key); hits.push({ source, ...hit }); }
      }
    }
  };
  tryAll(Object.entries(OLD_PATH_PARSERS));
  tryAll([["xenforo", xenforoRenamed]]);
  return hits;
}

// Addresses the old forum itself sent on to a topic (Discourse permalinks,
// kept from an even older forum) can look like anything, so they are kept
// whole, as a topic's other name.
const MAX_ALIAS_PATH = 190;
const ALIAS_SOURCES = ["discourse", "mybb"] as const; // also MyBB's Google SEO names
function pathAliases(pathname: string, search: string): OldPathHit[] {
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { return []; }
  return withoutPrefixes(decoded).map((path) => path.slice(1).replace(/\/$/, ""))
    .flatMap((path) => (search ? [path + search, path] : [path]))
    // Google SEO can put its addresses in lower case; old links may not be.
    .flatMap((path) => [...new Set([path, path.toLowerCase()])])
    .filter((path) => path !== "" && path.length <= MAX_ALIAS_PATH)
    .flatMap((path) => ALIAS_SOURCES.map((source) => ({ source, kind: "topic" as const, id: "path:" + path })));
}

/** Our own post addresses never end in a slash and XenForo's always do, so
 *  "/posts/99/" is an old link when a finished import knows post 99. */
export const isXenforoPostPath = (pathname: string): boolean => /^\/posts\/\d{1,15}\/$/.test(pathname);

interface Found {
  readonly id: unknown; readonly root_post_id: unknown; readonly author_id: unknown;
  readonly parent_id: unknown; readonly visibility: unknown;
}

// One read: every candidate against finished jobs of its source, best
// candidate first, newest job first. Primary-key lookups on the WITHOUT
// ROWID maps; import_jobs is a handful of rows.
// CROSS JOIN keeps that order: left alone, SQLite reads every post instead, on
// every page that isn't found.
const LOOKUP_SQL =
  "WITH c AS (SELECT CAST(key AS INTEGER) AS n, json_extract(value, '$.source') AS source, " +
  "json_extract(value, '$.kind') AS kind, json_extract(value, '$.id') AS sid FROM json_each(?)), " +
  "hit AS (" +
  "SELECT c.n, j.id AS job, ip.post_id, ip.root_post_id FROM c CROSS JOIN import_jobs j ON j.source = c.source AND j.status = 'done' " +
  "CROSS JOIN import_posts ip ON ip.job_id = j.id AND ip.source_id = c.sid WHERE c.kind = 'post' " +
  "UNION ALL " +
  "SELECT c.n, j.id AS job, it.root_post_id, it.root_post_id FROM c CROSS JOIN import_jobs j ON j.source = c.source AND j.status = 'done' " +
  "CROSS JOIN import_topics it ON it.job_id = j.id AND it.source_topic_id = c.sid WHERE c.kind = 'topic') " +
  "SELECT p.id, hit.root_post_id, p.author_id, p.parent_id, p.visibility FROM hit CROSS JOIN posts p ON p.id = hit.post_id " +
  "ORDER BY hit.n, hit.job DESC LIMIT 1";

/** importRedirectLocation(request, env, url) -> "/posts/<topic>" or
 *  "/posts/<topic>#reply-<id>" (the client's reply anchor,
 *  src/client/reply-anchor.ts), or null for the normal 404. */
export async function importRedirectLocation(request: Request, env: Env, url: URL): Promise<string | null> {
  const rules = parseOldPath(url.pathname, url.search);
  const hits = isXenforoPostPath(url.pathname) ? rules : [...rules, ...pathAliases(url.pathname, url.search)];
  if (hits.length === 0) return null;
  const found = await forumDb(env).prepare(LOOKUP_SQL).bind(JSON.stringify(hits)).first<Found>();
  if (!found) return null;
  const viewer = await readSession(request, env).then((session) => session?.user ?? null, () => null);
  if (!(await canViewPost(env, found, viewer))) return null;
  const id = Number(found.id);
  const root = Number(found.root_post_id);
  return id === root ? "/posts/" + root : "/posts/" + root + "#reply-" + id;
}
