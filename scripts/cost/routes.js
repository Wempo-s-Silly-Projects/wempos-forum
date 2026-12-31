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

// Every address the Worker could answer a GET on, for the route budget
// (route-budget.js, tests/route-budget.test.js), so a new one can't slip past:
//   - API routes: every "/api/..." text under api/, plus every pattern the
//     Worker tries on an address nothing answers. Which of them answer a GET
//     is found by asking.
//   - Pages: what public/js/shared/routes.js can call a page.
//   - Documents and feeds: api/discovery.js, api/feeds.js, /mcp and /a2a.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SKILL_PATH } from "../../api/agent-docs.js";
import { MCP_SETUP_PATH, pageAt } from "../../public/js/shared/routes.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const TEXT_ROUTE = /"(\/api\/[A-Za-z0-9_\-/.]*[A-Za-z0-9_\-.])"/g;
// Some handlers only look at their own corner of /api/.
const NOWHERE = ["/api/nowhere", "/api/admin/nowhere", "/api/admin/take-it-down/nowhere", "/api/me/nowhere", "/api/posts/nowhere", "/api/users/nowhere/nowhere"];

function textRoutes() {
  const files = readdirSync(join(ROOT, "api"), { recursive: true }).filter((name) => name.endsWith(".js"));
  return files.flatMap((name) => [...read(join("api", name)).matchAll(TEXT_ROUTE)].map((match) => match[1]));
}

// Most routes are a pattern in a table (api/core/routes.js), some of them put
// together from pieces, so they're caught as the Worker tries them.
async function triedPatterns(ask) {
  const tried = new Set();
  const { exec } = RegExp.prototype;
  RegExp.prototype.exec = function listening(text) {
    if (this.source.startsWith("^\\/api\\/") && this.source.endsWith("$")) tried.add(this.source);
    return exec.call(this, text);
  };
  try {
    for (const path of NOWHERE) await ask(path, { viewer: "owner", headers: { Accept: "application/json" } });
  } finally {
    RegExp.prototype.exec = exec;
  }
  return tried;
}

/** [{ source, sample, matches(path) }]: every API route there is. `sample` is an address it takes, or null. */
export async function apiRoutes(ask) {
  const texts = [...new Set(textRoutes())].map((path) => ({ source: path, sample: path, matches: (other) => other === path }));
  const patterns = [...await triedPatterns(ask)].map((source) => {
    const shape = new RegExp(source);
    return { source, sample: samplePath(shape), matches: (path) => shape.test(path) };
  });
  return [...texts, ...patterns].sort((a, b) => a.source.localeCompare(b.source));
}

const UUID = "00000000-0000-4000-8000-000000000000";
// What stands in for the part of a pattern that starts here, tried in order.
const SAMPLES = [
  [/^\(\?:[^()]*(?:\([^()]*\)[^()]*)*\)\?/, () => ""],
  [/^\((?:\?:)?((?:[a-z_-]+\|)+[a-z_-]+)\)/, (match) => match[1].split("|")[0]],
  [/^\(\[0-9a-f-\]\{36\}\)/, () => UUID],
  [/^\(\[(?:A-F0-9|0-9A-F|a-f0-9|0-9a-f)\]\{(\d+)\}\)/, (match) => "0".repeat(Number(match[1]))],
  [/^\(?(?:\[1-9\](?:\\d|\[0-9\])\{0,\d+\}|(?:\[0-9\]|\\d)(?:\+|\{1,\d+\}))\)?/, () => "1"],
  [/^\(\[[^\]]+\][+*]?(?:\{[0-9,]+\})?\)/, () => "general"],
];

/** An address the pattern takes, or null when none of the samples fits. */
export function samplePath(shape) {
  let rest = shape.source.slice(1, -1);
  let path = "";
  while (rest) {
    const known = SAMPLES.map(([start, sample]) => [start.exec(rest), sample]).find(([match]) => match);
    if (known) {
      const [match, sample] = known;
      path += sample(match);
      rest = rest.slice(match[0].length);
    } else {
      const escaped = rest.startsWith("\\") ? 1 : 0;
      path += rest[escaped];
      rest = rest.slice(escaped + 1);
    }
  }
  return shape.test(path) ? path : null;
}

export const pageNameOf = (address) => {
  const { pathname, search } = new URL(address, "https://forum.test");
  return pageAt(pathname, search).name;
};

/** The names of every page. */
export function pageNames() {
  const text = read("public/js/shared/routes.js");
  const named = [...text.matchAll(/name: "([a-z-]+)"/g)].map((match) => match[1]);
  const plain = [...text.matchAll(/"(\/[a-z/-]*)"/g)].map((match) => pageNameOf(match[1]));
  return [...new Set([...named, ...plain])].sort();
}

/** Documents, feeds and the agent doors. */
export function documentPaths() {
  const table = /const DOCUMENTS = Object\.freeze\(\{([\s\S]*?)\n\}\);/.exec(read("api/discovery.js"))?.[1] ?? "";
  const documents = [...table.matchAll(/^ {2}"(\/[^"]+)":/gm)].map((match) => match[1]);
  const feeds = [...read("api/feeds.js").matchAll(/path === "(\/[^"]+)"/g)].map((match) => match[1]);
  if (!documents.length || !feeds.length) throw new Error("api/discovery.js or api/feeds.js looks different now: fix documentPaths()");
  return [...new Set([...documents, ...feeds, SKILL_PATH, MCP_SETUP_PATH, "/c/{board}/feed.xml", "/emoji.css", "/mcp", "/a2a"])].sort();
}
