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

// /emoji.css: the font the forum draws its emoji with. EMOJI_SET picks it:
//   twemoji   Twemoji (the default; graphics CC-BY 4.0, credited in the footer)
//   system    no web font, so everyone sees their own device's emoji
// Every set names its font family "Forum Emoji", the first one in styles.css.

const SETS = { twemoji: "/fonts/twemoji/twemoji.css", system: null };
// Short: a redeploy can change the set. The fonts themselves are kept for long.
const HEADERS = { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=3600" };

/** The address of the chosen set's stylesheet, or null for the reader's own emoji. */
export function emojiStylesheet(env) {
  const wanted = String(env?.EMOJI_SET ?? "").trim().toLowerCase();
  return SETS[Object.hasOwn(SETS, wanted) ? wanted : "twemoji"];
}

export async function serveEmojiStylesheet(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed\n", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const source = emojiStylesheet(env);
  if (!source || !env.ASSETS) return new Response("/* EMOJI_SET=system: the reader's own emoji font. */\n", { headers: HEADERS });
  const file = await env.ASSETS.fetch(new Request(new URL(source, request.url)));
  if (!file.ok) {
    console.error(`emoji stylesheet ${source} missing (${file.status}); falling back to system emoji`);
    return new Response("/* emoji font missing: the reader's own emoji font. */\n", { headers: HEADERS });
  }
  return new Response(request.method === "HEAD" ? null : file.body, { headers: HEADERS });
}
