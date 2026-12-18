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

// Honest validators for crawlers (2026-12-17, after Cloudflare's crawl-waste
// study): Worker-built discovery documents and markdown renderings carry an
// ETag hashed from the exact body, so it only changes when the content does,
// and a matching If-None-Match gets a body-less 304.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, seedPost, seedUser } from "./helpers/seed.ts";

const MD = { Accept: "text/markdown" };

async function seeded() {
  const env = makeEnv({ SITE_ORIGIN: "https://wempos-forum.com", CAPTCHA: "off" });
  const authorId = await seedUser(env.__sqlite, { username: "etaggy" });
  const postId = seedPost(env.__sqlite, { authorId, body: "first words" });
  return { env, authorId, postId };
}

async function revalidates(env: TestEnv, path: string, headers: Readonly<Record<string, string>> = {}) {
  const first = await call(env, path, { headers });
  assert.equal(first.status, 200, path);
  const etag = first.headers.get("ETag");
  assert.match(etag || "", /^W\/"[0-9a-f]{32}"$/, path + " has a content-hash ETag");
  const again = await call(env, path, { headers: { ...headers, "If-None-Match": String(etag) } });
  assert.equal(again.status, 304, path + " answers a matching If-None-Match with 304");
  assert.equal(await again.text(), "", path + " 304 has no body");
  assert.equal(again.headers.get("ETag"), etag);
  assert.match(again.headers.get("Cache-Control") || "", /^public/, path + " 304 keeps its cache policy");
  const reload = await call(env, path, { headers: { ...headers, "If-None-Match": String(etag), "Cache-Control": "no-cache" } });
  assert.equal(reload.status, 200, path + " a no-cache reload never 304s");
  return etag;
}

test("robots.txt, sitemap and markdown pages revalidate with ETag + 304", async () => {
  const { env, postId } = await seeded();
  await revalidates(env, "/robots.txt");
  await revalidates(env, "/sitemap.xml");
  await revalidates(env, "/openapi.json");
  await revalidates(env, "/", MD);
  await revalidates(env, "/posts/" + postId, MD);
});

test("the ETag follows the content, not the time it was built", async () => {
  const { env, authorId } = await seeded();
  const before = await revalidates(env, "/sitemap.xml");
  assert.equal(await revalidates(env, "/sitemap.xml"), before, "same content, same ETag");
  seedPost(env.__sqlite, { authorId, body: "a brand new thread" });
  const after = (await call(env, "/sitemap.xml")).headers.get("ETag");
  assert.notEqual(after, before, "new content, new ETag");
  const stale = await call(env, "/sitemap.xml", { headers: { "If-None-Match": String(before) } });
  assert.equal(stale.status, 200, "an old ETag gets the new body");
});

test("404 renderings carry no validator", async () => {
  const { env } = await seeded();
  const missing = await call(env, "/posts/987654", { headers: MD });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("ETag"), null);
});
