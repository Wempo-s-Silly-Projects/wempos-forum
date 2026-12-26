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

// Every code path that restricts a member has to be on the map in
// api/core/statements.ts: either it writes a statement of reasons or its
// exemption says why not. A new restricting write fails here until it's added.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { ART17_EXCEPTIONS, EXEMPT_PATHS, STATEMENT_SOURCES } from "../api/core/statements.ts";

const RESTRICTING_WRITES = [
  /SET visibility = (?!'public')/,
  /INSERT (?:OR \w+ )?INTO (?:bans|banned_ips|user_silences|mod_holds|mod_cases|thread_locks|thread_slowmode|revoked_attachment_hashes|ncii_hashes)\b/,
  /DELETE FROM (?:\$\{\w+\}|chat_messages|dm_messages|attachments|gifs|community_emoji|wall_posts|user_status|posts|sessions|user_field\w*|users)\b/,
  /UPDATE (?:user_approvals|post_approvals|community_emoji|gifs|attachments|bans)\b/,
  /SET pending_css = NULL|pending_avatar_mime = NULL|SET approved_css = (?:NULL|'')/,
  /\bUNLISTED_PREFIX\b/,
  /INSERT INTO posts\b/,
];
const DECLARATION = /^(?:export )?(?:default )?(?:async )?(?:function\*?|const|let|class) (\w+)/;

interface Declared { readonly name: string; readonly text: string }
function declarations(source: string): Declared[] {
  const found: { name: string; lines: string[] }[] = [{ name: "(top)", lines: [] }];
  for (const line of source.split("\n")) {
    const name = DECLARATION.exec(line)?.[1];
    if (name) found.push({ name, lines: [] });
    if (!/^\s*\/\//.test(line) && !/^import\b/.test(line)) found.at(-1)?.lines.push(line.replace(/\s\/\/.*$/, ""));
  }
  return found.map(({ name, lines }) => ({ name, text: lines.join("\n") }));
}

// file#symbol of every declaration that holds a restricting write.
function restrictingSites(file: string, source: string): string[] {
  return declarations(source).filter(({ text }) => RESTRICTING_WRITES.some((write) => write.test(text))).map(({ name }) => `${file}#${name}`);
}

// The map itself names the writes in its comments and reasons.
const MAP = "api/core/statements.ts";
const files = readdirSync("api", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"))
  .map((file) => "api/" + file.replaceAll("\\", "/")).filter((file) => file !== MAP);
const sites = files.flatMap((file) => restrictingSites(file, readFileSync(file, "utf8")));
const mapped = new Set<string>([
  ...Object.values(STATEMENT_SOURCES).flatMap((rule) => [...rule.sites]),
  ...EXEMPT_PATHS.flatMap((path) => [...path.sites]),
]);
const isMapped = (site: string): boolean => mapped.has(site) || mapped.has(site.split("#")[0] ?? "");

test("statements sweep: every restricting write in api/ is on the decision map", () => {
  assert.ok(sites.length > 40, "the scan still finds the writes");
  assert.deepEqual(sites.filter((site) => !isMapped(site)), [], "add these to STATEMENT_SOURCES or EXEMPT_PATHS in api/core/statements.ts");
});

test("statements sweep: a new restricting path that isn't mapped is caught", () => {
  const sneaky = 'export async function quietHide(db) {\n  await db.prepare("UPDATE posts SET visibility = \'hidden\' WHERE id = ?").run();\n}\n';
  const found = restrictingSites("api/quiet.ts", sneaky);
  assert.deepEqual(found, ["api/quiet.ts#quietHide"]);
  assert.equal(isMapped("api/quiet.ts#quietHide"), false);
});

test("statements sweep: every mapped path still exists", () => {
  for (const site of mapped) {
    const [file = "", symbol] = site.split("#");
    assert.ok(existsSync(file), site);
    if (symbol) assert.ok(declarations(readFileSync(file, "utf8")).some(({ name }) => name === symbol), site);
  }
});

test("statements sweep: every statement source is issued where the map says", () => {
  for (const [id, rule] of Object.entries(STATEMENT_SOURCES)) {
    const [file = "", symbol] = rule.issuedBy.split("#");
    const source = readFileSync(file, "utf8");
    assert.ok(source.includes(`"${id}"`), `${file} never names ${id}`);
    const body = declarations(source).find(({ name }) => name === symbol)?.text ?? "";
    assert.match(body, /\b(?:post|member|row)Statements?\(/, `${rule.issuedBy} issues no statement`);
  }
});

test("statements sweep: exemptions and the Art. 17 exceptions say why", () => {
  for (const { sites: exempt, why } of EXEMPT_PATHS) assert.ok(why.length > 20, exempt.join());
  assert.equal(Object.keys(ART17_EXCEPTIONS).length, 3);
  for (const [article, why] of Object.entries(ART17_EXCEPTIONS)) assert.match(why, /^not used: /, article);
});
