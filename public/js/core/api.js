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

// Requests to the forum. A failure throws an Error whose message can be shown
// as it is; the answer's other fields (code, banned, expiresAt...) and the
// HTTP status sit on it.
import { takeEarly } from "../early-fetch.js";
import { t } from "./i18n.js";
import { isFile, isQuiet, isWorthACheck, noteWho, noteWrite, readyReply } from "./ready.js";
import { tab } from "./storage.js";

const READS = ["GET", "HEAD", "OPTIONS"];
const RETRY_WAITS_MS = [300, 900];
const BATCH_SIZE = 4;
// Asked for by several parts of the page at the same moment.
const SHARED = ["/api/session", "/api/setup/status", "/api/version"];

// The Anubis check stops a guest it doesn't know (a new network, an old pass).
// Loading the page again lets it check them; once a minute, so never in a loop.
const ANUBIS_ERROR = "captcha required";
const ANUBIS_KEY = "wempo:anubis-reload-at";
const ANUBIS_CHECK = "/.within.website/?redir="; // api/core/anubis.js
const ANUBIS_WAIT_MS = 60_000;

let csrfToken = "";
let writes = 0;
const inFlight = new Map();

export const setCsrfToken = (token) => { csrfToken = typeof token === "string" ? token : ""; };

/** A short mark of this sign-in: the same until you sign in again, and no use to anyone who reads it. */
export async function signInMark() {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`wempos-forum-sign-in:${csrfToken}`)));
  return [...digest.slice(0, 8)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

async function send(path, { method, body, idempotencyKey, signal }) {
  const reading = READS.includes(method);
  const early = method === "GET" ? await takeEarly(path) : null;
  if (early) return early;
  // A form or a file goes as it is; the browser says what it is.
  const asIs = body instanceof FormData || body instanceof Blob;
  return fetch(path, {
    method,
    headers: {
      Accept: "application/json",
      ...(body !== undefined && !asIs ? { "Content-Type": "application/json" } : {}),
      ...(!reading && csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      ...(!reading && idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    credentials: "same-origin",
    signal,
    body: body === undefined || asIs ? body : JSON.stringify(body),
  });
}

// One request for everybody who asks at once. A write in between (signing in,
// say) makes the running answer old news, so the next asker gets their own.
async function sendShared(path, options, asked) {
  const running = inFlight.get(path);
  if (running?.asked === asked) return (await running.reply).clone();
  const entry = { asked, reply: send(path, options) };
  inFlight.set(path, entry);
  try {
    return (await entry.reply).clone();
  } finally {
    if (inFlight.get(path) === entry) inFlight.delete(path);
  }
}

// Reads, and writes that are safe to send twice, get two more tries when the
// network or the server trips. Anything else is sent exactly once.
// asked: how many writes had gone out when somebody wanted to know.
async function sendWithRetries(path, options, asked = writes) {
  const safeTwice = READS.includes(options.method) || options.idempotent || options.idempotencyKey;
  const waits = safeTwice && options.retry !== false ? RETRY_WAITS_MS : [];
  const once = options.method === "GET" && !options.signal && SHARED.includes(path) ? sendShared : send;
  for (let tries = 0; ; tries += 1) {
    const last = tries >= waits.length;
    if (!READS.includes(options.method)) writes += 1;
    try {
      const response = await once(path, options, asked);
      if (last || response.status < 500) return response;
    } catch (error) {
      if (last || options.signal?.aborted) throw error;
    }
    await wait(waits[tries]);
    options.signal?.throwIfAborted();
  }
}

const camelCase = (code) => code.replace(/_([a-z0-9])/g, (_, next) => next.toUpperCase());

/** The reader's own words for a failed answer: by its code, else the server's text. */
export function errorMessage(answer, status) {
  const code = typeof answer?.code === "string" && /^[a-z][a-z0-9_]*$/.test(answer.code) ? answer.code : null;
  if (code) {
    const key = `errors.${camelCase(code)}`;
    const text = t(key);
    if (text !== key) return text;
  }
  return typeof answer?.error === "string" && answer.error ? answer.error : t("api.requestFailed", { status });
}

function reloadForAnubis(path, answer, status) {
  if (status !== 401 || answer?.error !== ANUBIS_ERROR || (isFile() && !isWorthACheck(path))) return;
  const last = tab.get(ANUBIS_KEY);
  if (last !== null && Date.now() - Number(last) < ANUBIS_WAIT_MS) return;
  tab.set(ANUBIS_KEY, String(Date.now()));
  // A browser that can't remember this would load the page again forever.
  if (tab.get(ANUBIS_KEY) === null) return;
  // A ready page is a file, open to everybody: loading it again checks nobody.
  if (isFile()) location.assign(ANUBIS_CHECK + encodeURIComponent(location.href));
  else location.reload();
}

// The rest of the answer (a code, a wait, a case id) comes along on the error.
const OWN_FIELDS = new Set(["error", "message", "status"]);

function failure(answer, status) {
  const details = Object.fromEntries(Object.entries(answer && typeof answer === "object" ? answer : {}).filter(([name]) => !OWN_FIELDS.has(name)));
  return Object.assign(new Error(errorMessage(answer, status)), details, { status });
}

// A guest on a ready page has no session yet; the first thing they send needs one.
async function openSession() {
  const reply = await sendWithRetries("/api/session", { method: "GET" });
  if (!reply.ok) return;
  const { user, csrfToken: token } = await reply.json();
  setCsrfToken(token);
  noteWho(Boolean(user));
}

/** What a ready page brought along, or null. An extra it doesn't have fails right here. */
async function fromReadyPage(path) {
  const reply = await readyReply(path);
  if (reply === false) throw Object.assign(new Error(t("api.requestFailed", { status: 0 })), { code: "not_ready" });
  return reply;
}

/**
 * Asks the forum; answers the JSON (null for "nothing to say").
 *   method, body (an object, FormData or a Blob)
 *   signal          a page passes its own, so a page you left stops asking
 *   idempotent      true: this write may be sent twice
 *   idempotencyKey  the server makes sure it counts once
 *   retry: false    never a second try
 *   as: "blob"      the file itself
 */
export async function api(path, { method = "GET", as, ...options } = {}) {
  const isWrite = !READS.includes(method);
  const asked = writes; // now, not after a look at the ready page
  if (isWrite && isQuiet() && !csrfToken) await openSession();
  const response = (method === "GET" && await fromReadyPage(path)) || await sendWithRetries(path, { ...options, method }, asked);
  options.signal?.throwIfAborted();
  if (as === "blob" && response.ok) return response.blob();
  if (response.status === 204) return null;
  let answer;
  try {
    answer = await response.json();
  } catch {
    options.signal?.throwIfAborted();
    const { status } = response;
    throw Object.assign(new Error(t(response.ok ? "api.invalidResponse" : "api.requestFailed", { status })), { status, isUnreadable: true });
  }
  options.signal?.throwIfAborted();
  if (response.ok && isWrite) noteWrite(path, answer);
  if (response.ok) return answer;
  reloadForAnubis(path, answer, response.status);
  throw failure(answer, response.status);
}

/** Several [path, options] at once, four at a time; answers like Promise.allSettled. */
export async function apiAll(requests) {
  const results = new Array(requests.length);
  let next = 0;
  const work = async () => {
    while (next < requests.length) {
      const index = next;
      next += 1;
      [results[index]] = await Promise.allSettled([api(...requests[index])]);
    }
  };
  await Promise.all(Array.from({ length: BATCH_SIZE }, work));
  return results;
}
