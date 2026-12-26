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

// A fake NodeBB forum ("Waffle Guild", made up: no real community data)
// for the NodeBB importer tests. It serves the read API the way NodeBB
// does for a logged-out guest: /api/config, /api/categories (subcategories
// nested in children), /api/category/{cid}/{slug}?page=N and
// /api/topic/{tid}/{slug}?page=N with pagination.pageCount. It lives under
// a sub-path (/community) like a NodeBB installed with a relative path.
import type { NbCategory, NbPost, NbTopic } from '../../../api/import/nodebb/types.ts';

export const BASE = 'https://waffles.example.invalid/community';
const T0 = 1767225600000; // 2026-01-01T00:00:00Z
const MIN = 60_000;

export interface FakeTopic extends NbTopic { posts: NbPost[] }

export interface Fixture {
  config: { siteTitle: string; topicsPerPage: number; postsPerPage: number };
  categories: NbCategory[];
  /** cid -> topics, newest first like NodeBB lists them. */
  topics: Record<number, FakeTopic[]>;
  /** cids whose page answers 403 to guests. */
  forbidden: number[];
  /** cids whose page loads but whose privileges deny topics:read. */
  noRead: number[];
}

const user = (uid: number, username: string, displayname = username) => ({ uid, username, displayname, userslug: username.toLowerCase() });
const SYRUP = user(1, 'syrup', 'Maple Syrup');
const BUTTER = user(2, 'butter');
const JAM = user(3, 'jam', 'Jammy');
const GUEST = { uid: 0, username: '[[global:guest]]', displayname: '[[global:guest]]' };

function post(pid: number, tid: number, u: { uid: number }, minutes: number, content: string, extra: Partial<NbPost> = {}): NbPost {
  return { pid, tid, uid: u.uid, user: u, content, timestamp: T0 + minutes * MIN, edited: 0, deleted: 0, upvotes: 0, toPid: null, ...extra };
}

function topic(tid: number, cid: number, title: string, slug: string, posts: NbPost[], extra: Partial<NbTopic> = {}): FakeTopic {
  const first = posts[0];
  return { tid, cid, title, slug: `${tid}/${slug}`, mainPid: first?.pid ?? 0, postcount: posts.length, uid: first?.uid ?? 0, deleted: 0, pinned: 0, posts, ...extra };
}

export function loadFixture(): Fixture {
  return {
    config: { siteTitle: 'Waffle Guild', topicsPerPage: 2, postsPerPage: 2 },
    categories: [
      { cid: 1, name: 'Announcements', slug: '1/announcements', children: [{ cid: 5, name: 'Old News Archive', slug: '5/old-news-archive', parentCid: 1, children: [] }] },
      { cid: 2, name: 'General', slug: '2/general', children: [] },
      { cid: 3, name: 'Mods Only', slug: '3/mods-only', children: [] },
      { cid: 4, name: 'Wiki', slug: '4/wiki', link: 'https://wiki.example.invalid', children: [] },
      { cid: 6, name: 'Staff Notes', slug: '6/staff-notes', children: [] },
    ],
    topics: {
      1: [topic(20, 1, 'Guild is open!', 'guild-is-open', [post(200, 20, SYRUP, 1, '<p>We are <strong>open</strong>.</p>')], { pinned: 1 })],
      2: [
        topic(13, 2, 'Lost first post', 'lost-first-post', [
          post(130, 13, JAM, 50, '', { deleted: 1 }),
          post(131, 13, BUTTER, 51, '<p>first one got deleted</p>'),
          post(132, 13, GUEST, 52, '<p>hi from a guest</p>'),
        ]),
        topic(12, 2, 'Spam', 'spam', [post(120, 12, JAM, 40, '<p>buy</p>')], { deleted: 1 }),
        topic(11, 2, 'Best syrup?', 'best-syrup', [
          post(110, 11, BUTTER, 20, '<p>Which syrup is best?</p>'),
          post(111, 11, SYRUP, 21, '<p dir="auto"><a class="plugin-mentions-user plugin-mentions-a" href="/community/uid/2">@butter</a> said in <a href="/community/post/110">Best syrup?</a>:</p>\n<blockquote>\n<p dir="auto">Which syrup is best?</p>\n</blockquote>\n<p dir="auto">Maple, obviously.</p>', { toPid: 110, upvotes: 3 }),
          post(112, 11, JAM, 22, '<p>Look: <img src="/community/assets/uploads/files/1767-jar.png" alt="jar" class="img-fluid"></p>', { edited: T0 + 30 * MIN }),
          post(113, 11, BUTTER, 23, '<p><img src="https://pics.example.invalid/far.gif" alt="far away"></p>'),
          post(114, 11, SYRUP, 24, '<p></p>'),
        ]),
        topic(10, 2, 'Welcome thread', 'welcome-thread', [
          post(100, 10, SYRUP, 10, '<p>Say hi <img src="/community/assets/plugins/nodebb-plugin-emoji/emoji/android/1f44b.png?v=1" class="not-responsive emoji" alt="\u{1F44B}"></p>'),
          post(101, 10, BUTTER, 11, '<p>hi!</p>'),
          post(102, 10, JAM, 12, '<ul><li>hello</li><li>there</li></ul>', { toPid: 101 }),
        ], { pinned: 1 }),
      ],
      5: [topic(30, 5, 'Pancake era', 'pancake-era', [
        post(300, 30, SYRUP, 2, '<pre><code class="language-js">let x = 1 &lt; 2;</code></pre>'),
        post(301, 30, JAM, 3, '<p><a href="https://example.invalid/a">old link</a></p>'),
      ])],
      6: [topic(60, 6, 'Secret', 'secret', [post(600, 60, SYRUP, 5, '<p>shh</p>')])],
      3: [topic(70, 3, 'Mod chat', 'mod-chat', [post(700, 70, SYRUP, 6, '<p>mods</p>')])],
    },
    forbidden: [3],
    noRead: [6],
  };
}

