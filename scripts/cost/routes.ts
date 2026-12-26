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

// The route inventory for the route budget (scripts/cost/route-budget.ts,
// tests/route-budget.test.ts): every route the worker could answer a GET on,
// read straight from the source so a new route can't slip past the budget.
//   - API routes: each "/api/..." string literal and each anchored
//     /^\/api\/...$/ regex literal under api/ (the handlers in worker.ts's
//     API_HANDLERS match paths with exactly these two shapes). Which of them
//     answer GET is found by asking the real worker (see route-budget.ts).
//   - Page routes: the client router's route names (src/client/router.ts),
//     the pages the worker stamps into the HTML shell.
//   - Agent surfaces: the document routes in api/discovery.ts, the feeds in
//     api/feeds.ts, the emoji sheet, /mcp and /a2a.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ROUTE_NAMES, routeForPath } from "../../src/client/router.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export interface ApiPattern { readonly source: string; readonly file: string; readonly matches: (path: string) => boolean }

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts") ? [full] : [];
  });
}

const STRING_ROUTE = /"(\/api\/[A-Za-z0-9_\-/.]*[A-Za-z0-9_\-.])"/g;
const REGEX_ROUTE = /\/(\^\\\/api\\\/[^\n]*?\$)\/[a-z]*/g;

// Every API path pattern in the source: literal paths and anchored regexes.
export function apiPatterns(root = ROOT): ApiPattern[] {
  const found = new Map<string, ApiPattern>();
  for (const file of sourceFiles(join(root, "api"))) {
    const text = readFileSync(file, "utf8");
    const rel = file.slice(root.length + 1);
    for (const match of text.matchAll(STRING_ROUTE)) {
      const literal = match[1] as string;
      if (!found.has(literal)) found.set(literal, { source: literal, file: rel, matches: (path) => path === literal });
    }
    for (const match of text.matchAll(REGEX_ROUTE)) {
      const body = match[1] as string;
      let re: RegExp;
      try { re = new RegExp(body); } catch { continue; }
      const source = "/" + body + "/";
      if (!found.has(source)) found.set(source, { source, file: rel, matches: (path) => re.test(path) });
    }
  }
  return [...found.values()].sort((a, b) => a.source.localeCompare(b.source));
}

const UUID = "00000000-0000-4000-8000-000000000000";
// Sample values for the capture groups the routes use, tried in order.
const GROUP_SAMPLES: readonly [RegExp, string][] = [
  [/^\(\?:[^()]*(?:\([^()]*\)[^()]*)*\)\?/, ""],
  [/^\((?:[a-z-]+\|)+[a-z-]+\)/, "<alt>"],
  [/^\(\[0-9a-f-\]\{36\}\)/, UUID],
  [/^\(\[0-9A-F\]\{10\}\)/, "0000000000"],
  [/^\(\[(?:a-f0-9|0-9a-f)\]\{(\d+)\}\)/, "<hex>"],
  [/^\(?(?:\[1-9\]\\d\{0,\d+\}|\[0-9\]\+|\[0-9\]\{1,\d+\}|\\d\+|\\d\{1,\d+\})\)?/, "1"],
  [/^\(\[[^\]]+\][+*]?(?:\{[0-9,]+\})?\)/, "general"],
];

// A concrete path the pattern matches, or null when no rule fits it.
export function samplePath(pattern: ApiPattern): string | null {
  if (!pattern.source.startsWith("/^")) return pattern.source;
  let body = pattern.source.slice(2, -2);
  let out = "";
  while (body.length > 0) {
    const rule = GROUP_SAMPLES.find(([re]) => re.test(body));
    if (rule) {
      const [re, value] = rule;
      const hit = body.match(re) as RegExpMatchArray;
      if (value === "<alt>") out += (hit[0].slice(1).split("|")[0] as string);
      else if (value === "<hex>") out += "0".repeat(Number(hit[1]));
      else out += value;
      body = body.slice(hit[0].length);
      continue;
    }
    if (body.startsWith("\\")) { out += body[1]; body = body.slice(2); continue; }
    out += body[0];
    body = body.slice(1);
  }
  return pattern.matches(out) ? out : null;
}

// Page route names: the router's list plus every name its literal paths give.
export function pageRouteNames(root = ROOT): string[] {
  const text = readFileSync(join(root, "src/client/router.ts"), "utf8");
  const names = new Set<string>(ROUTE_NAMES);
  for (const match of text.matchAll(/pathname === "(\/[^"]*)"/g)) names.add(routeForPath(match[1] as string).name);
  return [...names].sort();
}

export const pageRouteOf = (path: string): string => {
  const url = new URL(path, "https://forum.test");
  return routeForPath(url.pathname, url.search).name;
};

// Non-API surfaces: the discovery document routes, feeds, emoji sheet, MCP, A2A.
export function surfacePaths(root = ROOT): string[] {
  const discovery = readFileSync(join(root, "api/discovery.ts"), "utf8");
  const block = discovery.slice(discovery.indexOf("const DOCUMENT_ROUTES"), discovery.indexOf("\n};", discovery.indexOf("const DOCUMENT_ROUTES")));
  const paths = new Set<string>();
  for (const match of block.matchAll(/^ {2}"(\/[^"]+)":/gm)) paths.add(match[1] as string);
  for (const match of block.matchAll(/^ {2}\[([A-Z_]+)\]:/gm)) {
    const constant = discovery.match(new RegExp("const " + match[1] + " = \"(/[^\"]+)\""));
    if (constant) paths.add(constant[1] as string);
  }
  const feeds = readFileSync(join(root, "api/feeds.ts"), "utf8");
  for (const match of feeds.matchAll(/path [!=]== "(\/[^"]+)"/g)) paths.add(match[1] as string);
  if (/BOARD_FEED = /.test(feeds)) paths.add("/c/{board}/feed.xml");
  for (const fixed of ["/emoji.css", "/mcp", "/a2a", "/.well-known/mcp-setup"]) paths.add(fixed);
  return [...paths].sort();
}
