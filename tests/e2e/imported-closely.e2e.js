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
// SPDX-FileCopyrightText: 2026 ItsWempo

// What an old forum's backup leaves behind, looked at closely: old passwords
// stay on the owner's computer, what guests couldn't read stays unread, a name
// is the one people saw, and a post that was only a picture still says so.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { totpAt } from "../../api/core/totp.js";
import { base62FromSha1 } from "../../public/js/import-readers/discourse-markup.js";
import { copyBlock, tarArchive } from "../fixtures/import-discourse/helpers.js";
import { ROOT } from "./server.js";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, PASSWORD, visitor } from "./visitor.js";

const FIXTURES = join(ROOT, "tests", "fixtures");
const MAX_TICKS = 20;
const START = "start reading the backup";
let owner;
let backupCode;

const switchImport = (enabled) => owner.expectStatus(200, "PUT", "/api/admin/modules", { id: "community-import", enabled });

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  owner = await visitor();
  await owner.expectStatus(200, "POST", "/api/auth/login", { username: "e2eowner", password: PASSWORD });
  await owner.expectStatus(200, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 5 } });
  // Admin tools open only for an owner with two-factor sign-in.
  // The import walk before this one may have just spent the next time code, so
  // a backup code turns it off again.
  ({ codes: [backupCode] } = await owner.expectStatus(200, "POST", "/api/me/totp/backups/generate", { currentPassword: PASSWORD }));
  const { secret } = await owner.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await owner.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
  await switchImport(true);
});
/** The next files start with this forum: switch off, no tags from the boards, no second step. */
async function cleanUp() {
  await switchImport(false);
  const { tags } = await owner.expectStatus(200, "GET", "/api/tags");
  for (const { id } of tags) await owner.expectStatus(200, "DELETE", `/api/admin/tags/${id}`);
  await owner.expectStatus(200, "POST", "/api/me/totp/disable", { currentPassword: PASSWORD, code: backupCode });
}
after(() => cleanUp().finally(closeBrowser));

/** Reads a backup in the owner's browser, and answers what would have gone up. */
async function wouldSend(backup, source, harmlessAddons = []) {
  const pieces = await owner.page.evaluate(async (order) => {
    const { runUpload } = await import("/js/import-readers/upload-run.js");
    const sent = [];
    const io = {
      json: (path) => Promise.resolve(path.endsWith("/start") ? { jobId: 1 } : {}),
      put: (_path, bytes) => { sent.push(Array.from(bytes)); return Promise.resolve(); },
    };
    await runUpload(new File([order.backup], "backup.sql"), {
      source: order.source, communityName: "Old Place", oldSiteUrl: "https://old.example.com",
      consent: { ownerOfForum: true, membersTold: true }, harmlessAddons: order.harmlessAddons, sampleMatches: true,
    }, io);
    return sent;
  }, { backup, source, harmlessAddons });
  const lines = pieces.map((piece) => gunzipSync(Uint8Array.from(piece)).toString()).join("").trim().split("\n").map((line) => JSON.parse(line));
  const only = (kind) => lines.filter((line) => line.t === kind).map((line) => line.v);
  return { members: only("member"), posts: only("post"), missing: only("missing"), all: JSON.stringify(lines) };
}

test("old passwords never leave the owner's computer", async () => {
  await owner.page.goto(BASE_URL);
  const mybb = await wouldSend(await readFile(join(FIXTURES, "import-mybb", "mybb18-phpmyadmin.sql"), "utf8"), "mybb", ["*"]);
  assert.deepEqual(mybb.members.map((member) => member.displayName), ["Admin", "Bob", "Drive-by", "Banned Bert"]);
  assert.doesNotMatch(mybb.all, /0123456789abcdef|fake-test-hash|Ab3dEf7h|passwordHash/);
  const flarum = await wouldSend(await flarumBackup("[]"), "flarum");
  assert.equal(flarum.members.length, 2);
  assert.doesNotMatch(flarum.all, /fake-test-hash|passwordHash|example\.invalid/);
});

