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

// A tiny Discord REST client for the import cron tick.
//
// The owner's own bot token comes in; nothing here ever logs or returns it.
// Free plan limits (50 subrequests, 10 ms CPU per invocation) mean every
// tick gets a fresh client with a request budget (default 40). When the
// budget is spent the client throws BudgetSpent and the reader saves its
// cursor; the next tick carries on.
//
// Rate limits (https://docs.discord.com/developers/topics/rate-limits):
// a 429 carries Retry-After / retry_after. A short wait is slept through and
// the request tried once more; a long one ends the tick with 'rate_limited'
// so the cron simply tries again later. 401/403/other 4xx are never retried
// (10,000 invalid requests in 10 minutes bans the IP).

export const DISCORD_API = 'https://discord.com/api/v10';
export const DEFAULT_REQUEST_CAP = 40;
/** Longest rate-limit wait slept inside one tick. */
export const DEFAULT_MAX_WAIT_MS = 2000;
const MS_PER_SECOND = 1000;

export type DiscordErrorCode =
  | 'bad_token'          // 401: the token is wrong or was reset
  | 'missing_permission' // 403: the bot can't read something it needs
  | 'rate_limited'       // 429 with a long wait: try next tick
  | 'discord_down'       // 5xx or network failure
  | 'not_found'          // 404: the channel went away mid-import
  | 'invalid_request';   // any other 4xx: a bug on our side, never retried

export class DiscordError extends Error {
  readonly code: DiscordErrorCode;
  readonly status: number;
  /** For 'rate_limited': how long Discord asked us to wait. */
  readonly retryAfterMs: number;
  /** The API path that failed (no token, no query secrets). */
  readonly path: string;

  constructor(code: DiscordErrorCode, status: number, path: string, retryAfterMs = 0) {
    super(`discord ${code} (${status}) on ${path}`);
    this.name = 'DiscordError';
    this.code = code;
    this.status = status;
    this.path = path;
    this.retryAfterMs = retryAfterMs;
  }
}

/** This tick's request budget is used up. Not an error: save and stop. */
export class BudgetSpent extends Error {
  constructor() {
    super('discord request budget for this tick is spent');
    this.name = 'BudgetSpent';
  }
}

export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export interface DiscordClientOptions {
  token: string;
  fetchImpl: FetchImpl;
  /** The forum's own address, for the User-Agent Discord requires. */
  forumUrl: string;
  requestCap?: number;
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function statusCode(status: number): DiscordErrorCode {
  if (status === 401) return 'bad_token';
  if (status === 403) return 'missing_permission';
  if (status === 404) return 'not_found';
  if (status >= 500) return 'discord_down';
  return 'invalid_request';
}

/** Seconds -> ms from a header value; NaN-safe. */
function headerMs(value: string | null): number | null {
  if (value === null) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * MS_PER_SECOND) : null;
}

async function retryAfterMs(res: Response): Promise<number> {
  try {
    const body = await res.json<{ retry_after?: unknown }>();
    if (typeof body.retry_after === 'number' && body.retry_after >= 0) {
      return Math.ceil(body.retry_after * MS_PER_SECOND);
    }
  } catch {
    // Body wasn't JSON: fall back to the headers below.
  }
  return headerMs(res.headers.get('retry-after')) ?? headerMs(res.headers.get('x-ratelimit-reset-after')) ?? MS_PER_SECOND;
}

export class DiscordClient {
  private readonly token: string;
  private readonly fetchImpl: FetchImpl;
  private readonly userAgent: string;
  private readonly cap: number;
  private readonly maxWaitMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private used = 0;
  /** Bucket said "0 left": wait this long before the next call. */
  private waitBeforeNextMs = 0;

  constructor(options: DiscordClientOptions) {
    this.token = options.token;
    this.fetchImpl = options.fetchImpl;
    this.userAgent = `DiscordBot (${options.forumUrl}, 1)`;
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

  /** GET a path (starting with "/") and return the parsed JSON. */
  async get(path: string, query: Record<string, string> = {}): Promise<unknown> {
    const qs = new URLSearchParams(query).toString();
    const url = `${DISCORD_API}${path}${qs ? `?${qs}` : ''}`;
    const first = await this.send(url, path);
    if (first !== null) return first;
    // A short 429 was slept through: one more try, then give up for the tick.
    const second = await this.send(url, path);
    if (second !== null) return second;
    throw new DiscordError('rate_limited', 429, path, this.maxWaitMs);
  }

  /** One request. Returns null after sleeping off a short 429. */
  private async send(url: string, path: string): Promise<unknown> {
    if (this.used >= this.cap) throw new BudgetSpent();
    await this.waitIfAsked(path);
    this.used += 1;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: `Bot ${this.token}`, 'User-Agent': this.userAgent },
      });
    } catch {
      throw new DiscordError('discord_down', 0, path);
    }
    if (res.status === 429) {
      const wait = await retryAfterMs(res);
      if (wait > this.maxWaitMs) throw new DiscordError('rate_limited', 429, path, wait);
      await this.sleep(wait);
      return null;
    }
    if (!res.ok) throw new DiscordError(statusCode(res.status), res.status, path);
    this.noteBucket(res);
    try {
      return await res.json();
    } catch {
      throw new DiscordError('discord_down', res.status, path);
    }
  }

  private noteBucket(res: Response): void {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const resetMs = headerMs(res.headers.get('x-ratelimit-reset-after'));
    this.waitBeforeNextMs = remaining === '0' && resetMs !== null ? resetMs : 0;
  }

  private async waitIfAsked(path: string): Promise<void> {
    if (this.waitBeforeNextMs <= 0) return;
    const wait = this.waitBeforeNextMs;
    this.waitBeforeNextMs = 0;
    if (wait > this.maxWaitMs) throw new DiscordError('rate_limited', 429, path, wait);
    await this.sleep(wait);
  }
}
