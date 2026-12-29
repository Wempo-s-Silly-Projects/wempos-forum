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

/* global Request, Response, URL */
// A pretend internet: a handful of made-up sites for the features that go
// out and look something up (link previews). Everything else stays offline.
const PAGES = {
  "news.example.test": '<html><head><title>plain title</title><meta property="og:title" content="Big &amp; tasty &#x1F36A; news"><meta property="og:description" content="  all   the\nsnacks "><meta property="og:site_name" content="Snack Times"></head></html>',
  "plain.example.test": "<html><head><title>just a title</title><meta name=description content='plain words'></head></html>",
  "untitled.example.test": "<html><body>no title here</body></html>",
  "long.example.test": `<html><head>${"<!-- filler -->".repeat(9000)}<title>too far down</title></head></html>`,
  "wordy.example.test": `<html><head><title>${"many words ".repeat(80)}</title><meta name="twitter:description" content="${"even more words ".repeat(80)}"></head></html>`,
};
const REDIRECTS = {
  "moved.example.test": "https://news.example.test/moved",
  "loop.example.test": "https://loop.example.test/again",
  "sneaky.example.test": "https://inside.example.test/secrets",
  "downgrade.example.test": "http://news.example.test/",
};
const PUBLIC_ADDRESS = "93.184.215.14";
const PRIVATE = { "inside.example.test": "10.0.0.7", "local.example.test": "127.0.0.1" };
export const PREVIEW_HOSTS = [...Object.keys(PAGES), ...Object.keys(REDIRECTS), ...Object.keys(PRIVATE), "teapot.example.test", "picture.example.test", "nowhere.example.test"];

function addressOf(host) {
  if (PRIVATE[host]) return PRIVATE[host];
  return PREVIEW_HOSTS.includes(host) && host !== "nowhere.example.test" ? PUBLIC_ADDRESS : null;
}

// Answers a request to one of the made-up sites, or null for any other.
export function pretendWeb(input) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const name = url.searchParams.get("name");
  if (url.pathname.endsWith("/dns-query") && name) {
    const address = addressOf(name);
    const wanted = url.searchParams.get("type") === "A";
    return Response.json({ Status: address ? 0 : 3, Answer: address && wanted ? [{ name, type: 1, TTL: 60, data: address }] : [] });
  }
  const host = url.hostname;
  if (REDIRECTS[host]) return new Response(null, { status: 302, headers: { Location: REDIRECTS[host] } });
  if (PAGES[host]) return new Response(PAGES[host], { headers: { "Content-Type": "text/html; charset=utf-8" } });
  if (host === "teapot.example.test") return new Response("<title>teapot</title>", { status: 418, headers: { "Content-Type": "text/html" } });
  if (host === "picture.example.test") return new Response("<title>not a page</title>", { headers: { "Content-Type": "image/png" } });
  if (host === "inside.example.test" || host === "local.example.test") return new Response("<title>secrets</title>", { headers: { "Content-Type": "text/html" } });
  return null;
}
