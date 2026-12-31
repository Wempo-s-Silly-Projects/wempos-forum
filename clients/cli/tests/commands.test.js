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

// The command list against the forum itself: every address has a command, or a
// reason why not, and no command points at an address that's gone.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findCommand, readCatalogue, sortInputs } from "../src/commands.js";
import { makeShow } from "../src/show.js";
import { buildRequest, readValue } from "../src/values.js";
import { cameWith, missingSince, readVersions } from "../src/versions.js";
import { RULES } from "../../../tests/write-prover/rulebook.js";
import { attempt, somebodyAllowed } from "../../../tests/write-prover/prover.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const READS = Object.keys(JSON.parse(read("../../../tests/route-budgets.json")).routes).filter((path) => path.startsWith("/api/")).map((path) => path.split("?")[0]);
/** Addresses in that list which only take a write, so reading them finds nothing. */
const NOT_READ = /^\/api\/(?:admin\/(?:gifs\/.*\/approve|(?:member|post)-approvals\/1\/general|invite-codes\/general|fediverse\/(?:sweep|(?:blocks|followers)\/1|remote-posts\/1\/approve))|search\/backfill)$/;
const { commands, skipped } = readCatalogue();

const escaped = (path) => path.replace(/[.+?^$()|[\]\\]/g, "\\$&");
const pattern = (path) => new RegExp(`^${escaped(path.split("?")[0]).replaceAll("*", ".*").replace(/\{[\w-]+\}/g, "[^/]+")}$`);
const known = [
  ...commands.filter(({ path, method }) => path && method !== "WEB").map(({ method, path }) => ({ method: method === "SAVE" ? "GET" : method, path })),
  ...commands.flatMap(({ uses }) => uses.flatMap((word, index) => (index % 2 ? [] : [{ method: word, path: uses[index + 1] }]))),
  ...skipped,
].map(({ method, path }) => ({ method, path, fits: pattern(path) }));
const isKnown = (method, path) => known.some((one) => one.method === method && one.fits.test(path));

const actions = Object.keys(RULES).map((action) => ({ action, method: action.split(" ")[0], path: action.split(" ")[1].split("?")[0].replace("/:anything", "/1").replace(/:\w+/g, "1") }));

const HOW_TO_ADD = `the command line app doesn't know an address of the forum yet (the list is below).
Add one line for each to clients/cli/commands.txt, under the "## " heading where it fits:
  for a command:   post pin <post:post> | PUT /api/posts/{post}/pin | pin a post
  if it needs none: ~ PUT /api/posts/{post}/pin | why nobody needs it in a terminal
The top of that file explains the rest.`;

test("everything the website can change has a command, or a reason why not", () => {
  const missing = actions.filter(({ method, path }) => !isKnown(method, path)).map(({ action }) => action);
  assert.deepEqual([...new Set(missing)], [], HOW_TO_ADD);
});

test("everything the website can read has a command, or a reason why not", () => {
  assert.deepEqual(READS.filter((path) => !NOT_READ.test(path) && !isKnown("GET", path)), [], HOW_TO_ADD);
});

// The list of writes leaves these out, because their module starts switched off.
const NOT_LISTED = /^\/api\/(?:admin|me)\/fediverse/;

// The ones that read are asked for real in forum.test.js.
test("no command changes something at an address the forum doesn't have", () => {
  const gone = known.filter(({ method, path, fits }) => method !== "GET" && !NOT_LISTED.test(path) && !actions.some((one) => one.method === method && fits.test(one.path)));
  assert.deepEqual(gone.map(({ method, path }) => `${method} ${path}`), []);
});

test("versions.txt knows every address a command uses", () => {
  const { since } = readVersions();
  const listed = new Set(since.keys());
  const lacking = known.filter(({ method, path }) => path.startsWith("/api/") && !path.endsWith("*") && !listed.has(`${method} ${path.split("?")[0].replace(/\{[^}]+\}/g, "{}")}`));
  assert.deepEqual([...new Set(lacking.map(({ method, path }) => `${method} ${path}`))], [], "add these under the last \"## after\" heading of clients/cli/versions.txt, so older forums hide them");
});

