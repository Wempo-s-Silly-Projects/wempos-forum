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
// Old forums' backups, read in the owner's browser: what a picture's place, a
// closed topic, a board's name or a writer who's gone turns into before
// anything goes up. Nothing here reaches the forum: the page reads, and the
// check looks at what it would have sent.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { gunzipSync } from "node:zlib";
import { closeBrowser } from "./browser.js";
import { answerOf, onAPage } from "./deep-page1-kit.js";
import { ROOT } from "./server.js";

after(closeBrowser);

const FIXTURES = join(ROOT, "tests", "fixtures");
const fixture = (...path) => readFile(join(FIXTURES, ...path), "utf8");

/** Swaps one bit of a backup, and says so when it isn't there any more. */
function swap(text, from, to) {
  assert.ok(text.includes(from), `the backup has no ${from}`);
  return text.replace(from, () => to);
}

/** Reads a backup the way the import page does, and gives what would go up. */
async function wouldSend(page, source, backup) {
  const pieces = await page.evaluate(async ([kind, text]) => {
    const { runUpload } = await import("/js/import-readers/upload-run.js");
    const sent = [];
    const io = {
      json: async (path) => (path.endsWith("/start") ? { jobId: 1 } : {}),
      put: async (_path, bytes) => { sent.push([...bytes]); },
    };
    await runUpload(new File([text], "backup.sql"), {
      source: kind, communityName: "Old Place", oldSiteUrl: "https://old.example.com", consent: { ownerOfForum: true, membersTold: true },
      harmlessAddons: kind === "mybb" ? [] : ["*"], sampleMatches: true,
    }, io);
    return sent;
  }, [source, backup]);
  const lines = pieces.flatMap((piece) => gunzipSync(Uint8Array.from(piece)).toString().trim().split("\n")).map((line) => JSON.parse(line));
  const only = (kind) => lines.filter(({ t }) => t === kind).map(({ v }) => v);
  return { members: only("member"), places: only("place"), posts: only("post") };
}

test("MyBB: a list with no add-ons on it asks nothing, and people keep the day they joined", () => onAPage("pick-mybb", async (page) => {
  const sql = swap(await fixture("import-mybb", "mybb18-phpmyadmin.sql"), "COMMIT;", [
    "CREATE TABLE `mybb_datacache` (`title` varchar(50) NOT NULL, `cache` mediumtext NOT NULL);",
    "INSERT INTO `mybb_datacache` (`title`, `cache`) VALUES ('plugins', 'a:0:{}');", "COMMIT;",
  ].join("\n"));
  const { members } = await wouldSend(page, "mybb", sql);
  const joined = Object.fromEntries(members.map(({ displayName, joinedAt }) => [displayName, joinedAt]));
  assert.deepEqual([joined.Admin, joined.Bob, joined["Drive-by"]], [1_600_000_000, 1_600_000_100, undefined]);
}));

test("XenForo: a board for news is one, and only a closed topic is closed", () => onAPage("pick-xenforo", async (page) => {
  let sql = await fixture("import-forums", "xenforo2-phpmyadmin.sql");
  sql = swap(sql, "INSERT INTO `xf_thread` (`thread_id`, `node_id`, `title`, `user_id`, `post_date`, `sticky`, `discussion_state`, `discussion_type`, `first_post_id`) VALUES",
    "INSERT INTO `xf_thread` (`thread_id`, `node_id`, `title`, `user_id`, `post_date`, `sticky`, `discussion_state`, `discussion_type`, `first_post_id`, `discussion_open`) VALUES");
  sql = swap(sql, "1, 'visible', 'discussion', 1),", "1, 'visible', 'discussion', 1, 0),");
  sql = swap(sql, "0, 'visible', 'discussion', 4),", "0, 'visible', 'discussion', 4, 1),");
  sql = swap(sql, "0, 'deleted', 'discussion', 6),", "0, 'deleted', 'discussion', 6, 1),");
  sql = swap(sql, "0, 'visible', 'redirect', 0);", "0, 'visible', 'redirect', 0, 1);");
  const { places, posts } = await wouldSend(page, "xenforo", sql);
  assert.deepEqual(places.map(({ name, kind }) => [name, kind]), [["General discussion", "forum"], ["News & Updates", "announcements"]]);
  const locked = Object.fromEntries(posts.filter(({ topicId }) => topicId === null).map(({ sourceId, locked: isLocked }) => [sourceId, isLocked === true]));
  assert.deepEqual(locked, { 1: true, 4: false });
}));

test("Flarum: what people wrote who aren't members any more is all one former member's", () => onAPage("pick-flarum", async (page) => {
  const sql = swap(await fixture("import-flarum", "flarum2-phpmyadmin.sql"), "COMMIT;", [
    "INSERT INTO `flarum_posts` (`id`, `discussion_id`, `number`, `created_at`, `user_id`, `type`, `content`, `edited_at`, `hidden_at`, `is_private`, `created_via`, `created_via_name`) VALUES",
    "(4, 1, 4, '2026-01-01 10:00:00', 99, 'comment', '<t><p>words of nobody</p></t>', NULL, NULL, 0, NULL, NULL),",
    "(5, 1, 5, '2026-01-01 10:01:00', 98, 'comment', '<t><p>words of somebody else</p></t>', NULL, NULL, 0, NULL, NULL);", "COMMIT;",
  ].join("\n"));
  const { members, posts } = await wouldSend(page, "flarum", sql);
  const [one, other] = ["4", "5"].map((id) => posts.find(({ sourceId }) => sourceId === id).authorId);
  assert.equal(members.find(({ sourceId }) => sourceId === one)?.displayName, "former member");
  assert.equal(one, other, "and all of them are the same one");
}));

test("Discourse: files behind a link come along, deep headings get as deep as ours go, and only what the page showed is kept", () => onAPage("pick-discourse", async (page) => {
  const ask = (name, ...words) => answerOf(page, "/js/import-readers/discourse-markup.js", name, ...words);
  const sha = "00000000000000000000000000000000000000bb";
  const short = await ask("base62FromSha1", sha);
  const post = await ask("convertDiscourseRaw", `#### deep\n\n###### deeper\n\nthe [plan.pdf|attachment](upload://${short}.pdf) and a [site](https://old.example.com/x)`);
  assert.equal(post.text, "### deep\n\n### deeper\n\nthe plan.pdf and a [site](https://old.example.com/x)");
  assert.deepEqual(post.uploads, [{ sha1: sha, url: null, inline: false, label: "plan.pdf" }]);
  // Pages name a picture by its short name, its long one or its place.
  const picture = await ask("convertDiscourseRaw", `look ![a cat|10x10](upload://${short}.png)`);
  const kept = async (cooked) => (await ask("asPageShowed", picture, cooked)).uploads.length;
  assert.deepEqual([
    await kept(`<p>look <img src="/x.png" data-base62-sha1="${short}"></p>`), await kept(`<p>look <img src="/original/1X/${sha}.png"></p>`), await kept("<p>look</p>"),
  ], [1, 1, 0]);
}));
