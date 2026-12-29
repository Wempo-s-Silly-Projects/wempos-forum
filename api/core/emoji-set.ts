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

// /emoji.css: which colour emoji font the forum uses. The EMOJI_SET var picks
// it, so self-hosters can swap the art without touching code:
//   twemoji (default)   Twemoji (graphics CC-BY 4.0, credited in the footer)
//   system              no web font; every reader sees their device's emoji
// Every set's stylesheet names its family "Forum Emoji", which is the first
// entry of the font stacks in styles.css.

export const EMOJI_SETS: Readonly<Record<string, string | null>> = Object.freeze({
  twemoji: "/fonts/twemoji/twemoji.css",
  system: null,
});

export function emojiSetFor(env: { readonly EMOJI_SET?: unknown } | null | undefined): string {
  const wanted = String(env?.EMOJI_SET ?? "").trim().toLowerCase();
  return Object.hasOwn(EMOJI_SETS, wanted) ? wanted : "twemoji";
}

const CSS_HEADERS = {
  "Content-Type": "text/css; charset=utf-8",
  // Short: the var can change on a redeploy, the font files themselves are
  // cached for long under /fonts/.
  "Cache-Control": "public, max-age=3600",
};

export async function handleEmojiStylesheet(
  request: Request,
  env: { readonly EMOJI_SET?: unknown; readonly ASSETS?: Fetcher } | null | undefined,
  pathname: string,
): Promise<Response | null> {
  if (pathname !== "/emoji.css") return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed\n", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const source = EMOJI_SETS[emojiSetFor(env)];
  if (!source || !env?.ASSETS) {
    return new Response("/* EMOJI_SET=system: the reader's own emoji font. */\n", { headers: CSS_HEADERS });
  }
  const asset = await env.ASSETS.fetch(new Request(new URL(source, request.url), { method: "GET" }));
  if (!asset.ok) {
    console.error(`emoji stylesheet ${source} missing (${asset.status}); falling back to system emoji`);
    return new Response("/* emoji font missing: the reader's own emoji font. */\n", { headers: CSS_HEADERS });
  }
  return new Response(request.method === "HEAD" ? null : asset.body, { headers: CSS_HEADERS });
}
