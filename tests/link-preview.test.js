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

// "Show link preview": where it may go, what it reads, and what it keeps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchPreview, isPublicAddress, previewAddress, readPageDetails } from "../api/link-preview.js";
import { BANNED, NOW, forum } from "./helpers/forum.js";

const PUBLIC = "93.184.216.34";
const page = (body, type = "text/html; charset=utf-8") => () => new Response(body, { headers: { "Content-Type": type } });
const moved = (to) => () => new Response(null, { status: 302, headers: { Location: to } });

/** A pretend internet: { hosts: { name: [addresses] }, pages: { url: () => Response } }. `asked` lists the pages fetched. */
function internet({ hosts = {}, pages = {} }) {
  const asked = [];
  const fetcher = async (address) => {
    const url = new URL(address);
    if (url.hostname !== "cloudflare-dns.com") {
      asked.push(address);
      return pages[address]();
    }
    const wanted = url.searchParams.get("type") === "A" ? 1 : 28;
    const found = (hosts[url.searchParams.get("name")] ?? []).filter((ip) => ip.includes(":") === (wanted === 28));
    return Response.json({ Status: 0, Answer: found.map((data) => ({ type: wanted, data })) });
  };
  return { asked, look: (address) => fetchPreview(previewAddress(address), fetcher), fetcher };
}

test("only public addresses count as public", () => {
  for (const ip of [PUBLIC, "2606:2800:220:1:248:1893:25c8:1946"]) assert.equal(isPublicAddress(ip), true, ip);
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fc00::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "", "x"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
});

test("only plain https addresses are looked at", () => {
  assert.equal(previewAddress("https://example.com/a?b#c").href, "https://example.com/a?b");
  for (const bad of [null, "", "x", "http://example.com", "ftp://example.com", "https://me:pw@example.com", "https://example.com:8443", "https://example.com/" + "a".repeat(2048)]) {
    assert.equal(previewAddress(bad), null, String(bad));
  }
});

test("a page's details come back, after its redirects", async () => {
  const { asked, look } = internet({
    hosts: { "a.test": [PUBLIC], "b.test": [PUBLIC] },
    pages: { "https://a.test/": moved("https://b.test/x"), "https://b.test/x": moved("/y"), "https://b.test/y": page("<title>hello</title>") },
  });
  assert.deepEqual(await look("https://a.test/"), { title: "hello", description: "", siteName: "" });
  assert.equal(asked.length, 3);
});

test("a Worker's own fetch is called on its own, or it refuses", async () => {
  const { fetcher } = internet({ hosts: { "a.test": [PUBLIC] }, pages: { "https://a.test/": page("<title>hello</title>") } });
  const strict = function strict(...sent) {
    if (this !== undefined) throw new TypeError("Illegal invocation");
    return fetcher(...sent);
  };
  assert.ok(await fetchPreview(previewAddress("https://a.test/"), strict));
});

test("nothing private is ever asked, not even after a redirect", async () => {
  const hosts = { "a.test": [PUBLIC], "in.test": ["10.0.0.1"], "both.test": [PUBLIC, "::1"], "none.test": [] };
  const refused = async (address, pages = {}) => {
    const net = internet({ hosts, pages });
    assert.equal(await net.look(address), null, address);
    return net.asked;
  };
  for (const address of ["https://in.test/", "https://both.test/", "https://none.test/", "https://127.0.0.1/", "https://[::1]/", "https://2130706433/"]) {
    assert.deepEqual(await refused(address), [], address);
  }
  for (const to of ["https://in.test/", "https://169.254.169.254/latest", "http://a.test/", "https://a.test:8443/", "file:///etc/passwd"]) {
    assert.deepEqual(await refused("https://a.test/", { "https://a.test/": moved(to) }), ["https://a.test/"], to);
  }
  assert.equal((await refused("https://a.test/", { "https://a.test/": moved("/") })).length, 4, "three redirects and no more");
});

test("only the start of an HTML page is read", async () => {
  const look = (answer) => internet({ hosts: { "a.test": [PUBLIC] }, pages: { "https://a.test/": answer } }).look("https://a.test/");
  assert.equal(await look(page("<title>x</title>", "application/json")), null);
  assert.equal(await look(() => new Response("<title>x</title>", { status: 404, headers: { "Content-Type": "text/html" } })), null);
  assert.equal(await look(page("no title")), null);
  assert.equal(await look(page(" ".repeat(512 * 1024) + "<title>x</title>")), null);
  assert.equal(await look(() => { throw new Error("down"); }), null);
});

test("titles and descriptions are cleaned up", () => {
  assert.deepEqual(readPageDetails(`<title>no</title><META content='a &amp; b &#x1F600; &constructor;' property="og:title">
    <meta property=og:title content=second><meta name="description" content="one\n  two\u0007"><meta property="og:site_name" content="Site">`),
  { title: "a & b 😀 &constructor;", description: "one two", siteName: "Site" });
  assert.equal(readPageDetails(`<title lang="en">${"é".repeat(300)}</title>`).title.length, 200);
  assert.deepEqual(readPageDetails(""), { title: "", description: "", siteName: "" });
});

test("a page made to be slow to read isn't", () => {
  const size = 512 * 1024;
  const started = performance.now();
  for (const piece of ["<meta", "<meta a", "<title", "<title>", "&a", "a=\"", "<meta " + "a".repeat(4000), "<meta " + "a='".repeat(1300) + ">"]) {
    readPageDetails(piece.repeat(Math.ceil(size / piece.length)));
  }
  assert.ok(performance.now() - started < 3000);
});

test("members get a preview, which is kept for a day; a failure for an hour", async () => {
  const { env, run, guest, ann, admin } = await forum();
  const { asked, fetcher } = internet({ hosts: { "a.test": [PUBLIC] }, pages: { "https://a.test/": page("<title>hello</title>") } });
  env.LINK_PREVIEW_FETCH = fetcher;
  const look = (asker, address) => asker("link-preview?url=" + encodeURIComponent(address));
  assert.equal((await look(guest, "https://a.test/")).status, 401);
  const found = { ok: true, preview: { url: "https://a.test/", host: "a.test", title: "hello", description: "", siteName: "" } };
  assert.deepEqual((await look(ann, "https://a.test/#part")).body, found);
  assert.deepEqual((await look(admin, "https://a.test/")).body, found);
  assert.equal(asked.length, 1);
  run("UPDATE link_previews SET fetched_at = ?", NOW - 24 * 60 * 60);
  await look(ann, "https://a.test/");
  assert.equal(asked.length, 2);

  for (const address of ["https://nowhere.test/", "https://nowhere.test/", "http://a.test/"]) {
    assert.deepEqual((await look(ann, address)).body, { ok: false });
  }
  assert.equal(run("SELECT COUNT(*) AS n FROM link_previews WHERE ok = 0")[0].n, 1);
  assert.equal((await ann("link-preview", "POST", {})).status, 405);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) SELECT 3, reason, created_by, created_at FROM bans WHERE user_id = ?", BANNED);
  assert.equal((await look(ann, "https://a.test/")).status, 403);
});
