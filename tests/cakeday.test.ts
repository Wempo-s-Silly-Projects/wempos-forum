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

// Cakeday (Discourse-parity C9): module "discourse-cakeday", off by default.
// Posts carry a server boolean (the join time stays on the server); the
// profile checks its already-public join date with the same UTC rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { CAKEDAY_MODULE, cakedayOn, createCakedayBadge, isCakeday } from "#client/cakeday.js";

const DAY = 86400;

test("isCakeday: same UTC month and day, a year or more in", () => {
  const now = new Date("2026-12-16T15:00:00Z");
  assert.equal(isCakeday("2025-12-16T01:00:00Z", now), true);
  assert.equal(isCakeday("2020-12-16T23:59:59Z", now), true);
  assert.equal(isCakeday("2026-12-16T00:00:00Z", now), false, "joining today isn't a cakeday");
  assert.equal(isCakeday("2025-12-15T23:59:59Z", now), false);
  assert.equal(isCakeday("2025-12-17T00:00:00Z", now), false);
  assert.equal(isCakeday("nope", now), false);
  assert.equal(isCakeday(null, now), false);
});

test("isCakeday: a 29 February join counts on 1 March in other years only (as in Discourse)", () => {
  assert.equal(isCakeday("2024-02-29T10:00:00Z", new Date("2025-03-01T10:00:00Z")), true);
  assert.equal(isCakeday("2024-02-29T10:00:00Z", new Date("2025-02-28T10:00:00Z")), false);
  assert.equal(isCakeday("2024-02-29T10:00:00Z", new Date("2028-03-01T10:00:00Z")), false);
  assert.equal(isCakeday("2024-02-29T10:00:00Z", new Date("2028-02-29T10:00:00Z")), true);
});

test("the badge is textContent only and translated; off unless the shell names the module", () => {
  const doc = makeFakeDocument();
  const badge = createCakedayBadge(doc, (key) => "[" + key + "]");
  assert.equal(badge.textContent, "\u{1F382}");
  assert.equal(badge.getAttribute("title"), "[cakeday.title]");
  assert.equal(cakedayOn(doc), false);
  assert.equal(CAKEDAY_MODULE, "discourse-cakeday");
});

test("posts carry author.cakeday from SQL, never the join time", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const viewer = await seedUser(env.__sqlite, { username: "cakeviewer" });
  const veteran = await seedUser(env.__sqlite, { username: "cakeveteran" });
  const fresh = await seedUser(env.__sqlite, { username: "cakefresh" });
  const nowSec = Math.floor(Date.now() / 1000);
  const today = new Date();
  // Same UTC date last year (on a real 29 February, last year has none: skip).
  if (today.getUTCMonth() === 1 && today.getUTCDate() === 29) return;
  const lastYear = Math.floor(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), today.getUTCDate(), 0, 30) / 1000);
  const setJoined = (id: number, at: number) => env.__sqlite.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(at, id);
  setJoined(veteran, lastYear);
  setJoined(fresh, nowSec - 3 * DAY);
  const vPost = seedPost(env.__sqlite, { authorId: veteran, body: "it me, a veteran" });
  const fPost = seedPost(env.__sqlite, { authorId: fresh, body: "hi i'm new" });
  const session = forgeSession(env.__sqlite, viewer);
  type PostBody = { post?: { author: { cakeday?: unknown } }; author: { cakeday?: unknown } };
  const vBody = await (await call(env, "/api/posts/" + vPost, { session })).json<PostBody>();
  const fBody = await (await call(env, "/api/posts/" + fPost, { session })).json<PostBody>();
  const vAuthor = (vBody.post ?? vBody).author;
  const fAuthor = (fBody.post ?? fBody).author;
  assert.equal(vAuthor.cakeday, true);
  assert.equal(fAuthor.cakeday, false);
  for (const author of [vAuthor, fAuthor]) {
    assert.ok(!("joinedAt" in author) && !("createdAt" in author), "no join time on posts");
  }
});
