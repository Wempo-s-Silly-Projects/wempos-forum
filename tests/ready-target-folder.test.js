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

// Ready files on a self-hosted forum (deploy/host/ready-folder.js): the same
// contract as on Cloudflare, from a folder, before the forum is asked.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { documentSecurityHeaders, securityHeaders } from "../api/core/http.js";
import { readyFolder } from "../deploy/host/ready-folder.js";
import { startForum } from "../deploy/host/server.js";

const ROOT = join(import.meta.dirname, "..");
const HTML = "text/html; charset=utf-8";
const ONE = "11".repeat(16);
const TWO = "22".repeat(16);
const HOME = "33".repeat(16);
const PIC = "44".repeat(16);
const bodies = new Map([[ONE, "one"], [TWO, "two"], [HOME, "home"], [PIC, "PNG"]].map(([hash, text]) => [hash, new TextEncoder().encode(text)]));
const file = (hash, type = HTML) => ({ hash, size: bodies.get(hash).length, type });
const readBody = async (hash) => bodies.get(hash) ?? null;

function newFolder(t) {
  const parent = mkdtempSync(join(tmpdir(), "ready-folder-"));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  return join(parent, "ready");
}

const ask = (ready, path, init) => ready.answer(new Request("https://forum.example" + path, init));
const textOf = async (ready, path, init) => (await ask(ready, path, init))?.text() ?? null;

test("addresses give their file with the forum's headers, and nothing else does", async (t) => {
  const ready = readyFolder(newFolder(t));
  const files = new Map([["index.html", file(HOME)], ["posts/1.html", file(ONE)], ["/feed.xml", file(TWO, "application/rss+xml")], ["api/avatars/7", file(PIC, "image/png")], ["users/index.html", file(ONE)]]);
  assert.deepEqual(await ready.publish(files, readBody), { missing: [], later: [] });

  const page = await ask(ready, "/posts/1?utm=x", { headers: { Cookie: "a=b" } });
  assert.equal(await page.text(), "one");
  assert.deepEqual(Object.fromEntries(page.headers), {
    ...Object.fromEntries(documentSecurityHeaders()), "cache-control": "no-cache", "content-length": "3", "content-type": HTML, etag: `"${ONE}"`,
  });
  const picture = await ask(ready, "/api/avatars/7?v=2");
  assert.equal(picture.headers.get("Content-Type"), "image/png");
  assert.equal(picture.headers.get("Content-Security-Policy"), securityHeaders().get("Content-Security-Policy"));
  assert.equal(picture.headers.get("Content-Disposition"), 'inline; filename="image"');
  assert.equal(await textOf(ready, "/"), "home");
  assert.equal(await textOf(ready, "/feed.xml"), "two");
  for (const path of ["/?settings", "/?q=words", "/?p=12"]) assert.equal(await textOf(ready, path), null, path);
  assert.equal(await textOf(ready, "/users/index"), "one");

  const head = await ask(ready, "/posts/1", { method: "HEAD" });
  assert.deepEqual([head.status, head.headers.get("Content-Length"), await head.text()], [200, "3", ""]);
  for (const known of [`"${ONE}"`, `W/"${ONE}"`, `"x", "${ONE}"`]) {
    assert.equal((await ask(ready, "/posts/1", { headers: { "If-None-Match": known } })).status, 304, known);
  }
  assert.equal((await ask(ready, "/posts/1", { headers: { "If-None-Match": `"${TWO}"` } })).status, 200);

  for (const path of [
    "/posts/1.html", "/index.html", "/index", "/posts/1/", "/Posts/1", "/posts/2", "/users", "/posts/%", "//posts/1",
    `/${ONE}`, `/ready/${ONE}`, "/../ready/" + ONE, "/%2e%2e%2f%2e%2e%2fetc%2fpasswd", "/posts/..%2f..%2fetc%2fpasswd", "/posts/1%00", "/__proto__",
  ]) assert.equal(await ask(ready, path), null, path);
  assert.equal(await ask(ready, "/posts/1", { method: "POST", body: "hi" }), null);
  for (const Accept of ["text/markdown", "application/activity+json", 'application/ld+json; profile="x"']) {
    assert.equal(await ask(ready, "/posts/1", { headers: { Accept } }), null, Accept);
  }
});

test("the admin panel's host has no ready files", async (t) => {
  const ready = readyFolder(newFolder(t), "https://admin.forum.example");
  await ready.publish(new Map([["index.html", file(HOME)]]), readBody);
  assert.equal(await ready.answer(new Request("http://admin.forum.example/")), null);
  assert.equal(await textOf(ready, "/"), "home");
});

