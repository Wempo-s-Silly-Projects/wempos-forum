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

// Edge-served static files skip the Worker (run_worker_first exclusions keep
// them off the free plan's daily request cap), so public/_headers has to carry
// the same security headers the Worker adds everywhere else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { securityHeaders } from "../api/core/http-base.ts";

const HEADERS_FILE = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
const WRANGLER = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");

function parseHeaders(text: string) {
  const rules = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = new Map();
      rules.set(line.trim(), current);
      continue;
    }
    const at = line.indexOf(":");
    if (!current) throw new Error("_headers: header line before any path: " + line);
    current.set(line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim());
  }
  return rules;
}

test("public/_headers gives edge-served assets the Worker's security headers", () => {
  const all = parseHeaders(HEADERS_FILE).get("/*");
  assert.ok(all, "a /* rule exists");
  for (const [name, value] of securityHeaders()) {
    if (name === "content-security-policy") continue;
    assert.equal(all.get(name), value, name + " matches securityHeaders()");
  }
  assert.equal(all.has("content-security-policy"), false, "the CSP stays Worker-only");
});

test("only files that don't belong to one deploy may skip the check for a newer copy", () => {
  const rules = parseHeaders(HEADERS_FILE);
  for (const path of ["/fonts/*", "/icons/*", "/img/*"]) {
    assert.match(rules.get(path)?.get("cache-control") ?? "", /max-age=86400, stale-while-revalidate=/, path);
  }
  for (const [path, headers] of rules) {
    if (/^\/(?:js|locales|\*|.*\.css)/.test(path)) assert.equal(headers.has("cache-control"), false, path);
  }
});

test("static bundles stay off the Worker so they don't count against the daily cap", () => {
  const routes = WRANGLER.match(/run_worker_first\s*=\s*\[([^\]]+)\]/s)?.[1] || "";
  assert.ok(routes, "run_worker_first is a route list, not true");
  for (const path of ["/js/*", "/locales/*", "/icons/*", "/img/*", "/fonts/*", "/styles.css", "/fun.css", "/responsive.css"]) {
    assert.ok(routes.includes('"!' + path + '"'), path + " is served at the edge");
  }
});
