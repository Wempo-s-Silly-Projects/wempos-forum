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

// A tiny client for a NodeBB forum's public read API, for the import cron
// tick. It reads only what a logged-out guest can read: no token is ever
// sent, so a category guests can't open is never read (it becomes a
// 'private_place' MissingItem in scan.ts).
//
// Routes used (NodeBB read API, every page has a JSON twin under /api):
//   GET /api/config                         siteTitle, topicsPerPage, postsPerPage
//   GET /api/categories                     categories, subcategories nested in `children`
//   GET /api/category/{cid}/{slug}?page=N   one category page: topics, pagination, privileges
//   GET /api/topic/{tid}/{slug}?page=N      one topic page: posts (HTML `content`), pagination
// Sources (read 2026-12-26):
//   https://docs.nodebb.org/api/read/
//   https://github.com/NodeBB/NodeBB/blob/master/public/openapi/read.yaml
//   https://github.com/NodeBB/NodeBB/blob/master/public/openapi/read/categories.yaml
//   https://github.com/NodeBB/NodeBB/blob/master/public/openapi/read/category/category_id.yaml
//   https://github.com/NodeBB/NodeBB/blob/master/public/openapi/read/topic/topic_id.yaml
//   https://github.com/NodeBB/NodeBB/blob/master/public/openapi/components/schemas/PostObject.yaml
// Not used: the Write API's GET /api/v3/posts/{pid}/raw (write/posts/pid/raw.yaml)
// gives the markdown source, but costs one request per post; with 40
// requests a tick that's far too slow, so post HTML is converted instead.
//
// Free plan limits (50 subrequests per invocation) mean every tick gets a
// fresh client with a request budget (default 40). When it's spent the
// client throws BudgetSpent and the reader saves its cursor.
// A 429 with a short Retry-After is slept through and tried once more; a
// long one ends the tick with 'rate_limited'. 401/403/404 are never retried.

import { readCapped } from '../jobs-drain.ts';

export const DEFAULT_REQUEST_CAP = 40;
/** Biggest answer read: a page of 20 long posts is well under 1 MB. */
export const MAX_ANSWER_BYTES = 1_500_000;
/** Longest rate-limit wait slept inside one tick. */
export const DEFAULT_MAX_WAIT_MS = 2000;
const MS_PER_SECOND = 1000;

export type NodebbErrorCode =
  | 'bad_address'      // the forum address isn't a plain https:// address
  | 'not_allowed'      // 401/403: guests can't read this
  | 'not_found'        // 404: gone (or not a NodeBB forum)
  | 'rate_limited'     // 429 with a long wait: try next tick
  | 'forum_down'       // 5xx or network failure
  | 'moved'            // it sends us to another site
  | 'too_big'          // an answer longer than any real page
  | 'not_nodebb'       // the answer wasn't JSON (a login page, a proxy page...)
  | 'invalid_request'; // any other 4xx: a bug on our side, never retried

export class NodebbError extends Error {
  readonly code: NodebbErrorCode;
  readonly status: number;
  readonly retryAfterMs: number;
  /** The path that failed (never a full URL with secrets: there are none). */
  readonly path: string;

  constructor(code: NodebbErrorCode, status: number, path: string, retryAfterMs = 0) {
    super(`nodebb ${code} (${status}) on ${path}`);
    this.name = 'NodebbError';
    this.code = code;
    this.status = status;
    this.path = path;
    this.retryAfterMs = retryAfterMs;
  }
}

/** This tick's request budget is used up. Not an error: save and stop. */
export class BudgetSpent extends Error {
  constructor() {
    super('nodebb request budget for this tick is spent');
    this.name = 'BudgetSpent';
  }
}