// The Rust version runs these too.
test("an older forum lacks what came later", () => {
  const list = readVersions();
  for (const { version, address, input, came } of JSON.parse(read("versions.json"))) {
    const [method, path] = address.split(" ");
    const found = missingSince(list, version, method, path, input);
    assert.equal(found && cameWith(found), came, `${version}: ${address} ${input ?? ""}`);
  }
});

test("no two commands are typed the same way", () => {
  const typed = commands.map(({ words }) => words.join(" "));
  assert.deepEqual(typed.filter((one, index) => typed.indexOf(one) !== index), []);
});

const namesIn = (value, at = "") => (value && typeof value === "object" && !(value instanceof FormData)
  ? Object.entries(value).flatMap(([key, one]) => (Array.isArray(value) && typeof one !== "object" ? [at] : namesIn(one, at ? `${at}.${key}` : key)))
  : [at]);

test("a command can send everything the website sends", async () => {
  const lacking = [];
  for (const { action, method, path } of actions) {
    const fitting = commands.filter((one) => one.path && one.method === method && pattern(one.path).test(path));
    const by = somebodyAllowed(action);
    if (!fitting.length || !by || RULES[action].guessers || action.includes(" | ")) continue;
    let body;
    await attempt(action, by[0], by[1], { spoil: (sent) => { body = sent; return sent; } });
    // The rules take any text, so that example says nothing about names.
    if (!body || ArrayBuffer.isView(body) || path === "/api/rules") continue;
    const names = body instanceof FormData ? [...body.keys()] : namesIn(body);
    const can = new Set(fitting.flatMap(({ args, fixed }) => [...args, ...fixed].map(({ field }) => field)));
    const freeForm = [...can].filter((field) => names.some((name) => name.startsWith(`${field}.`)));
    for (const name of new Set(names)) if (name && !can.has(name) && !freeForm.some((field) => name.startsWith(`${field}.`))) lacking.push(`${action}: ${name}`);
  }
  assert.deepEqual(lacking, []);
});

// The Rust version runs these two files too.
const MEMBERS = { Ann: 3 };
const help = {
  site: "https://forum.test", now: 1_800_000_000, longText: (_arg, raw) => raw,
  memberId: async (name) => MEMBERS[name], tagIds: async (slugs) => slugs.map((_slug, index) => index + 1),
};
for (const { typed, sends, says } of JSON.parse(read("requests.json"))) {
  test(`${typed.join(" ")} ${says ? "is refused" : "sends the right thing"}`, async () => {
    const work = async () => {
      const command = findCommand(commands, typed);
      const raw = sortInputs(command, typed.slice(command.words.length));
      const values = {};
      for (const arg of command.args) if (raw[arg.name] !== undefined) values[arg.name] = await readValue(arg, raw[arg.name], help);
      return buildRequest(command, values, Object.fromEntries(command.fixed.filter(({ type }) => !type).map(({ field, value }) => [field, value])));
    };
    if (says) await assert.rejects(work, (error) => error.message.startsWith(says) || assert.equal(error.message, says));
    else assert.deepEqual(await work(), sends);
  });
}

for (const { name, answer, spoilers, me, lines } of JSON.parse(read("answers.json"))) {
  test(`shows ${name}`, () => assert.deepEqual(makeShow({ now: 1_800_000_000, spoilers, me })(answer), lines));
}

test("the markdown rules are the forum's own", () => {
  assert.equal(read("../src/markdown-core.js"), read("../../../public/js/shared/markdown-core.js"), "copy public/js/shared/markdown-core.js to clients/cli/src/");
  const rules = (path) => read(path).split("const DETAILS = ")[1];
  assert.equal(rules("../src/markup.js"), rules("../../../public/js/text/markup.js"), "copy what's after \"const DETAILS\" in public/js/text/markup.js to clients/cli/src/");
});
