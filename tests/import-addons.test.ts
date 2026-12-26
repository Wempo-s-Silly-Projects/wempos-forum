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

// An add-on nobody here has read may have kept things from visitors. The
// import has to stop there and ask, before a single post leaves the owner's
// computer, for every kind of forum.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mybbPlugins, needKnownAddons, UnknownAddonsError, type Addon } from "../api/import/forums/addons.ts";
import { runUpload, type UploadSource } from "../api/import/forums/upload-run.ts";
import { dryRun, reportText } from "../scripts/import-check.ts";
import { readFileSync } from "node:fs";

const fixture = (path: string): string => readFileSync(new URL("./fixtures/" + path, import.meta.url), "utf8");
const fileOf = (text: string) => ({ size: text.length, stream: () => new Blob([text]).stream() });

const table = (name: string, columns: string, ...rows: string[]): string =>
  `\nCREATE TABLE \`${name}\` (\n${columns.split(" ").map((c) => `  \`${c}\` text`).join(",\n")}\n);\n` +
  rows.map((values) => `INSERT INTO \`${name}\` VALUES (${values});\n`).join("");

const PLUGINS = 'a:1:{s:6:\\"active\\";a:2:{s:5:\\"hello\\";s:5:\\"hello\\";s:8:\\"hideurls\\";s:8:\\"hideurls\\";}}';
const PHPBB = fixture("import-forums/phpbb30-mysqldump.sql");
const FORUMS: readonly [UploadSource, string, string][] = [
  ["phpbb", PHPBB + table("oldbb_ext", "ext_name ext_active ext_state", "'phpbb/viglink',1,''", "'some/hider',1,''", "'some/off',0,''"), "some/hider"],
  ["xenforo", fixture("import-forums/xenforo2-phpmyadmin.sql") + table("xf_addon", "addon_id title active", "'XF','XenForo',1", "'Some/Hider','Some Hider',1", "'Some/Off','Off',0"), "Some Hider"],
  ["mybb", fixture("import-mybb/mybb18-phpmyadmin.sql") + table("mybb_datacache", "title cache", `'plugins','${PLUGINS}'`), "hideurls"],
];

/** Runs the upload and says what went out, and what the owner got asked. */
async function attempt(source: UploadSource, text: string, harmlessAddons: readonly string[] = []): Promise<{ pieces: number; asked: readonly Addon[] }> {
  let pieces = 0;
  const io = { json: async () => ({ jobId: 1 }), put: async () => { pieces += 1; return {}; } };
  const consent = { ownerOfForum: true, membersTold: true };
  try {
    await runUpload(fileOf(text), { source, communityName: "x", consent, harmlessAddons }, io);
    return { pieces, asked: [] };
  } catch (error) {
    if (!(error instanceof UnknownAddonsError)) throw error;
    return { pieces, asked: error.addons };
  }
}

for (const [source, text, name] of FORUMS) {
  test(`${source}: an add-on we don't know stops the import until the owner is sure about it`, async () => {
    const first = await attempt(source, text);
    assert.deepEqual(first.asked.map((addon) => addon.name), [name], "known and switched-off ones aren't asked about");
    assert.equal(first.pieces, 0, "nothing was sent");
    assert.deepEqual((await attempt(source, text, ["something-else"])).asked, first.asked);
    const second = await attempt(source, text, first.asked.map((addon) => addon.id));
    assert.deepEqual(second.asked, []);
    assert.ok(second.pieces > 0);
  });
}

test("a backup without a list of add-ons asks too", async () => {
  assert.deepEqual(await attempt("phpbb", PHPBB), { pieces: 0, asked: [{ id: "*", name: "" }] });
  assert.throws(() => needKnownAddons("discourse", null), UnknownAddonsError);
  assert.doesNotThrow(() => needKnownAddons("phpbb", []), "a list with nothing on it is an answer");
});

test("MyBB's plugin list: anything that doesn't add up is no list", () => {
  const list = PLUGINS.replaceAll("\\", "");
  assert.deepEqual(mybbPlugins(list)?.map((addon) => addon.id), ["hello", "hideurls"]);
  assert.deepEqual(mybbPlugins('a:1:{s:6:"active";a:0:{}}'), []);
  assert.equal(mybbPlugins(list.replace("a:2:", "a:3:")), null);
  assert.equal(mybbPlugins("broken"), null);
  assert.equal(mybbPlugins(undefined), null);
});

test("the dry run names them", async () => {
  const [[source, text, name]] = FORUMS as [[UploadSource, string, string]];
  const run = await dryRun(source, fileOf(text));
  assert.ok(run.summary.posts > 0);
  assert.match(reportText(run), new RegExp(`check this first[\\s\\S]*${name}`));
  assert.doesNotMatch(reportText({ ...run, addons: [] }), /check this first/);
});
