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

// The parts of scripts/crowd.js that decide what counts as a call to the
// forum's Worker. The whole run is `node scripts/crowd.js`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { crowd, freeIn, linksIn, reaches, routesIn } from "../scripts/crowd.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const RULES = { routes: routesIn(read("../ready/wrangler.toml")), free: freeIn(read("../wrangler.toml")) };

test("which Worker an address reaches comes from the route patterns", () => {
  const expected = {
    "/": "files", "/posts/12": "files", "/posts/12?page=2": "files", "/feed.xml": "files", "/api/avatars/3?v=1": "files", "/api/emoji/i/party?v=1": "files", "/api/gifs/wave?v=1": "files",
    "/?utm_source=x": "forum", "/Posts/12": "forum", "//posts/12": "forum", "/robots.txt": "files", "/api/session": "forum",
    "/js/app.js": "free", "/icons/icon-192.png?x=1": "free",
  };
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map((address) => [address, reaches(address, RULES)])), expected);
});

test("the link follower reads pages, feeds and the sitemap, and stays on the forum", () => {
  const page = '<!-- <a href="/no"> --><a href="/posts/1#reply">a</a><img src="/api/avatars/2?v=a&amp;b=1"><a href="https://elsewhere.example/x">b</a><script src="/js/a.js">"<a href="/not-this">"</script>';
  assert.deepEqual([...linksIn(page, "/")], ["/posts/1", "/api/avatars/2?v=a&b=1", "/js/a.js"]);
  assert.deepEqual([...linksIn("<url><loc>https://wempos-forum.com/c/help</loc></url>", "/sitemap.xml")], ["/c/help"]);
});

test("the crowd is the same every time, and says why a request has no file", () => {
  const addresses = ["/", "/posts/1", "/posts/2", "/c/general", "/users/Ann", "/feed.xml", "/sitemap.xml", "/api/avatars/1", "/ready/more/1.json", "/tags", "/tag/art"];
  const options = { requests: 5000, missing: 2, everyLink: [...addresses, "/login"], addresses, etags: new Map(addresses.map((address) => [address, '"x"'])), rules: RULES };
  const all = [...crowd(options)];
  assert.deepEqual(all, [...crowd(options)]);
  const share = (why) => all.filter((one) => one.why === why).length / all.length;
  assert.ok(Math.abs(share("never existed") - 0.02) < 0.01);
  for (const { path, why } of all) {
    if (path === "/login") assert.equal(why, "linked on a page, but has no file");
    if (path.startsWith("/?")) assert.equal(why, "/ with a ?query");
    if (why === "has a file") assert.equal(reaches(path, RULES), "files", path);
  }
});
