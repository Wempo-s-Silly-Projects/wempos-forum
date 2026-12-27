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

// Reading a NodeBB forum over its public API, as a visitor who isn't signed in.
// Every page there has a JSON twin under /api. No login is ever sent, so what
// guests can't open is never read. (docs.nodebb.org/api/read, 2026-12-26)
//
// A redirect is followed once, and only inside the same site: the owner agreed
// to this address, not to wherever it may point.
import { readCapped } from "../drain.js";
import { SourceClient, secondsToMs } from "../source.js";

const MAX_ANSWER_BYTES = 1_500_000; // a page of 20 long posts is well under 1 MB
const CODES = { 401: "not_allowed", 403: "not_allowed", 404: "not_found" };
const codeFor = (status) => CODES[status] ?? (status >= 500 ? "forum_down" : "invalid_request");

/** The owner's address, tidied: https, a real domain, no login. Or null. */
export function forumAddress(typed) {
  const url = URL.parse(typed.trim());
  if (!url || url.protocol !== "https:" || url.username || url.password) return null;
  const isDomain = url.hostname.includes(".") && !/^[\d.]+$/.test(url.hostname) && !url.hostname.startsWith("[");
  return isDomain ? url.origin + url.pathname.replace(/\/+$/, "") : null;
}

/** Seconds, or a date. */
function waitFor(response) {
  const asked = response.headers.get("retry-after");
  const until = Date.parse(asked ?? "");
  return secondsToMs(asked) ?? (Number.isNaN(until) ? 1000 : Math.max(0, until - Date.now()));
}

function nextAddress(response, url) {
  const next = URL.parse(response.headers.get("location") ?? "", url);
  return response.headers.has("location") && next?.origin === new URL(url).origin ? next.href : null;
}

async function read(response, path, client, { url, hop }) {
  const refuse = (code) => client.error(code, response.status, path);
  if (response.status >= 300 && response.status < 400) {
    const next = hop ? null : nextAddress(response, url);
    if (!next) throw refuse("moved");
    return client.ask(next, path, hop + 1);
  }
  if (!response.ok) throw refuse(codeFor(response.status));
  if (!response.headers.get("content-type")?.toLowerCase().includes("json")) throw refuse("not_nodebb");
  const bytes = await readCapped(response, MAX_ANSWER_BYTES).catch(() => { throw refuse("forum_down"); });
  if (bytes.length > MAX_ANSWER_BYTES) throw refuse("too_big");
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw refuse("not_nodebb");
  }
}

export function nodebbClient(tick, pages) {
  const base = forumAddress(tick.job.settings.oldSiteUrl);
  if (!base) throw new Error("the old forum's address is no good");
  return new SourceClient(tick, {
    name: "nodebb", base, redirect: "manual", downCode: "forum_down", waitFor, read,
    headers: { Accept: "application/json", "User-Agent": `WemposForumImporter/1 (+${tick.forumUrl}; community import, owner-approved)` },
  }, Math.min(pages, tick.requests.cap));
}

/** What the old forum's no does to the job: wait a minute, or wait for the owner. */
export const effectOfRefusal = ({ code }) => (code === "rate_limited" || code === "forum_down"
  ? { error: "forum_slow" } : { error: "forum_refused", status: "paused" });
