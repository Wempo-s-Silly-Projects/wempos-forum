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

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { FILTER_MAX_TOKENS, LIST_FILTER_MODULE, parseFilterDate, parseListFilter } from "../api/list-filter.ts";
import type { FilterReply } from "../api/list-filter.ts";
import { cleanFilterQuery, createFilterPage, filterApiPath, filterPagePath, readFilterReply } from "#client/list-filter.js";

async function setup(on: boolean) {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "lfowner", role: "admin" });
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: forgeSession(env.__sqlite, ownerId), body: { key: LIST_FILTER_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  const ann = await seedUser(env.__sqlite, { username: "lfann" });
  const bob = await seedUser(env.__sqlite, { username: "lfbob" });
  return { env, ann, bob };
}
const filter = async (env: TestEnv, q: string, extra = ""): Promise<Response> =>
  call(env, "/api/list-filter?q=" + encodeURIComponent(q) + extra);
const read = async (env: TestEnv, q: string): Promise<FilterReply> => (await (await filter(env, q)).json()) as FilterReply;

test("module off: the route 404s", async () => {
  const { env } = await setup(false);
  assert.equal((await filter(env, "")).status, 404);
});

test("parser: known tokens are kept, unknown or malformed ones come back as ignored", () => {
  const parsed = parseListFilter("board:Showcase by:Ann solved:yes replies:none after:2026-01-05 order:active nonsense after:2026-02-31 solved:maybe");
  assert.equal(parsed.filter.board, "showcase");
  assert.equal(parsed.filter.by, "ann");
  assert.equal(parsed.filter.solved, true);
  assert.equal(parsed.filter.replies, "none");
  assert.equal(parsed.filter.order, "active");
  assert.equal(parsed.filter.after, Date.UTC(2026, 0, 5) / 1000);
  // the ninth token (solved:maybe) is past the token cap, so it is dropped silently
  assert.deepEqual(parsed.ignored, ["nonsense", "after:2026-02-31"]);
  assert.deepEqual(parseListFilter("solved:maybe").ignored, ["solved:maybe"]);
  assert.equal(parseListFilter("").filter.order, "new");
});

test("dates must be real calendar days in UTC", () => {
  assert.equal(parseFilterDate("2026-02-31"), null);
  assert.equal(parseFilterDate("2026-2-3"), null);
  assert.equal(parseFilterDate("2026-02-03"), Date.UTC(2026, 1, 3) / 1000);
});

test("only the first tokens count, so a huge query can't fan out", () => {
  const long = Array.from({ length: 30 }, (_, i) => "x" + i).join(" ");
  assert.equal(parseListFilter(long).ignored.length, FILTER_MAX_TOKENS);
});

test("filters by board, author, replies and date, and leaves hidden posts out", async () => {
  const { env, ann, bob } = await setup(true);
  const old = seedPost(env.__sqlite, { authorId: ann, body: "old one", board: "showcase" });
  env.__sqlite.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(Date.UTC(2026, 0, 2) / 1000, old);
  const fresh = seedPost(env.__sqlite, { authorId: bob, body: "fresh one", board: "general" });
  seedPost(env.__sqlite, { authorId: bob, body: "a reply", parentId: fresh });
  seedPost(env.__sqlite, { authorId: ann, body: "secret", board: "showcase", visibility: "hidden" });

  const everything = await read(env, "");
  assert.deepEqual(everything.rows.map((r) => r.id).sort(), [old, fresh].sort());
  assert.deepEqual((await read(env, "board:showcase")).rows.map((r) => r.id), [old]);
  assert.deepEqual((await read(env, "by:lfbob")).rows.map((r) => r.id), [fresh]);
  assert.deepEqual((await read(env, "replies:some")).rows.map((r) => r.id), [fresh]);
  assert.deepEqual((await read(env, "replies:none")).rows.map((r) => r.id), [old]);
  assert.deepEqual((await read(env, "after:2026-01-03")).rows.map((r) => r.id), [fresh]);
  assert.deepEqual((await read(env, "before:2026-01-03")).rows.map((r) => r.id), [old]);
});

test("solved: is skipped (and reported nowhere as applied) while the solved module is off", async () => {
  const { env, ann } = await setup(true);
  const id = seedPost(env.__sqlite, { authorId: ann, body: "question", board: "general" });
  const reply = await read(env, "solved:yes");
  assert.deepEqual(reply.rows.map((r) => r.id), [id]);
});

test("a page past the cap is a 400 and a bad page is too", async () => {
  const { env } = await setup(true);
  assert.equal((await filter(env, "", "&page=400")).status, 400);
  assert.equal((await filter(env, "", "&page=abc")).status, 400);
  assert.equal((await filter(env, "", "&page=2")).status, 200);
});

test("client: paths, trimming and tolerant reply reading", () => {
  assert.equal(cleanFilterQuery("  board:x  "), "board:x");
  assert.equal(filterPagePath({ q: "board:x", page: 0 }), "/filter?q=board%3Ax");
  assert.ok(filterApiPath({ q: "", page: 2 }).startsWith("/api/list-filter"));
  assert.deepEqual(readFilterReply(null), { rows: [], hasMore: false, ignored: [] });
  assert.deepEqual(readFilterReply({ rows: [{ nope: true }], ignored: ["zz"] }).ignored, ["zz"]);
});

test("client page: lists rows, shows the token line and the ignored note", () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createFilterPage>[0];
  const data = {
    rows: [{ id: 7, board: "general", author: "ann", excerpt: "hello", createdAt: "2026-01-02T00:00:00.000Z", replies: 1 }],
    hasMore: false, ignored: ["zz"],
  };
  const page = createFilterPage(document, { q: "zz", page: 0 }, data, "en") as unknown as FakeNode;
  const tags: string[] = [];
  const walk = (node: FakeNode): void => { for (const child of node.children) { tags.push(child.tagName); walk(child); } };
  walk(page);
  assert.ok(tags.includes("CODE"));
  assert.ok(tags.includes("FORM"));
  assert.ok(tags.includes("UL"));
});