/** The Flarum fixture with its list of add-ons, the first post's text and one more reply. */
async function flarumBackup(addons, { first = "", reply = "", settings = {} } = {}) {
  const sql = await readFile(join(FIXTURES, "import-flarum", "flarum2-phpmyadmin.sql"), "utf8");
  const rows = Object.entries({ extensions_enabled: addons, ...settings }).map(([key, value]) => `('${key}', '${value}')`);
  assert.ok(sql.includes("<r><p>First in "));
  return sql.replace("<r><p>First in ", `<r><p>${first}First in `).replace("COMMIT;", [
    "INSERT INTO `flarum_posts` (`id`, `discussion_id`, `number`, `created_at`, `user_id`, `type`, `content`, `edited_at`, `hidden_at`, `is_private`, `created_via`, `created_via_name`) VALUES",
    `(4, 1, 4, '2026-01-01 10:00:00', 2, 'comment', '<r><p>later ${reply}</p></r>', NULL, NULL, 0, NULL, NULL);`,
    "CREATE TABLE `flarum_settings` (`key` varchar(100) NOT NULL, `value` text);",
    `INSERT INTO \`flarum_settings\` (\`key\`, \`value\`) VALUES ${rows.join(", ")};`,
    "COMMIT;",
  ].join("\n"));
}
const bodyOf = (read, id) => read.posts.find((post) => post.sourceId === id).body;
const MENTION = '<USERMENTION displayname="Benny" username="ben" id="2">@"Benny"#2</USERMENTION>';
const loginBox = (words) => `<LOGIN><s>[login]</s>${words}<e>[/login]</e></LOGIN> `;

test("Flarum: a sign-in box hides its words in the opening post, and people keep the name others saw", async () => {
  await owner.page.goto(BASE_URL);
  const read = await wouldSend(await flarumBackup('["irony-login2see"]', { first: loginBox("members words"), reply: loginBox("open words") + MENTION }), "flarum");
  assert.match(bodyOf(read, "1"), /First in/);
  assert.doesNotMatch(read.all, /members words/, "guests of the old forum never saw this");
  assert.match(bodyOf(read, "4"), /later open words @Benny/, "in a reply the add-on hides nothing");
  assert.deepEqual(read.missing.filter((item) => item.sourceId === "1" && /hidden/.test(item.detail)).length, 1, "what's left out is on the list");
});

test("Flarum: an add-on that keeps addresses back keeps them back here, and says so", async () => {
  await owner.page.goto(BASE_URL);
  const hidden = '<URL url="https://secret.example/a"><s>[</s>the site<e>](https://secret.example/a)</e></URL> <EMAIL email="me@secret.example">write me</EMAIL>';
  const read = await wouldSend(await flarumBackup('["jslirola-login2seeplus"]', {
    reply: hidden, settings: { "jslirola.login2seeplus.post": "-1", "jslirola.login2seeplus.link": "2" },
  }), "flarum");
  assert.match(bodyOf(read, "4"), /later the site write me/);
  assert.doesNotMatch(read.all, /secret\.example/);
  assert.equal(read.missing.filter((item) => item.sourceId === "4" && /hidden/.test(item.detail)).length, 1, "what's left out is on the list");
});

// Starts with zeros, which Discourse's short picture names leave out.
const PICTURE_SHA = "00000000000000000000000000000000000000bb";
const PICTURE_PATH = `uploads/default/original/1X/${PICTURE_SHA}.png`;
const AT = "2024-03-01 09:00:00";

