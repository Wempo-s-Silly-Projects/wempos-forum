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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Cloudflare Search for Agents hint (2026-12-16): with AGENT_SEARCH="on" the
// Worker-made markdown pages and llms.txt point agents at /.well-known/search,
// the same front matter Cloudflare's own Markdown for Agents adds. Off by
// default (beta and self-hosted copies have no such endpoint), never on a
// 404, and the login_required gate still refuses guests before any of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";

const ORIGIN = "https://wempos-forum.com";
const MD = { headers: { Accept: "text/markdown" } };
const FRONT = "---\nagent:\n";
const ENDPOINT = "endpoint: \"" + ORIGIN + "/.well-known/search?q={query}\"";

async function seeded(vars = {}) {
  const env = makeEnv({ SITE_ORIGIN: ORIGIN, CAPTCHA: "off", ...vars });
  const authorId = await seedUser(env.__sqlite, { username: "searchy" });
  const postId = seedPost(env.__sqlite, { authorId, body: "hello agents" });
  return { env, postId };
}

test("agent search hint is off unless AGENT_SEARCH is exactly \"on\"", async () => {
  for (const value of [undefined, "", "true", "ON"]) {
    const { env, postId } = await seeded(value === undefined ? {} : { AGENT_SEARCH: value });
    for (const path of ["/", "/posts/" + postId]) {
      const body = await (await call(env, path, MD)).text();
      assert.ok(!body.startsWith("---"), path + " with " + value);
      assert.ok(!body.includes("/.well-known/search"), path + " with " + value);
    }
    const llms = await (await call(env, "/llms.txt")).text();
    assert.ok(!llms.includes("/.well-known/search"), "llms.txt with " + value);
  }
});

test("AGENT_SEARCH=on puts the front matter on home, board and post markdown", async () => {
  const { env, postId } = await seeded({ AGENT_SEARCH: "on" });
  const boardRow = env.__sqlite.prepare("SELECT board FROM posts WHERE id = ?").get(postId);
  for (const path of ["/", "/c/" + boardRow.board, "/posts/" + postId]) {
    const response = await call(env, path, MD);
    assert.equal(response.status, 200, path);
    const body = await response.text();
    assert.ok(body.startsWith(FRONT), path);
    assert.ok(body.includes(ENDPOINT), path);
    assert.ok(body.includes("method: \"GET\""), path);
    assert.match(body, /\n---\n\n\S/, path + ": page body follows the closing fence");
  }
});

test("AGENT_SEARCH=on never decorates a 404", async () => {
  const { env } = await seeded({ AGENT_SEARCH: "on" });
  for (const path of ["/posts/987654", "/c/no-such-board"]) {
    const response = await call(env, path, MD);
    assert.equal(response.status, 404, path);
    assert.ok(!(await response.text()).includes("/.well-known/search"), path);
  }
});

test("AGENT_SEARCH=on lists the search endpoint in llms.txt", async () => {
  const { env } = await seeded({ AGENT_SEARCH: "on" });
  const body = await (await call(env, "/llms.txt")).text();
  assert.match(body, /^- Search \(Markdown results, public posts only\): https:\/\/wempos-forum\.com\/\.well-known\/search\?q=\{query\}$/m);
});

test("login_required still refuses guests the hinted pages", async () => {
  const { env, postId } = await seeded({ AGENT_SEARCH: "on" });
  const ownerId = await seedUser(env.__sqlite, { username: "searchowner", role: "admin" });
  const session = forgeSession(env.__sqlite, ownerId);
  const saved = await call(env, "/api/admin/settings", { method: "PUT", session, body: { key: "login_required", value: true } });
  assert.equal(saved.status, 200);
  for (const [path, options] of [["/", MD], ["/posts/" + postId, MD], ["/llms.txt", {}]]) {
    const response = await call(env, path, options);
    assert.notEqual(response.status, 200, path);
    assert.ok(!(await response.text()).includes("/.well-known/search"), path);
  }
});
