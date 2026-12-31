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

// Finds every address a build answers to, by reading its source: path strings,
// path patterns, and the small constants they are put together from. Then each
// is tried for real, so an address counts as a write because the Worker takes
// it, not because of how the code around it looks.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BUILD, browserHeaders, trying } from "./world.js";

const WRITE_METHODS = Object.freeze(["POST", "PUT", "PATCH", "DELETE"]);
const QUOTED = /(["'])((?:\\.|(?!\1)[^\\\n])*)\1|`((?:\\.|[^`\\])*)`/g;
const CONSTANT = /\bconst ([A-Z][A-Z0-9_]*) = (?:String\.raw)?(["'`])((?:\\.|(?!\2)[^\\\n])*)\2/g;
const PATTERN = /\/(\^\\\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])*)\/[a-z]*/g;
const CONCATENATED = /\b([A-Z][A-Z0-9_]*) \+ (["'`])((?:\\.|(?!\2)[^\\\n])*)\2/g;

const sources = () => ["worker.js", "worker.ts", ...readdirSync(join(BUILD, "api"), { recursive: true }).map((name) => join("api", name))]
  .filter((name) => /\.(?:js|ts)$/.test(name))
  .flatMap((name) => {
    try {
      return [readFileSync(join(BUILD, name), "utf8")];
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  });

/** What a file's strings and patterns spell, with its own constants filled in. */
function spelled(text) {
  const constants = new Map([...text.matchAll(CONSTANT)].map((match) => [match[1], match[3]]));
  const filled = (part) => part.replace(/\$\{([A-Za-z_]\w*)\}/g, (_, name) => constants.get(name) ?? "([^/]+)").replace(/\$\{[^}]*\}/g, "([^/]+)");
  const strings = [...text.matchAll(QUOTED)].map((match) => filled(match[2] ?? match[3]));
  const joined = [...text.matchAll(CONCATENATED)].flatMap((match) => (constants.has(match[1]) ? [constants.get(match[1]) + filled(match[3])] : []));
  const patterns = [...text.matchAll(PATTERN)].map((match) => match[1]);
  const paths = [...strings, ...joined, ...patterns]
    .map((path) => path.replace(/^(?:POST|PUT|PATCH|DELETE) /, "").replace(/^\^/, "").replaceAll("\\/", "/").replace(/\$$/, ""))
    .filter((path) => /^\/?(?!\/)[^\s<>=;&#]+$/.test(path));
  // A module often cuts its own start off an address and looks at the rest, so every start is tried with every rest.
  const isWhole = (path) => /^\/(?:api\/|ap\/|mcp$|a2a$)/.test(path);
  const whole = paths.filter(isWhole);
  const rests = paths.filter((path) => /^\/[^/]/.test(path) && !isWhole(path));
  const slots = whole.filter((path) => path.endsWith("/([^/]+)") || path.endsWith("/(([^/]+))"));
  const words = slots.length ? paths.filter((path) => /^[a-z][a-z-]*(?:\/[^/]+)*$/.test(path)) : [];
  return [
    ...whole,
    ...whole.flatMap((start) => rests.map((rest) => start.replace(/\/$/, "") + rest)),
    ...slots.flatMap((slot) => words.map((word) => slot.replace(/\(+\[\^\/\]\+\)+$/, "") + word)),
  ];
}

/** Addresses a pattern would match: every choice of a group, and an id, a word or a code where something varies. */
function examples(pattern) {
  let tries = [pattern.replace(/\$$/, "")];
  const group = /\((?:\?:|\?<\w+>)?([^()]*)\)(\?|\*)?/;
  while (tries.some((one) => group.test(one)) && tries.length < 200) {
    tries = tries.flatMap((one) => {
      const match = group.exec(one);
      if (!match) return [one];
      const choices = [...match[1].split("|"), ...(match[2] ? [""] : [])];
      return choices.map((choice) => one.slice(0, match.index) + choice + one.slice(match.index + match[0].length));
    });
  }
  const VARYING = /(?:\\d|\\w|\[(?:\\.|[^\]\\])*\])(?:\{[\d,]+\}|[+*])?\??/g;
  const values = VARYING.test(pattern) || /\[\^\/\]/.test(pattern) ? ["1", "member", "ABCDEF0123", "abcdef012345", "00000000-0000-4000-8000-0000000000aa"] : [""];
  return tries.flatMap((one) => values.map((value) => one.replace(VARYING, value).replace(/\\(.)/g, "$1")));
}

/** Every address worth trying. One that ends in a slash is the start of longer ones. */
export function addresses() {
  const all = new Set(sources().flatMap(spelled).flatMap(examples));
  for (const path of [...all]) if (path.endsWith("/")) for (const rest of ["1", "member", "1/member"]) all.add(path + rest);
  return [...all].filter((path) => /^\/[\w./:@-]*$/.test(path)).sort();
}

const NO_SUCH_ROUTE = /that API endpoint doesn't exist|"api_not_found"|static assets are not configured/;
const isNoRoute = ({ status, text }) => status === 405 || NO_SUCH_ROUTE.test(text) || (status === 404 && !text.startsWith("{"));

/** [{ method, path }] of everything the Worker takes a write on. */
export async function writeRoutes() {
  const found = [];
  for (const path of addresses()) {
    const replies = [];
    for (const method of WRITE_METHODS) {
      const reply = await trying(() => ({ method, path, body: {}, headers: browserHeaders("owner") }));
      replies.push({ method, path, status: reply.status, text: reply.text });
    }
    // The same "no" whatever the method is a module saying it has no such address.
    const sameNo = replies.every(({ status, text }) => status >= 400 && status < 500 && text === replies[0].text);
    if (!sameNo) found.push(...replies.filter((reply) => !isNoRoute(reply)));
  }
  return found;
}

// Some modules take anything after their own address as an id: ":anything".
const ID = "(?:\\d+|[0-9a-f-]{12,})";
const PARTS = Object.freeze({ id: ID, second: ID, userId: ID, case: "[0-9A-F]{10}", name: "[^/]+", key: "[^/]+" });

/** Does a rulebook action ("PUT /api/x/:id?post | variant") cover this address? */
export function covers(action, { method, path }) {
  const [verb, template] = action.split(" | ")[0].split(" ");
  const pattern = template.split("?")[0].replace("/:anything", "(?:/.*)?").replace(/:(\w+)/g, (_, name) => PARTS[name]);
  return verb === method && new RegExp(`^${pattern}$`).test(path);
}

/** Every name the build reads from the part of an address after the "?". */
export const queryNames = () => [...new Set(sources().flatMap((text) =>
  [...text.matchAll(/(?:searchParams|params|query)\.(?:get|getAll|has)\("([^"]+)"\)/g)].map(([, name]) => name)))].sort();
