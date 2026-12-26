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

// D1 counts meta.changes as SQLite's total_changes() delta, so trigger and
// cascade rows are counted too (api/core/write-result.ts). The stand-in must
// count the same way, or the suite can't see the false "your post didn't go
// up" / "couldn't find that post." errors that 0116's triggers caused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { seedPost, seedUser } from "./helpers/seed.ts";
import { wroteRow } from "../api/core/write-result.ts";

const LIBSQL = process.env.FORUM_TEST_DRIVER === "libsql";

test("the stand-in D1 counts the guest-cache trigger row like hosted D1", { skip: LIBSQL && "libSQL reports sqlite3_changes()" }, async () => {
  const env = makeEnv();
  const authorId = await seedUser(env.__sqlite, { username: "counter" });
  const postId = seedPost(env.__sqlite, { authorId, body: "before" });
  const edit = await env.FORUM_DB.prepare("UPDATE posts SET body = ? WHERE id = ?").bind("after", postId).run();
  assert.equal(edit.meta.changes, 2, "the post row plus guest_cache_gen_post_update's row");
  assert.equal(wroteRow(edit), true);
  const miss = await env.FORUM_DB.prepare("UPDATE posts SET body = ? WHERE id = ?").bind("x", postId + 999).run();
  assert.equal(miss.meta.changes, 0, "no row hit means no trigger fired");
  assert.equal(wroteRow(miss), false);
});

test("wroteRow: at least one changed row is a hit; 0, missing or junk is a miss", () => {
  assert.equal(wroteRow({ meta: { changes: 1 } }), true);
  assert.equal(wroteRow({ meta: { changes: 7 } }), true);
  assert.equal(wroteRow({ meta: { changes: 0 } }), false);
  assert.equal(wroteRow({ meta: {} }), false);
  assert.equal(wroteRow(null), false);
  assert.equal(wroteRow({ meta: { changes: "nope" } }), false);
});