export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export interface NodebbClientOptions {
  /** The old forum's address, e.g. https://forum.example.com or .../community. */
  baseUrl: string;
  fetchImpl: FetchImpl;
  /** Our forum's address, put in the User-Agent so the old host knows who asks. */
  forumUrl: string;
  requestCap?: number;
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Normalise the owner's forum address: https only, no login, query or
 *  fragment, no trailing slash. Throws NodebbError('bad_address'). */
export function normaliseBaseUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new NodebbError('bad_address', 0, '');
  }
  const host = u.hostname;
  const plainHost = host.includes('.') && !/^[\d.]+$/.test(host) && !host.startsWith('[');
  if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || !plainHost || host === 'localhost') {
    throw new NodebbError('bad_address', 0, '');
  }
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

function statusCode(status: number): NodebbErrorCode {
  if (status === 401 || status === 403) return 'not_allowed';
  if (status === 404) return 'not_found';
  if (status >= 500) return 'forum_down';
  return 'invalid_request';
}

function sameSite(location: string | null, from: string): string | null {
  if (location === null) return null;
  try {
    const to = new URL(location, from);
    return to.origin === new URL(from).origin ? to.toString() : null;
  } catch {
    return null;
  }
}

function retryAfterMs(res: Response): number {
  const value = res.headers.get('retry-after');
  if (value === null) return MS_PER_SECOND;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * MS_PER_SECOND);
  const at = Date.parse(value);
  return Number.isNaN(at) ? MS_PER_SECOND : Math.max(0, at - Date.now());
}

export class NodebbClient {
  readonly baseUrl: string;
  private readonly fetchImpl: FetchImpl;
  private readonly userAgent: string;
  private readonly cap: number;
  private readonly maxWaitMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private used = 0;

  constructor(options: NodebbClientOptions) {
    this.baseUrl = normaliseBaseUrl(options.baseUrl);
    this.fetchImpl = options.fetchImpl;
    this.userAgent = `WemposForumImporter/1 (+${options.forumUrl}; community import, owner-approved)`;
    this.cap = options.requestCap ?? DEFAULT_REQUEST_CAP;
    this.maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
    this.sleep = options.sleep ?? realSleep;
  }

  get requestsUsed(): number {
    return this.used;
  }

  get requestsLeft(): number {
    return Math.max(0, this.cap - this.used);
  }

  /** GET an /api path (starting with "/api/") and return the parsed JSON. */
  async get(path: string, query: Record<string, string> = {}): Promise<unknown> {
    const qs = new URLSearchParams(query).toString();
    const url = `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;
    const first = await this.send(url, path);
    if (first !== null) return first;
    const second = await this.send(url, path);
    if (second !== null) return second;
    throw new NodebbError('rate_limited', 429, path, this.maxWaitMs);
  }

  /** One request. Returns null after sleeping off a short 429. A redirect is
   *  followed once, and only within the same site: the owner said yes for
   *  this address, not for wherever it might point. */
  private async send(url: string, path: string, hop = 0): Promise<unknown> {
    if (this.used >= this.cap) throw new BudgetSpent();
    this.used += 1;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'GET',
        redirect: 'manual',
        headers: { Accept: 'application/json', 'User-Agent': this.userAgent },
      });
    } catch {
      throw new NodebbError('forum_down', 0, path);
    }
    if (res.status === 429) {
      const wait = retryAfterMs(res);
      if (wait > this.maxWaitMs) throw new NodebbError('rate_limited', 429, path, wait);
      await this.sleep(wait);
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const next = sameSite(res.headers.get('location'), url);
      if (next === null || hop > 0) throw new NodebbError('moved', res.status, path);
      return this.send(next, path, hop + 1);
    }
    if (!res.ok) throw new NodebbError(statusCode(res.status), res.status, path);
    const type = res.headers.get('content-type') ?? '';
    if (!type.toLowerCase().includes('json')) throw new NodebbError('not_nodebb', res.status, path);
    let bytes: Uint8Array | null;
    try {
      bytes = await readCapped(res, MAX_ANSWER_BYTES);
    } catch {
      throw new NodebbError('forum_down', res.status, path);
    }
    if (bytes === null || bytes.length > MAX_ANSWER_BYTES) throw new NodebbError('too_big', res.status, path);
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new NodebbError('not_nodebb', res.status, path);
    }
  }
}
