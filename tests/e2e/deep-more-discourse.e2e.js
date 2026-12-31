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

// What the page makes of a Discourse backup before anything goes up: edits,
// closed and archived topics, polls, and every address a post had there.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { copyBlock, tarArchive } from "../fixtures/import-discourse/helpers.js";
import { closeBrowser } from "./browser.js";
import { onAPage } from "./deep-page1-kit.js";

after(closeBrowser);

const AT = "2024-03-01 09:00:00";
const LATER = "2024-03-02 10:30:00";
const seconds = (when) => Date.parse(`${when.replace(" ", "T")}Z`) / 1000;

function backup() {
  const post = (id, topic, number, raw, changed = AT) => [id, 1, topic, number, raw, `<p>${raw}</p>`, AT, changed, null, null, false, 1];
  const topic = (id, title, more = {}) => [id, title, title.replaceAll(" ", "-"), 10, "regular", true, null, null, more.closed ?? false, more.archived ?? false];
  const dump = [
    copyBlock("posts", ["id", "user_id", "topic_id", "post_number", "raw", "cooked", "created_at", "updated_at", "reply_to_post_number", "deleted_at", "hidden", "post_type"], [
      post(1000, 100, 1, "an open talk"), post(1001, 100, 2, "changed my mind", LATER),
      post(1002, 101, 1, "a closed talk"), post(1003, 102, 1, "an archived talk"), post(1004, 100, 3, "[poll]\n* tea\n* coffee\n[/poll]\n\nwhat do you drink?"),
    ]),
    copyBlock("categories", ["id", "name", "slug", "parent_category_id", "read_restricted"], [[10, "Garden", "garden", null, false]]),
    copyBlock("topics", ["id", "title", "slug", "category_id", "archetype", "visible", "deleted_at", "pinned_at", "closed", "archived"],
      [topic(100, "open talk"), topic(101, "closed talk", { closed: true }), topic(102, "old talk", { archived: true })]),
    copyBlock("users", ["id", "username", "name", "created_at", "staged", "active"], [[1, "alice", "Alice A", AT, false, true]]),
    copyBlock("site_settings", ["id", "name", "data_type", "value"], [[1, "title", 1, "Test"]]),
  ].join("");
  return tarArchive([{ name: "dump.sql", data: Buffer.from(dump) }]);
}

test("a Discourse backup: when a post was changed, which talks are closed, the poll that can't come, and the addresses they had", () => onAPage("more-discourse", async (page) => {
  const { posts, missing } = await page.evaluate(async (bytes) => {
    const { readDiscourse } = await import("/js/import-readers/discourse.js");
    const all = { posts: [], missing: [] };
    for await (const batch of readDiscourse(async function* read() { yield new Uint8Array(bytes); }, { batchSize: 50 })) {
      all.posts.push(...batch.posts);
      all.missing.push(...batch.missing);
    }
    return all;
  }, [...backup()]);
  const byId = new Map(posts.map((post) => [post.sourceId, post]));
  const each = (what) => ["1000", "1001", "1002", "1003"].map((id) => what(byId.get(id)));
  assert.deepEqual(each(({ editedAt }) => editedAt), [undefined, seconds(LATER), undefined, undefined], "only the changed one is marked as changed");
  assert.deepEqual(each(({ locked }) => Boolean(locked)), [false, false, true, true], "closed and archived both mean nobody answers any more");
  assert.deepEqual(each(({ oldPaths }) => oldPaths), [
    ["/t/open-talk/100", "/t/100", "/t/open-talk/100/1"], ["/t/open-talk/100/2"],
    ["/t/closed-talk/101", "/t/101", "/t/closed-talk/101/1"], ["/t/old-talk/102", "/t/102", "/t/old-talk/102/1"],
  ], "a talk by its number, a post by its number in the talk");
  assert.match(byId.get("1004").body, /what do you drink\?/);
  assert.deepEqual(missing.filter(({ sourceId }) => sourceId === "1004").map(({ kind, reason, place }) => [kind, reason, place]), [["other", "poll", "Garden"]], "the owner reads that a poll stayed behind");
}));
