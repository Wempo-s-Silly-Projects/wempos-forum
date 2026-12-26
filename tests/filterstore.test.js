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
import { BUILTIN_FILTER_WORDS, filterWords, handleFilterAdminRoutes } from "../api/filterstore.js";
import { applyWordFilter } from "../api/filter.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

async function call(env, userId, path, method, body) {
  const minted = await createSession(new Request(ORIGIN), env, userId);
  const headers = { Cookie: minted.setCookie.split(";")[0], Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "X-CSRF-Token": minted.csrfToken, "Content-Type": "application/json" };
  const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return (await handleFilterAdminRoutes(request, env, new URL(request.url), path, method)).json();
}

test("admins read, add to and replace the desk list; members can't", async () => {
  const env = testEnv({ FILTERED_WORDS: "fromsecret" });
  env.FORUM_DB.migrate();
  for (const [id, role] of [[1, "member"], [2, "moderator"]]) {
    env.FORUM_DB.prepare("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, ?)").bind(id, "u" + id, "u" + id, NOW, role).runSync();
  }
  env.FORUM_DB.prepare("UPDATE users SET totp_enabled = 1 WHERE role IN ('moderator', 'admin')").bind().runSync();
  await assert.rejects(call(env, 1, "/api/admin/filter", "GET"), (e) => e instanceof HttpError && e.status === 403);
  const first = await call(env, 2, "/api/admin/filter", "GET");
  assert.equal(first.words, "fromsecret");
  assert.deepEqual(await call(env, 2, "/api/admin/filter/entries", "POST", { entries: "FromSecret,newword" }), { added: 1, skipped: 1, totalEntries: 2 });
  assert.deepEqual(await call(env, 2, "/api/admin/filter/entries", "POST", { entries: "NEWWORD" }), { added: 0, skipped: 1, totalEntries: 2 });
  assert.deepEqual(await call(env, 2, "/api/admin/filter", "PUT", { words: "alpha\r\nbeta\n" }), { saved: true, totalEntries: 2 });
  assert.equal((await call(env, 2, "/api/admin/filter", "GET")).source, "database");
  assert.ok(filterWords(env).startsWith("alpha\nbeta\n"));
  assert.ok(BUILTIN_FILTER_WORDS.length > 0);
  assert.equal(applyWordFilter("say alpha", filterWords(env)), "say #####");
});