export interface Canned { status: number; body?: unknown; headers?: Record<string, string> }

export interface FakeNodebb {
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  /** Every path requested (below the base), with its query string. */
  calls: string[];
  lastHeaders: Record<string, string>;
  /** Responses served before the real ones, first in first out. */
  queue: Canned[];
  /** Repeat the main post at the top of every later page (older NodeBB). */
  repeatMainPost: boolean;
  /** tids that answer 404 (deleted after the scan). */
  gone: Set<number>;
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
}

function pages(total: number, per: number): number {
  return Math.max(1, Math.ceil(total / per));
}

function pageOf<T>(list: readonly T[], page: number, per: number): T[] {
  return list.slice((page - 1) * per, page * per);
}

function stripPosts(t: FakeTopic): NbTopic {
  const meta: NbTopic & { posts?: NbPost[] } = { ...t };
  delete meta.posts;
  return meta;
}

function allTopics(fx: Fixture): FakeTopic[] {
  return Object.values(fx.topics).flat();
}

function categoryPage(fx: Fixture, cid: number, page: number): Response {
  if (fx.forbidden.includes(cid)) return json(403, { status: { code: 'forbidden' } });
  const list = fx.topics[cid] ?? [];
  const pinned = list.filter((t) => t.pinned);
  const rest = list.filter((t) => !t.pinned);
  const ordered = [...pinned, ...rest];
  const per = fx.config.topicsPerPage;
  const canRead = !fx.noRead.includes(cid);
  return json(200, {
    cid,
    topics: canRead ? pageOf(ordered, page, per).map(stripPosts) : [],
    pagination: { currentPage: page, pageCount: pages(ordered.length, per) },
    privileges: { read: canRead, 'topics:read': canRead, cid: String(cid) },
  });
}

function topicPage(fx: Fixture, fake: FakeNodebb, tid: number, page: number): Response {
  const t = allTopics(fx).find((x) => x.tid === tid);
  if (!t || fake.gone.has(tid)) return json(404, { status: { code: 'not-found' } });
  if (fx.forbidden.includes(t.cid ?? 0) || fx.noRead.includes(t.cid ?? 0)) return json(403, {});
  const per = fx.config.postsPerPage;
  const slice = pageOf(t.posts, page, per);
  const main = t.posts[0];
  const posts = page > 1 && fake.repeatMainPost && main ? [main, ...slice] : slice;
  return json(200, { ...stripPosts(t), posts, pagination: { currentPage: page, pageCount: pages(t.posts.length, per) } });
}

function route(fx: Fixture, fake: FakeNodebb, path: string, q: URLSearchParams): Response {
  const page = Number(q.get('page') ?? '1');
  if (path === '/api/config') return json(200, fx.config);
  if (path === '/api/categories') return json(200, { categories: fx.categories });
  const cat = /^\/api\/category\/(\d+)(?:\/[^/]+)?$/.exec(path);
  if (cat) return categoryPage(fx, Number(cat[1]), page);
  const top = /^\/api\/topic\/(\d+)(?:\/[^/]+)?$/.exec(path);
  if (top) return topicPage(fx, fake, Number(top[1]), page);
  return new Response('<html>not found</html>', { status: 404, headers: { 'content-type': 'text/html' } });
}

export function fakeNodebb(fx: Fixture): FakeNodebb {
  const prefix = new URL(BASE).pathname;
  const fake: FakeNodebb = {
    calls: [],
    lastHeaders: {},
    queue: [],
    repeatMainPost: false,
    gone: new Set(),
    fetchImpl: async (url, init) => {
      const u = new URL(url);
      const path = u.pathname.startsWith(prefix) ? u.pathname.slice(prefix.length) : u.pathname;
      fake.calls.push(path + u.search);
      fake.lastHeaders = { ...(init.headers as Record<string, string>) };
      const canned = fake.queue.shift();
      if (canned) return json(canned.status, canned.body ?? {}, canned.headers ?? {});
      return route(fx, fake, path, u.searchParams);
    },
  };
  return fake;
}

/** Every pid in a topic guests can read, for the "counted once" check. */
export function readablePids(fx: Fixture): string[] {
  const blocked = new Set([...fx.forbidden, ...fx.noRead]);
  return allTopics(fx).filter((t) => !blocked.has(t.cid ?? 0) && !t.deleted).flatMap((t) => t.posts.map((p) => String(p.pid)));
}
