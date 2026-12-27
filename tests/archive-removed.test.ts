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

// The public "Deleted posts" archive page is gone (owner call, 2026-12-15):
// no /archive route, no nav entry, no GET /api/archive. Since
// 2026-12-26 a deletion keeps no copy of the text or the names either. All it
// can leave in post_archive is an empty marker with the idempotency key, so a
// retried create of a deleted post still answers 410.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { routeForPath, ROUTE_NAMES } from "#client/router.js";
import { throwIfArchivedIdempotencyKey } from "../api/posts-write.ts";
import { NAV_ITEMS } from "#client/nav-items.js";

test("the archive page and its API are gone", async () => {
  const env = makeEnv();
  assert.equal((await call(env, "/api/archive")).status, 404);
  assert.equal((await call(env, "/api/archive?before=5")).status, 404);
  assert.equal(routeForPath("/archive", "").name, "not-found");
  assert.ok(!ROUTE_NAMES.includes("archive"));
  assert.ok(!NAV_ITEMS.some((entry) => entry.id === "archive" || entry.href === "/archive"));
});

test("deleting a post keeps no copy of its text or names", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "alice" });
  const session = forgeSession(db, alice);
  const plain = seedPost(db, { authorId: alice, body: "PLAINGONETXT" });
  const keyed = seedPost(db, { authorId: alice, body: "KEYEDGONETXT" });
  db.prepare("UPDATE posts SET idempotency_key = 'retry-key-1', idempotency_fingerprint = 'print' WHERE id = ?").run(keyed);
  for (const postId of [plain, keyed]) {
    assert.equal((await call(env, "/api/posts/" + postId, { method: "DELETE", session })).status, 200);
  }
  const rows = db.prepare(
    "SELECT original_post_id, author_name, body, board, deleted_by_name, idempotency_key, visibility, deleted_because FROM post_archive",
  ).all().map((row) => ({ ...row }));
  assert.deepEqual(rows, [{
    original_post_id: keyed, author_name: "removed", body: "", board: null, deleted_by_name: null,
    idempotency_key: "retry-key-1", visibility: "hidden", deleted_because: "post-delete",
  }]);
});

test("a retry of a post that was deleted still gets 'deleted since' instead of posting again", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "alice" });
  const postId = seedPost(db, { authorId: alice, body: "first send" });
  db.prepare("UPDATE posts SET idempotency_key = 'retry-key-2' WHERE id = ?").run(postId);
  assert.equal((await call(env, "/api/posts/" + postId, { method: "DELETE", session: forgeSession(db, alice) })).status, 200);
  await assert.rejects(
    throwIfArchivedIdempotencyKey(env.FORUM_DB, alice, "retry-key-2"),
    (error: unknown) => (error as { status?: number }).status === 410,
  );
});
