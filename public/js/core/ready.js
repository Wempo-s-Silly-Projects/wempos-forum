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

// Ready pages: one file per address, the same for every guest, that costs the
// server nothing. While a guest reads those, nothing here
// asks the Worker. js/theme-preload.js looked at the page this visit began on
// and wrote what it found on <html>:
//   data-ready       guest, member or ask (nobody knows yet); not there on an
//                    ordinary page, and then none of this does anything
//   data-ready-use   own, again (the browser may have shown an old copy) or no
//                    (the page was made for another address)
import { device } from "./storage.js";

const MARK = "wf.member";
/** Answers every guest shares, so a guest has them on every page. */
const SAME_FOR_GUESTS = ["/api/session", "/api/setup/status", "/api/emoji"];
const CAN_BE_READY = /^\/(?:(?:c|posts|tag|users)\/[^/]+|tags|search|rules|about|terms|privacy|copyright)?$/;
// What a page may still ask for: somebody pressed a button for it, or it's a
// picture, and those are files too. Anything else a ready page doesn't have is
// an extra it goes without.
const ALLOWED = [
  /^\/api\/posts\?(?:.*&)?before=/,
  /^\/api\/posts\/\d+\/(?:replies|edits)(?:\?|$)/,
  /^\/api\/tags\/[^/]+\/posts\?before=/,
  /^\/api\/(?:user-card|avatars|attachments|emoji\/i|fediverse\/remote-posts)\//,
  /^\/api\/search(?:\/full)?\?/,
];
const REPLIES = /^\/api\/posts\/\d+\/replies(?:\?|$)/;

const found = globalThis.document?.documentElement.dataset ?? {};
const hasReadyPages = Boolean(found.ready);
// The words an advert or a share button adds to an address mean nothing here.
const ownSearch = found.readyUse === "no" ? "" : globalThis.location?.search ?? "";

let who = found.ready;
let own = null; // the page this visit began on, until it's used
let shell = new Map();
let page = null;
let hasMissed = false;
let isFallback = false;
const incomplete = new Set();

const readablePath = (path) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

/** What a ready page holds, or null when it isn't one. */
function read(document) {
  const meta = (name) => document.querySelector(`meta[name="${name}"]`)?.content ?? "";
  if (!meta("ready")) return null;
  try {
    const answers = new Map(Object.entries(JSON.parse(document.getElementById("boot-data")?.textContent ?? "")));
    return { path: readablePath(meta("ready-path")), madeAt: meta("ready"), build: meta("app-build"), more: meta("ready-more"), answers };
  } catch {
    return null;
  }
}

async function fetchPage(path, signal) {
  // Whoever answers can keep it short when there's no ready file.
  const reply = await fetch(path, { headers: { Accept: "text/html", "X-Ready-Only": "1" }, cache: "no-cache", credentials: "omit", signal });
  const text = await reply.text();
  const made = reply.ok ? read(new DOMParser().parseFromString(text, "text/html")) : null;
  return made?.path === readablePath(path) ? made : null;
}

// The search page finds the words in its address by itself: one file for all of them.
const canBeReady = () => CAN_BE_READY.test(location.pathname) && (location.pathname === "/search" || [ownSearch, ""].includes(location.search));

/** The ready page for the address on screen, or null. */
async function find(signal) {
  const path = location.pathname;
  const first = own;
  own = null;
  if (!canBeReady() || incomplete.has(path)) return null;
  if (first?.path === readablePath(path) && found.readyUse === "own") return first;
  return fetchPage(path, signal).catch(() => null);
}

const isGuest = () => who === "guest" && device.get(MARK) !== "1";

let opening = Promise.resolve();
function open(signal) {
  page = null;
  opening = find(signal).then((next) => {
    if (signal?.aborted) return;
    page = next;
    hasMissed = !next && canBeReady();
    if (next) shell = next.answers;
  });
  return opening;
}

if (hasReadyPages) {
  own = read(document);
  shell = own?.answers ?? shell;
}
let first = hasReadyPages && isGuest() ? open() : null;

