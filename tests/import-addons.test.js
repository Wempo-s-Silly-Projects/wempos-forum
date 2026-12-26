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
import { mybbPlugins, needKnownAddons, UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { SampleNeededError, SamplePicker } from "../public/js/import-readers/sample.js";
import { runUpload } from "../public/js/import-readers/upload-run.js";
import { dryRun, reportText } from "../scripts/import-check.js";
import { readFileSync } from "node:fs";

const fixture = (path) => readFileSync(new URL("./fixtures/" + path, import.meta.url), "utf8");
const fileOf = (text) => ({ size: text.length, stream: () => new Blob([text]).stream() });

const table = (name, columns, ...rows) =>
  `\nCREATE TABLE \`${name}\` (\n${columns.split(" ").map((c) => `  \`${c}\` text`).join(",\n")}\n);\n` +
  rows.map((values) => `INSERT INTO \`${name}\` VALUES (${values});\n`).join("");

const PLUGINS = 'a:1:{s:6:\\"active\\";a:2:{s:5:\\"hello\\";s:5:\\"hello\\";s:8:\\"hideurls\\";s:8:\\"hideurls\\";}}';
const PHPBB = fixture("import-forums/phpbb30-mysqldump.sql");
const FORUMS = [
  ["phpbb", PHPBB + table("oldbb_ext", "ext_name ext_active ext_state", "'phpbb/viglink',1,''", "'some/hider',1,''", "'some/off',0,''"), "some/hider"],
  ["xenforo", fixture("import-forums/xenforo2-phpmyadmin.sql") + table("xf_addon", "addon_id title active", "'XF','XenForo',1", "'Some/Hider','Some Hider',1", "'Some/Off','Off',0"), "Some Hider"],
  ["mybb", fixture("import-mybb/mybb18-phpmyadmin.sql") + table("mybb_datacache", "title cache", `'plugins','${PLUGINS}'`), "hideurls"],
];

/** Runs the upload and says what went out, and what the owner got asked. */
async function attempt(source, text, harmlessAddons = [], more = {}) {
  let pieces = 0;
  const io = { json: async () => ({ jobId: 1 }), put: async () => { pieces += 1; return {}; } };
  const consent = { ownerOfForum: true, membersTold: true };
  try {
    await runUpload(fileOf(text), { source, communityName: "x", consent, harmlessAddons, ...more }, io);
    return { pieces, asked: [] };
  } catch (error) {
    if (error instanceof SampleNeededError) return { pieces, sample: error.sample };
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
  const [[source, text, name]] = FORUMS;
  const run = await dryRun(source, fileOf(text));
  assert.ok(run.summary.posts > 0);
  assert.match(reportText(run), new RegExp(`check this first[\\s\\S]*${name}`));
  assert.doesNotMatch(reportText({ ...run, addons: [] }), /check this first/);
});

test("no list of add-ons: a sample has to be compared before anything is sent", async () => {
  const first = await attempt("phpbb", PHPBB, ["*"], { oldSiteUrl: "https://old.example/" });
  assert.equal(first.pieces, 0, "nothing was sent");
  assert.ok(first.sample.length > 0);
  for (const { board, posts } of first.sample) {
    assert.ok(board);
    assert.ok(posts.length > 0 && posts.length <= 3);
    for (const post of posts) assert.match(post.url, /^https:\/\/old\.example\/viewtopic\.php\?t=\d+$/);
  }
  const second = await attempt("phpbb", PHPBB, ["*"], { sampleMatches: true });
  assert.deepEqual(second.asked, []);
  assert.ok(second.pieces > 0);
});

test("the sample: newest, oldest and a code nobody knows, from every board", () => {
  const picker = new SamplePicker("https://old.example");
  const post = (id, placeId, createdAt, body, topicId = null) => ({ sourceId: id, placeId, createdAt, body, topicId, oldPaths: [`/p/${id}`], images: [] });
  picker.add({ places: [{ sourceId: "1", name: "one" }, { sourceId: "2", name: "two" }], posts: [
    post("a", "1", 20, "middle"), post("b", "1", 10, "first"), post("c", "1", 30, "last"), post("d", "1", 31, "re", "c"),
    post("e", "1", 32, `${"long ".repeat(100)}[members-box]psst[/members-box]`, "a"), post("f", "2", 5, "**alone**\n\n```js\nx\n```"),
  ] });
  const [one, two] = picker.sample();
  assert.deepEqual(one.posts.map(({ url, replies, reply }) => [url, replies, reply]), [
    ["https://old.example/p/e", 0, true], ["https://old.example/p/c", 1, false], ["https://old.example/p/b", 0, false],
  ]);
  assert.match(one.posts[0].text, /members-box/, "the excerpt shows the odd part");
  assert.deepEqual(two, { board: "two", posts: [{ url: "https://old.example/p/f", text: "alone\n\nx", replies: 0, reply: false }] });
  const many = new SamplePicker("");
  many.add({ places: [], posts: Array.from({ length: 300 }, (_, i) => post(String(i), String(i % 150), i, "x")) });
  assert.equal(many.sample().length, 150, "every board, however many");
  assert.ok(many.sample().every(({ posts }) => posts.length === 1));
});