test("what is taken away is gone at once, from the disk too, even while it is being read", async (t) => {
  const folder = newFolder(t);
  const ready = readyFolder(folder);
  await ready.publish(new Map([["posts/1.html", file(ONE)], ["posts/2.html", file(TWO)]]), readBody);
  const reading = ask(ready, "/posts/1");
  await ready.publish(new Map([["posts/2.html", file(TWO)]]), async () => assert.fail("nothing new was needed"));
  assert.equal(await reading, null);
  assert.equal(await ask(ready, "/posts/1"), null);
  assert.equal(await textOf(ready, "/posts/2"), "two");
  assert.deepEqual(readdirSync(folder), [TWO]);
  await ready.publish(new Map(), readBody);
  assert.deepEqual(readdirSync(folder), []);
});

test("a body nobody has leaves its pages out; a broken set changes nothing", async (t) => {
  const folder = newFolder(t);
  const ready = readyFolder(folder);
  const missing = { hash: "55".repeat(16), size: 3, type: HTML };
  const cut = { ...file(TWO), size: 99 };
  assert.deepEqual(await ready.publish(new Map([["a.html", missing], ["b.html", missing], ["c.html", cut], ["d.html", file(ONE)]]), readBody), { missing: [missing.hash, TWO], later: [] });
  assert.deepEqual([await textOf(ready, "/a"), await textOf(ready, "/c"), await textOf(ready, "/d")], [null, null, "one"]);
  for (const hash of ["../../etc/passwd", "", ONE.toUpperCase().replace("1", "F"), ONE + "\n"]) {
    await assert.rejects(ready.publish(new Map([["d.html", { hash, size: 1, type: HTML }]]), readBody), /not the hash/, hash);
  }
  await assert.rejects(ready.publish(new Map([["d.html", file(TWO)]]), async () => { throw new Error("no luck"); }), /no luck/);
  await assert.rejects(ready.publish(new Map(), readBody, { check: () => false }), /out of date/);
  assert.equal(await textOf(ready, "/d"), "one");
});

test("the newest set wins, whichever is done first", async (t) => {
  const ready = readyFolder(newFolder(t));
  await ready.publish(new Map([["posts/1.html", file(ONE)]]), readBody);
  let finish;
  const slow = ready.publish(new Map([["posts/1.html", file(ONE)], ["posts/2.html", file(TWO)]]), () => new Promise((done) => { finish = () => done(bodies.get(TWO)); }));
  await ready.publish(new Map(), readBody);
  finish();
  await assert.rejects(slow, /newer set/);
  assert.equal(await ask(ready, "/posts/1"), null);
  assert.equal(await ask(ready, "/posts/2"), null);
});

test("a restart begins without files", async (t) => {
  const folder = newFolder(t);
  await readyFolder(folder).publish(new Map([["posts/1.html", file(ONE)]]), readBody);
  assert.equal(await ask(readyFolder(folder), "/posts/1"), null);
  assert.deepEqual(readdirSync(folder), []);
});

test("the self-hosted server answers with ready files before the forum, and leaves the rest to it", async (t) => {
  const data = join(newFolder(t), "..", "data");
  mkdirSync(data);
  writeFileSync(join(data, "forum.env"), "CAPTCHA=off\nPORT=0\nFLOOD_BURST=5\nFLOOD_PER_MINUTE=1\n");
  writeFileSync(join(data, "secrets.env"), "PASSWORD_PEPPER=made-up-for-this-test-only\n");
  const before = { FORUM_DATA: process.env.FORUM_DATA, PORT: process.env.PORT };
  Object.assign(process.env, { FORUM_DATA: data, PORT: "0" });
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const forum = await startForum(ROOT);
  t.after(() => forum.close());
  await forum.readyTarget.publish(new Map([["rules.html", file(ONE)]]), readBody);
  for (let i = 0; i < 20; i += 1) {
    const page = await fetch(forum.url + "/rules");
    assert.deepEqual([page.status, await page.text()], [200, "one"], "they don't count against the visitor's budget");
  }
  // fetch() tidies the path itself, so this goes out as written.
  const raw = await new Promise((done, failed) => {
    const { hostname, port } = new URL(forum.url);
    httpRequest({ hostname, port, path: "/../data/secrets.env" }, (answer) => {
      let text = "";
      answer.on("data", (chunk) => { text += chunk; }).on("end", () => done(text));
    }).on("error", failed).end();
  });
  assert.doesNotMatch(raw, /PEPPER/);
  assert.notEqual((await fetch(forum.url + "/rules", { method: "POST", body: "x" })).headers.get("ETag"), `"${ONE}"`);
  await forum.readyTarget.publish(new Map(), readBody);
  const own = await fetch(forum.url + "/rules");
  assert.equal(own.status, 200);
  assert.match(await own.text(), /<!doctype html>/i);
});
