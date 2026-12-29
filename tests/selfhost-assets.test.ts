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

// deploy/host/assets.ts: serving public/ the way Workers Static Assets does.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeAssets, servedDirectly } from "../deploy/host/assets.ts";

const dir = mkdtempSync(join(tmpdir(), "forum-assets-"));
const root = join(dir, "public");
mkdirSync(join(root, "docs"), { recursive: true });
mkdirSync(join(root, "js"));
writeFileSync(join(dir, "secret.txt"), "TOP-SECRET");
writeFileSync(join(root, "index.html"), "SHELL");
writeFileSync(join(root, "about.html"), "ABOUT");
writeFileSync(join(root, "docs", "index.html"), "DOCS");
writeFileSync(join(root, "js", "app.js"), "APP");
writeFileSync(join(root, "_headers"), "# rules\n/*\n  X-Test: yes\n/js/*\n  X-Only-Js: nope\n");
after(() => rmSync(dir, { recursive: true, force: true }));

const assets = makeAssets(root);
const get = (path: string, init?: RequestInit): Promise<Response> => assets.fetch(new Request("http://forum.test" + path, init));

test("serves the exact file with its type and the /* headers", async () => {
  const response = await get("/js/app.js");
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "APP");
  assert.equal(response.headers.get("Content-Type"), "text/javascript; charset=utf-8");
  assert.equal(response.headers.get("Content-Length"), "3");
  assert.equal(response.headers.get("X-Test"), "yes");
  assert.equal(response.headers.get("X-Only-Js"), null);
});

test("falls back to name.html and name/index.html", async () => {
  assert.equal(await (await get("/about")).text(), "ABOUT");
  assert.equal(await (await get("/docs")).text(), "DOCS");
  assert.equal(await (await get("/docs/")).text(), "DOCS");
});

test("page navigations get the app shell, missing files get 404", async () => {
  const page = await get("/t/123/some-thread");
  assert.equal(page.status, 200);
  assert.equal(await page.text(), "SHELL");
  for (const path of ["/js/missing.js", "/nothing.png"]) assert.equal((await get(path)).status, 404, path);
});

test("path traversal and NUL bytes never reach outside public/", async () => {
  const paths = [
    "/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/%2e%2e%2fsecret.txt", "/js/..%2f..%2fsecret.txt",
    "/..%5csecret.txt", "/%252e%252e%252fsecret.txt", "/secret.txt%00.js", "/js/app.js%00", "/%zz",
  ];
  for (const path of paths) {
    const response = await get(path);
    const body = await response.text();
    assert.ok(!body.includes("TOP-SECRET"), path);
    assert.ok(body !== "APP", path);
  }
});

test("_headers is never served", async () => {
  for (const path of ["/_headers", "/%5Fheaders", "/js/..%2f_headers"]) {
    assert.ok(!(await (await get(path)).text()).includes("X-Test"), path);
  }
});

test("a matching ETag gets 304, and HEAD has no body", async () => {
  const etag = (await get("/about.html")).headers.get("ETag") ?? "";
  assert.match(etag, /^"[0-9a-f]+-[0-9a-f]+"$/);
  const cached = await get("/about.html", { headers: { "If-None-Match": etag } });
  assert.equal(cached.status, 304);
  assert.equal(await cached.text(), "");
  assert.equal((await get("/about.html", { headers: { "If-None-Match": '"old"' } })).status, 200);
  const head = await get("/about.html", { method: "HEAD" });
  assert.equal(head.headers.get("Content-Length"), "5");
  assert.equal(await head.text(), "");
});

test("only static paths skip the worker", () => {
  for (const path of ["/js/app.js", "/styles.css", "/favicon.ico", "/og-image.png"]) assert.ok(servedDirectly(path), path);
  for (const path of ["/", "/api/version", "/admin", "/about"]) assert.ok(!servedDirectly(path), path);
});