/** True while nobody but a guest reads, on a forum with ready pages: no live connection, no list of who's here, no reports. */
export const isQuiet = () => hasReadyPages && (isFallback || isGuest());
/** Whether this read is answered without the Worker. */
export const hasReady = (path) => Boolean(page?.answers.has(path) || (!page && isQuiet() && !hasMissed && SAME_FOR_GUESTS.includes(path) && shell.has(path)));

/** Before a page is drawn. False: the forum moved on to another build, so the page is loading again. */
export async function openReady(signal) {
  isFallback = false;
  if (!hasReadyPages) return true;
  const started = first;
  first = null;
  if (isGuest()) await (started ?? open(signal));
  else page = null;
  const build = document.querySelector('meta[name="app-build"]')?.content ?? "";
  if (signal.aborted || !page || page.build === build) return true;
  location.reload();
  return false;
}

/** The Worker said who's looking (true: a member). Every tab goes by it. */
export function noteWho(isMember) {
  device.set(MARK, isMember ? "1" : "0");
  who = isMember ? "member" : "guest";
  if (isMember) own = null;
}

/** After a sign-in or sign-up the next page asks who's looking. */
export function noteWrite(path, answer) {
  if (!path.startsWith("/api/auth/") && path !== "/api/setup") return;
  if (answer?.user) noteWho(true);
  else {
    device.set(MARK, "?");
    who = "ask";
  }
}

/** The Worker wouldn't say who's looking: true when there's a public page to read meanwhile. */
export async function fallBack(signal) {
  if (!hasReadyPages) return false;
  await open(signal);
  isFallback = page !== null;
  return isFallback;
}
/** A page every guest gets, while nobody could check who's looking. */
export const isStandIn = () => isFallback;
/** Whether a member is looking at one. */
export const standsInForMember = () => isFallback && device.get(MARK) === "1";

/** Whether loading this page again only brings the same file, and never reaches the Worker. */
export const isFile = () => hasReadyPages && canBeReady();
/** Whether this read is worth stopping for a check: not when it's only to find out who a likely guest is. */
export const isWorthACheck = (path) => path !== "/api/session" || device.get(MARK) === "1";

/** The page lacks something it can't do without: from now on this address is asked for the ordinary way. */
export function setAside() {
  incomplete.add(location.pathname);
}

/** The browser brought a page back as it was left: whether it's worth drawing again. */
export async function isOutdated() {
  if (!hasReadyPages) return false;
  if (!page || !isQuiet()) return true;
  const now = await find();
  return now?.madeAt !== page.madeAt;
}

// The other pages of replies, fetched when somebody wants one.
async function readMore(from) {
  from.rest ??= fetch(from.more, { headers: { Accept: "application/json" }, credentials: "omit" })
    .then((reply) => (reply.ok ? reply.json() : {})).then((answers) => new Map(Object.entries(answers))).catch(() => {
      from.rest = null; // next time again
      return new Map();
    });
  return from.rest;
}

async function answerTo(path) {
  if (!page) {
    if (!isQuiet() || hasMissed) return null;
    // Which build is live: the front page says so too.
    if (path === "/api/version") return (await fetchPage("/").catch(() => null))?.answers.get(path) ?? null;
    return SAME_FOR_GUESTS.includes(path) ? shell.get(path) ?? null : null;
  }
  const from = page;
  return from.answers.get(path) ?? (from.more && REPLIES.test(path) ? (await readMore(from)).get(path) : null)
    ?? (ALLOWED.some((shape) => shape.test(path)) ? null : false);
}

/** The answer to a read: a Response, null when the Worker is the one to ask, or false when the page goes without. */
export async function readyReply(path) {
  if (!hasReadyPages || !path.startsWith("/api/")) return null;
  await opening;
  const answer = await answerTo(path);
  return answer ? new Response(answer.b, { status: answer.s, headers: { "Content-Type": answer.t || "application/json" } }) : answer;
}
