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

// What the two sources the timer reads by itself (Discord and NodeBB) share:
// a careful GET client, and reading page by page until the work or this
// minute's requests run out.
//
// A Worker run on the free plan may make 50 requests, so a tick counts them
// all: `tick.requests` = { used, cap }. When they are spent, the client throws
// RequestsSpent, the cursor is saved, and the next minute carries on. A short
// "slow down" (429) is slept through and asked once more; a long one ends the
// tick. No other refusal is tried again.
export const LONGEST_WAIT_MS = 2000;
const MS_PER_SECOND = 1000;
const AGAIN = Symbol("ask again");

/** The source said no. `path` never holds a token. */
export class SourceError extends Error {
  constructor(source, code, status, path) {
    super(`${source} ${code} (${status}) on ${path}`);
    this.name = "SourceError";
    this.code = code;
    this.status = status;
    this.path = path;
  }
}

/** Not an error: this tick has asked enough. */
export class RequestsSpent extends Error {
  constructor() {
    super("no requests left this tick");
    this.name = "RequestsSpent";
  }
}

/** "2.5" seconds -> 2500 ms, or null when it isn't a number of seconds. */
export function secondsToMs(value) {
  const seconds = value === null ? NaN : Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * MS_PER_SECOND) : null;
}

/**
 * A source gives: name, base address, headers, redirect, downCode (nobody
 * answered), waitFor(response) in ms, and read(response, path, client,
 * { url, hop }).
 */
export class SourceClient {
  constructor(tick, source, maxRequests = tick.requests.cap) {
    this.tick = tick;
    this.source = source;
    this.left = maxRequests;
    this.waitFirst = 0;
  }

  error(code, status, path) {
    return new SourceError(this.source.name, code, status, path);
  }

  /** The JSON at `path`. */
  async get(path, query = {}) {
    const search = new URLSearchParams(query).toString();
    const url = this.source.base + path + (search && "?" + search);
    for (let tries = 0; tries < 2; tries += 1) {
      const answer = await this.ask(url, path);
      if (answer !== AGAIN) return answer;
    }
    throw this.error("rate_limited", 429, path);
  }

  async ask(url, path, hop = 0) {
    const { tick, source } = this;
    if (this.left <= 0 || tick.stopped || tick.requests.used >= tick.requests.cap) throw new RequestsSpent();
    await this.wait(this.waitFirst, path);
    this.waitFirst = 0;
    this.left -= 1;
    tick.requests.used += 1;
    let response;
    try {
      response = await tick.fetch(url, { method: "GET", redirect: source.redirect ?? "follow", headers: source.headers });
    } catch {
      throw this.error(source.downCode, 0, path);
    }
    if (response.status === 429) {
      await this.wait(await source.waitFor(response), path);
      return AGAIN;
    }
    return source.read(response, path, this, { url, hop });
  }

  async wait(ms, path) {
    if (ms > LONGEST_WAIT_MS) throw this.error("rate_limited", 429, path);
    if (ms > 0) await this.tick.sleep(ms);
  }
}

/**
 * Runs `step(cursor)` until the cursor is done or the requests are spent.
 * Answers { cursor, error }: the last good cursor, and what went wrong, if
 * anything. A page is only passed once `step` came back.
 */
export async function readPages(start, step) {
  let cursor = start;
  try {
    while (!cursor.done) cursor = await step(cursor);
  } catch (error) {
    if (!(error instanceof RequestsSpent)) return { cursor, error };
  }
  return { cursor };
}

export const MISSING_REASONS = Object.freeze([
  "file_not_image", "image_too_big", "image_fetch_failed", "over_size_budget", "sticker", "custom_emoji_reaction",
  "embed", "poll", "voice_or_call", "system_message", "empty_message", "opted_out", "private_place",
  "reply_target_missing", "unsupported",
]);

export const listOf = (value) => (Array.isArray(value) ? value : []);

/** Counts `by` more of `reason` on a scan. */
export function countMissing(scan, reason, by = 1) {
  scan.missing[reason] = (scan.missing[reason] ?? 0) + by;
}

/** Something the scan already knows won't come: listed once, when the import starts. */
export function listMissing(scan, item) {
  scan.plan.placeMissing.push(item);
  countMissing(scan, item.reason);
}

export const NOTHING_YET = Object.freeze({ posts: 0, imageBytes: 0, images: 0 });

/** What the owner's page shows after a scan. */
export function summarise(source, { plan, stats, authors, missing }) {
  const places = plan.places.map(({ sourceId, name }) => ({ sourceId, name, ...(stats[sourceId] ?? NOTHING_YET) }));
  const total = (field) => places.reduce((sum, place) => sum + place[field], 0);
  return {
    source, communityName: plan.communityName, places, members: authors.length,
    posts: total("posts"), images: total("images"), imageBytes: total("imageBytes"),
    missing: { ...Object.fromEntries(MISSING_REASONS.map((reason) => [reason, 0])), ...missing },
  };
}

export const emptyBatch = () => ({ places: [], members: [], posts: [], missing: [] });
