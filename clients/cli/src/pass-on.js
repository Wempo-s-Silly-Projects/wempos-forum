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


// Passing a post on: quoting it in a reply, and links for other sites. The
// same as the website's (public/js/write/quotes.js and public/js/read/share.js).
import { maskSpoilers, maskedExcerpt } from "./markdown-core.js";
import { Oops } from "./oops.js";

const LONGEST = 120;
const TITLE_CHARS = 100;
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/** "> @name: what they said", to go on top of a reply. Spoilers stay covered. */
export function quoteLine(post, part) {
  const said = oneLine(maskSpoilers(post.body));
  const wanted = part === undefined ? said : oneLine(part);
  if (!wanted || !said.includes(wanted)) throw new Oops("that part isn't in the post. type it just like it's there.");
  return `> @${post.author?.username ?? "somebody"}: ${wanted.length > LONGEST ? `${wanted.slice(0, LONGEST)}…` : wanted}\n`;
}

/** The page of `site` to share a post on. `host` is somebody's Mastodon server. */
export function sharePage(to, post, url, host) {
  if (post.parent || post.visibility !== "public" || post.publicLevel > 0) throw new Oops("not everyone can see that one, so it can't be shared. for just the link, leave the site out.");
  if (to === "mastodon" && !HOST.test(host ?? "")) throw new Oops("which mastodon server are you on? add it like: --host mastodon.social");
  const title = maskedExcerpt(maskSpoilers(post.body).split("\n").map((line) => line.trim()).find(Boolean) ?? "", TITLE_CHARS);
  const text = title ? `${title} ${url}` : url;
  const [page, query] = {
    x: ["https://x.com/intent/tweet", { text: title, url }], bluesky: ["https://bsky.app/intent/compose", { text }],
    reddit: ["https://www.reddit.com/submit", { url, title }], mastodon: [`https://${host}/share`, { text }],
  }[to];
  return `${page}?${new URLSearchParams(query)}`;
}
