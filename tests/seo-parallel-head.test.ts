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

// Site health 2026-12-16: a thread page's head read goes out alongside the
// branding read instead of after it, and still answers only for a thread
// canViewPost lets through.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withPageHead } from "../api/seo.ts";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { seedPost, seedUser } from "./helpers/seed.ts";

const SHELL = '<html><head><title>x</title><meta name="description" content="d"></head>' +
  '<body><h1 class="visually-hidden" data-i18n="shell.tagline">t</h1></body></html>';

function watchPrepare(env: TestEnv): string[] {
  const seen: string[] = [];
  const prepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
  env.FORUM_DB.prepare = (sql: string) => { seen.push(sql); return prepare(sql); };
  return seen;
}

test("the post row read starts before the branding read settles", async () => {
  const env = makeEnv({ SITE_ORIGIN: "https://forum.example" });
  const authorId = await seedUser(env.__sqlite, { username: "speedy" });
  const postId = seedPost(env.__sqlite, { authorId, body: "Fast heads\n\nthe body of a quick thread" });
  const seen = watchPrepare(env);
  type Branding = { readonly name?: string; readonly tagline?: string };
  let settle: (value: Branding) => void = () => {};
  const branding = new Promise<Branding>((resolve) => { settle = resolve; });
  const pending = withPageHead(SHELL, new Request("https://forum.example/posts/" + postId), env,
    new URL("https://forum.example/posts/" + postId), branding);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(seen.some((sql) => /FROM posts/i.test(sql)), "the thread row was asked for while branding was in flight");
  settle({});
  const html = await pending;
  assert.match(html, /<title>Fast heads — /);
  assert.match(html, /server-thread-title">Fast heads</);
});

test("a hidden thread still gets the generic, noindexed head", async () => {
  const env = makeEnv({ SITE_ORIGIN: "https://forum.example" });
  const authorId = await seedUser(env.__sqlite, { username: "quiet" });
  const postId = seedPost(env.__sqlite, { authorId, body: "secret words here", visibility: "hidden" });
  const html = await withPageHead(SHELL, new Request("https://forum.example/posts/" + postId), env,
    new URL("https://forum.example/posts/" + postId), Promise.resolve({}));
  assert.match(html, /name="robots" content="noindex"/);
  assert.doesNotMatch(html, /secret words/);
});

test("a failed branding read rejects without leaving an unhandled thread read", async () => {
  const env = makeEnv({ SITE_ORIGIN: "https://forum.example" });
  env.FORUM_DB.prepare = () => { throw new Error("db down"); };
  await assert.rejects(withPageHead(SHELL, new Request("https://forum.example/posts/1"), env,
    new URL("https://forum.example/posts/1"), Promise.reject(new Error("branding down"))), /branding down/);
});
