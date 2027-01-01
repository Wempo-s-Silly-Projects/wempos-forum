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

// The start-up answers. Every page asks for the same few things as it opens
// (who's signed in, is the forum set up, its emoji, ...). Instead of a request
// each, the page brings the answers along in <script id="boot-data">, as
// { "/api/...": { s: status, t: content type, b: body } }. early-fetch.js gives
// each one out once, to the first read of that address; anything that isn't
// there is fetched like before.
//
// The answers come from the Worker's own front door, so the bot check, the
// sign-in wall and the rest apply to them too. The page is made fresh for every
// request and never cached: nobody gets another member's answers.
import { shareSessionLookup } from "./core/auth.js";
import { robotUserAgent } from "./core/crawler-budget.js";
import { passMark } from "./ready/mark.js";

// The answers go right before this tag, so they're there when it runs. Pages
// without it (offline, maintenance) get none.
export const ANCHOR = '<script src="/js/boot-loader.js"></script>';
const NOT_PASSED_ON = Object.freeze(["If-None-Match", "If-Modified-Since", "Range", "Sec-Fetch-User", "Upgrade-Insecure-Requests"]);
// So that no "</script" or "<!--" can end the block early.
const ESCAPED = /[<>&\u2028\u2029]/g;
const escapeCharacter = (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0");

// Robots don't run the page, so their answers would be wasted database reads.
const wantsAnswers = (request, html) => request.method === "GET" && html.includes(ANCHOR) && !robotUserAgent(request);

function readRequest(request, path) {
  const headers = new Headers(request.headers);
  for (const name of NOT_PASSED_ON) headers.delete(name);
  // What the page's own fetch() would send.
  for (const [name, value] of [["Accept", "application/json"], ["Sec-Fetch-Site", "same-origin"], ["Sec-Fetch-Mode", "cors"], ["Sec-Fetch-Dest", "empty"]]) {
    headers.set(name, value);
  }
  const read = passMark(request, new Request(new URL(path, request.url), { headers, ...(request.cf ? { cf: request.cf } : {}) }));
  shareSessionLookup(request, read);
  return read;
}

/** What the page would still ask for once it knows who is looking at which post. */
function laterPaths(session, post) {
  const user = session?.user;
  const paths = [];
  if (post && !post.parent) {
    paths.push(`/api/posts/${post.id}/tags`);
    const mayTag = user && (["owner", "admin"].includes(user.role) || post.author?.id === user.id);
    if (mayTag) paths.push("/api/tags");
  }
  if (user) paths.push("/api/me/cases");
  else if (session) paths.push("/api/presence");
  return paths;
}

/**
 * `html` with the answers in it, the cookies those answers wanted to set, and
 * the data of the ones that went well (null when the page gets none).
 * `answer(request)` asks this Worker. `readsOf(user)` lists what this page asks
 * for besides what every page does; it's asked once without a member and, when
 * there is one, once with. `warmUp()` runs first, for what every answer needs.
 */
export async function withBootAnswers(html, request, page, answer, readsOf = () => [], warmUp = async () => {}) {
  if (!wantsAnswers(request, html)) return { html, cookies: [], answers: null };
  await warmUp();
  const entries = {};
  const answers = {};
  const cookies = [];
  // Keeps one answer for the page; gives back its data when it went well.
  const ask = async (path) => {
    try {
      const reply = await answer(readRequest(request, path));
      cookies.push(...reply.headers.getSetCookie());
      const type = reply.headers.get("Content-Type") ?? "";
      // Something broke here: the app asks for it again by itself.
      if (reply.status >= 500 || !type.includes("json")) {
        await reply.body?.cancel();
        return null;
      }
      const body = await reply.text();
      entries[path] = { s: reply.status, t: type, b: body };
      if (reply.status !== 200) return null;
      answers[path] = JSON.parse(body);
      return answers[path];
    } catch (error) {
      console.error("a start-up answer is missing:", error instanceof Error ? error.name : "unknown");
      return null;
    }
  };
  const ownReads = readsOf(null);
  // A batch counts as one query, so a feed (about 10) fits into the 50 a request may make.
  const [session] = await Promise.all(["/api/session", "/api/setup/status", "/api/version", "/api/emoji", ...ownReads].map(ask));
  const memberReads = session?.user ? readsOf(session.user).filter((path) => !ownReads.includes(path)) : [];
  const post = page.name === "post" ? answers[`/api/posts/${page.id}`] : null;
  await Promise.all([...memberReads, ...laterPaths(session, post)].map(ask));
  const data = JSON.stringify(entries).replace(ESCAPED, escapeCharacter);
  return { html: html.replace(ANCHOR, () => `<script type="application/json" id="boot-data">${data}</script>${ANCHOR}`), cookies, answers };
}
