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

import assert from "node:assert/strict";
import { test } from "node:test";
import { fanOutStatements, handleNotificationsRoutes, notificationBatchStatements, unreadCount } from "../api/notifications.js";
import { maskedExcerpt, maskSpoilers, SPOILER_MASK } from "../api/core/spoilers.js";
import { plainWords } from "../public/js/shared/markdown-core.js";
import { createSession } from "../api/core/auth.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

function forum() {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [id, name] of [[1, "ann"], [2, "bob"], [3, "cy"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', ?)", id, name, name, NOW);
  }
  run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (1, 1, NULL, 'root', ?)", NOW);
  run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (2, 2, 1, 'hi ||secret|| there', ?)", NOW);
  return { env, run };
}

async function as(env, userId, path, method = "GET", body) {
  const minted = await createSession(new Request(ORIGIN), env, userId);
  const headers = { Cookie: minted.setCookie.split(";")[0], Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "X-CSRF-Token": minted.csrfToken, "Content-Type": "application/json" };
  const request = new Request(ORIGIN + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const response = await handleNotificationsRoutes(request, env, new URL(request.url), path, method);
  return response && response.json();
}

test("spoilers are masked in previews, never inside code", () => {
  assert.equal(maskSpoilers("a ||b|| c"), `a ${SPOILER_MASK} c`);
  assert.equal(maskSpoilers("`||b||`"), "`||b||`");
  assert.equal(maskSpoilers("```\n||b||\n```"), "```\n||b||\n```");
  assert.equal(maskedExcerpt("ab😀", 3), "ab…");
});

test("a reply notifies the parent's author once and lists with a masked preview", async () => {
  const { env } = forum();
  const database = env.FORUM_DB;
  assert.deepEqual(notificationBatchStatements(database, 2, 2, 1, 2, NOW), []);
  await database.batch(notificationBatchStatements(database, 1, 2, 1, 2, NOW));
  await database.batch(notificationBatchStatements(database, 1, 2, 1, 2, NOW));
  const { notifications } = await as(env, 1, "/api/me/notifications");
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].postPreview, `hi ${SPOILER_MASK} there`);
  assert.equal(await unreadCount(env, 1), 1);
  await as(env, 1, "/api/me/notifications/read-all", "POST");
  assert.equal(await unreadCount(env, 1), 0);
});

test("muting a kind skips the insert; a blocked actor's label row hides", async () => {
  const { env, run } = forum();
  assert.deepEqual((await as(env, 3, "/api/me/notification-prefs", "PUT", { muted: ["mention"] })).muted, ["mention"]);
  await env.FORUM_DB.batch(fanOutStatements(env.FORUM_DB, [3], { targetPostId: 1, replyId: 2, now: NOW, kind: "mention", label: "x" }));
  assert.equal(await unreadCount(env, 3), 0);
  // The chat is gone, its old notices aren't.
  run("INSERT INTO notifications (user_id, label, created_at) VALUES (1, 'You were mentioned by cy in chat', ?)", NOW);
  assert.equal(await unreadCount(env, 1), 1);
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (1, 3, ?)", NOW);
  assert.equal(await unreadCount(env, 1), 0);
  assert.equal(await unreadCount(env, 1, "admin"), 1);
});

test("a post on one line keeps its words, loses the marks and keeps spoilers covered", () => {
  assert.equal(plainWords("## hi\nit has **bold** and *soft* `code`\n\n- one\n- a [link](https://example.com)\n> said"), "hi it has bold and soft code one a link said");
  assert.equal(plainWords("a ||secret|| here"), `a ${SPOILER_MASK} here`);
  assert.equal(plainWords("cut in the **mid"), "cut in the **mid");
});
