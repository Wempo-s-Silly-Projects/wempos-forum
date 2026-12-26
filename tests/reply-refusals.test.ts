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

// What a refused reply says: a ban is called a ban, and a block never is
// (it used to tell people the author was banned when the two of them had
// one blocking the other).

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";

async function setup() {
  const env = makeEnv({ CAPTCHA: "off" });
  const db = env.__sqlite;
  const author = await seedUser(db, { username: "author" });
  const replier = await seedUser(db, { username: "replier" });
  const root = seedPost(db, { authorId: author, body: "a post to answer" });
  const session = forgeSession(db, replier);
  const reply = async () => {
    const response = await call(env, `/api/posts/${root}/replies`, { method: "POST", session, body: { body: "hi there" } });
    const { code } = await response.json<{ code?: string }>();
    return [response.status, code];
  };
  const block = (from: number, to: number) =>
    db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(from, to);
  return { db, author, replier, reply, block };
}

test("a block in either direction reads as a missing post, not as a ban", async () => {
  for (const authorBlocks of [true, false]) {
    const { author, replier, reply, block } = await setup();
    if (authorBlocks) block(author, replier); else block(replier, author);
    assert.deepEqual(await reply(), [404, "post_not_found"]);
  }
});

test("a banned author's post still says so", async () => {
  const { db, author, reply } = await setup();
  db.prepare("INSERT INTO bans (user_id, reason, created_at, created_by) VALUES (?, 'x', 1, ?)").run(author, author);
  assert.deepEqual(await reply(), [400, "replies_closed_banned"]);
});