async function discourseBackup() {
  const post = (id, number, raw) => [id, 1, 100, number, raw, `<p>${raw}</p>`, AT, AT, null, null, false, 1];
  const picture = `![pic|690x388](upload://${base62FromSha1(PICTURE_SHA)}.png)`;
  const dump = [
    copyBlock("posts", ["id", "user_id", "topic_id", "post_number", "raw", "cooked", "created_at", "updated_at", "reply_to_post_number", "deleted_at", "hidden", "post_type"],
      [post(1000, 1, "look what is in the next post"), post(1001, 2, picture)]),
    copyBlock("categories", ["id", "name", "slug", "parent_category_id", "read_restricted"], [[10, "Garden", "garden", null, false]]),
    copyBlock("topics", ["id", "title", "slug", "category_id", "archetype", "visible", "deleted_at", "pinned_at"], [[100, "The tomato photo", "the-tomato-photo", 10, "regular", true, null, null]]),
    copyBlock("uploads", ["id", "user_id", "original_filename", "filesize", "url", "sha1", "extension"], [[1, 1, "tomato.png", 3_000_000, `/${PICTURE_PATH}`, PICTURE_SHA, "png"]]),
    copyBlock("users", ["id", "username", "name", "created_at", "staged", "active"], [[1, "alice", "Alice A", AT, false, true]]),
    copyBlock("site_settings", ["id", "name", "data_type", "value"], [[1, "title", 1, "Test"]]),
  ].join("");
  return gzipSync(tarArchive([
    { name: "dump.sql.gz", data: gzipSync(Buffer.from(dump)) },
    { name: PICTURE_PATH, data: await readFile(join(ROOT, "tests", "e2e", "files", "pic.png")) },
  ]));
}

const panel = () => owner.page.locator(".community-import");
const press = (name) => panel().getByRole("button", { name, exact: true }).click();
const openImportPage = async () => {
  await owner.page.goto(`${BASE_URL}/admin/import`);
  await panel().getByRole("button").first().waitFor();
};
/** The every-minute timer, by hand, until the import page shows this. */
async function tickUntil(sight) {
  for (let tick = 0; tick < MAX_TICKS && await sight.count() === 0; tick += 1) {
    const answer = await fetch(`${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
    assert.equal(answer.status, 200, await answer.text());
    await openImportPage();
  }
  assert.ok(await sight.count() > 0, `not done: ${await panel().innerText()}`);
}

test("Discourse: the wait is guessed from the number of pictures, and a post that was only a picture says so", async () => {
  const { page } = owner;
  const chooser = panel().getByRole("button", { name: "Discourse", exact: true });
  const another = panel().getByRole("button", { name: "bring in another one", exact: true });
  await openImportPage();
  // The file before this one may have left an import that is still copying.
  await tickUntil(chooser.or(another));
  if (await another.count() > 0) await another.click();
  await chooser.click();
  await panel().getByLabel("backup file").setInputFiles({ name: "backup.tar.gz", mimeType: "application/gzip", buffer: await discourseBackup() });
  await panel().getByLabel("your community's name").fill("Tomato Club");
  for (const box of await panel().locator(".import-consents input[type=checkbox]:visible").all()) await box.check();
  await press(START);
  await panel().getByText("one check first").waitFor();
  await panel().getByLabel("this backup has no list of its add-ons").check();
  await press(START);
  const sample = panel().locator(".import-sample");
  await sample.getByLabel("yes. signed out").check();
  await press(START);
  await panel().locator("h3", { hasText: "Tomato Club" }).waitFor();
  await panel().getByRole("button", { name: "bring it in" }).waitFor();
  assert.match(await panel().innerText(), /about a day/, "one picture of 3 MB is one picture");

  await press("bring it in");
  await panel().getByText("copying…").waitFor();
  await tickUntil(another);
  await page.goto(`${BASE_URL}/t/the-tomato-photo/100`);
  assert.match(page.url(), /\/posts\/\d+/, "the old link finds its topic");
  const reply = page.locator(".replies-list article.post-card", { hasText: "(picture)" });
  await reply.waitFor();
  await reply.locator("img.post-attachment").first().waitFor();
});
