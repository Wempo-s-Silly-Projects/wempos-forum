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

// Ready-made files on a self-hosted forum, from start to finish: a real
// server, its own database, and nothing taken over by a stand-in.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createSession } from "../api/core/auth.js";
import { startForum } from "../deploy/host/server.js";
import { SqliteD1 } from "../deploy/host/sqlite-d1.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const NOW = Math.floor(Date.now() / 1000);

async function until(what, isTrue) {
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    if (await isTrue()) return;
    await wait(50);
  }
  assert.fail(`waited 20 seconds for ${what}`);
}

test("READY_PAGES=on: pages become files, and a deleted post leaves them", async (t) => {
  const data = mkdtempSync(join(tmpdir(), "forum-ready-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  writeFileSync(join(data, "forum.env"), "CAPTCHA=off\nPORT=0\nREADY_PAGES=on\n");
  writeFileSync(join(data, "secrets.env"), "PASSWORD_PEPPER=made-up-for-this-test-only\n");
  const before = { FORUM_DATA: process.env.FORUM_DATA, PORT: process.env.PORT };
  Object.assign(process.env, { FORUM_DATA: data, PORT: "0" });
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const forum = await startForum(ROOT);
  t.after(() => forum.close());
  const database = new SqliteD1(join(data, "forum.sqlite"));
  t.after(() => database.close());
  const run = (sql, ...values) => database.prepare(sql).bind(...values).run();
  await run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (1, 'Ann', 'ann', 's', 'h', ?)", NOW - 1000);
  await run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (1, 'CA', '', '18+', ?)", NOW);
  for (const id of [10, 20]) await run("INSERT INTO posts (id, author_id, body, board, visibility, created_at, last_activity_at) VALUES (?, 1, ?, 'general', 'public', ?, ?)", id, `words of ${id}`, NOW, NOW);
  const { setCookie, csrfToken } = await createSession(new Request(forum.url), { FORUM_DB: database, PASSWORD_PEPPER: "made-up-for-this-test-only" }, 1);
  const headers = { Origin: forum.url, "Sec-Fetch-Site": "same-origin", Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken };

  const page = async (path) => { const answer = await fetch(forum.url + path); return { status: answer.status, text: await answer.text() }; };
  const isFile = async (path) => (await page(path)).text.includes('<meta name="ready"');
  const liked = await fetch(forum.url + "/api/posts/10/bookmark", { method: "PUT", headers });
  assert.equal(liked.status, 200, await liked.text());
  await until("a file of the thread", () => isFile("/posts/10"));
  assert.ok(await isFile("/"));
  assert.match((await page("/")).text, /words of 20/);

  const began = Date.now();
  const deleted = await fetch(forum.url + "/api/posts/10", { method: "DELETE", headers });
  assert.equal(deleted.status, 200, await deleted.text());
  await until("the post to go", async () => { return !(await page("/")).text.includes("words of 10") && !(await page("/posts/10")).text.includes("words of 10"); });
  t.diagnostic(`gone after ${Date.now() - began} ms`);
  assert.ok(!(await isFile("/posts/10")));
});
