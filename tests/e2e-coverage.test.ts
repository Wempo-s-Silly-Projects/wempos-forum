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

// The browser check's own counter (tests/e2e/coverage.ts): it must never say
// something was touched when it wasn't.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { allWriteSites, callEnd, writeSentFrom, writeSites } from "./e2e/coverage.ts";
import { ROOT } from "./e2e/server.ts";

test("a verb that is sent counts, a verb that is compared or listed doesn't", () => {
  const source = [
    'await api("/api/a", { method: "POST" });',
    'if (method === "POST") return;',
    'const SAFE = ["GET", "DELETE"];',
    'await api(path, on ? { method: "DELETE" } : { method: "PUT" });',
  ].join("\n");
  assert.deepEqual(writeSites("x.js", source).map(({ verb }) => verb), ["POST", "DELETE", "PUT"]);
});

test("callEnd finds the bracket that closes the call it starts in", () => {
  const source = "a(b(1), { c: d() }); e();";
  assert.equal(source.slice(0, callEnd(source, 0) + 1), "a(b(1), { c: d() })");
});

test("a request is traced to the call that names its method, and to nothing else", () => {
  const site = allWriteSites().find(({ file, verb }) => file === "routes/account-nav.js" && verb === "POST");
  assert.ok(site, "the sign-out call");
  const text = readFileSync(join(ROOT, "public", "js", site.file), "utf8");
  const start = text.lastIndexOf("api(", site.offset);
  const before = text.slice(0, start);
  const frame = {
    url: "http://forum.localhost:1/js/routes/account-nav.js",
    lineNumber: before.split("\n").length - 1, columnNumber: start - (before.lastIndexOf("\n") + 1),
  };
  const transport = { url: "http://forum.localhost:1/js/api.js", lineNumber: 0, columnNumber: 0 };
  const stack = { callFrames: [transport], parent: { callFrames: [frame] } };
  assert.equal(writeSentFrom("POST", stack), `write ${site.key}`);
  assert.equal(writeSentFrom("GET", stack), null);
  assert.equal(writeSentFrom("DELETE", stack), null, "another method came from somewhere else");
  assert.equal(writeSentFrom("POST", undefined), null);
});

test("every write call in the client has a name of its own", () => {
  const keys = allWriteSites().map(({ key }) => key);
  assert.ok(keys.length > 200, `${keys.length} write calls found`);
  assert.equal(new Set(keys).size, keys.length);
});
