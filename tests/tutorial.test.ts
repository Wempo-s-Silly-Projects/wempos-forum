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
import type { ForgedSession } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { TUTORIAL_MODULE, TUTORIAL_PATH, TUTORIAL_STEPS, tutorialState } from "../api/tutorial.ts";
import { createTutorialPanel, readTutorial } from "#client/tutorial.js";

interface Seeded { env: TestEnv; memberId: number; otherId: number; member: ForgedSession }
interface Answer { steps: { id: string; done: boolean }[]; done: number; total: number }

async function setup(on: boolean): Promise<Seeded> {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "tuowner", role: "admin" });
  const memberId = await seedUser(env.__sqlite, { username: "tumember" });
  const otherId = await seedUser(env.__sqlite, { username: "tuother" });
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: forgeSession(env.__sqlite, ownerId), body: { key: TUTORIAL_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  return { env, memberId, otherId, member: forgeSession(env.__sqlite, memberId) };
}
const read = async (s: Seeded): Promise<Answer> => {
  const res = await call(s.env, TUTORIAL_PATH, { session: s.member });
  assert.equal(res.status, 200);
  return (await res.json()) as Answer;
};
const doneIds = (a: Answer): string[] => a.steps.filter((x) => x.done).map((x) => x.id);

test("module off: 404", async () => {
  const s = await setup(false);
  assert.equal((await call(s.env, TUTORIAL_PATH, { session: s.member })).status, 404);
});

test("signed out is refused", async () => {
  const s = await setup(true);
  assert.equal((await call(s.env, TUTORIAL_PATH)).status, 401);
});

test("only GET is allowed", async () => {
  const s = await setup(true);
  assert.equal((await call(s.env, TUTORIAL_PATH, { method: "POST", session: s.member, body: {} })).status, 405);
});

test("a new member has nothing ticked", async () => {
  const s = await setup(true);
  const a = await read(s);
  assert.equal(a.total, TUTORIAL_STEPS.length);
  assert.equal(a.done, 0);
  assert.deepEqual(a.steps.map((x) => x.id), [...TUTORIAL_STEPS]);
});

test("bio and avatar tick their steps", async () => {
  const s = await setup(true);
  s.env.__sqlite.prepare("UPDATE users SET bio = ?, avatar_mime = ?, avatar_data = x'00', avatar_updated_at = 1, avatar_version = '1', avatar_status = 'approved' WHERE id = ?").run("  hi  ", "image/png", s.memberId);
  assert.deepEqual(doneIds(await read(s)), ["bio", "avatar"]);
  s.env.__sqlite.prepare("UPDATE users SET bio = ? WHERE id = ?").run("   ", s.memberId);
  assert.deepEqual(doneIds(await read(s)), ["avatar"]);
});

test("post, reply and bookmark tick their steps", async () => {
  const s = await setup(true);
  const root = seedPost(s.env.__sqlite, { authorId: s.memberId, body: "my first post" });
  assert.deepEqual(doneIds(await read(s)), ["post"]);
  seedPost(s.env.__sqlite, { authorId: s.memberId, body: "a reply", parentId: root });
  s.env.__sqlite.prepare("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)").run(s.memberId, root, Date.now());
  const a = await read(s);
  assert.deepEqual(doneIds(a), ["post", "reply", "bookmark"]);
  assert.equal(a.done, 3);
});

test("other people's posts and hidden posts don't count", async () => {
  const s = await setup(true);
  const theirs = seedPost(s.env.__sqlite, { authorId: s.otherId, body: "not mine" });
  seedPost(s.env.__sqlite, { authorId: s.otherId, body: "their reply", parentId: theirs });
  seedPost(s.env.__sqlite, { authorId: s.memberId, body: "hidden one", visibility: "hidden" });
  assert.deepEqual(doneIds(await read(s)), []);
});

test("tutorialState counts done steps", () => {
  const a = tutorialState({ bio: true, avatar: false, post: true, reply: false, bookmark: false });
  assert.equal(a.done, 2);
  assert.equal(a.total, 5);
});

test("client readTutorial drops steps it has no label for and bad rows", () => {
  const view = readTutorial({ steps: [{ id: "bio", done: true }, { id: "mystery", done: true }, { done: true }, null, { id: "post", done: "yes" }] });
  assert.deepEqual(view.steps, [{ id: "bio", done: true }, { id: "post", done: false }]);
  assert.equal(view.done, 1);
  assert.equal(readTutorial(null).total, 0);
});

const texts = (n: FakeNode, out: string[] = []): string[] => { if (n.textContent) out.push(String(n.textContent)); for (const c of n.children) texts(c, out); return out; };

test("client panel shows ticks, circles and the all-done line", () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createTutorialPanel>[1];
  const some = createTutorialPanel({ steps: [{ id: "bio", done: true }, { id: "post", done: false }] }, document) as unknown as FakeNode;
  const lines = texts(some);
  assert.ok(lines.some((l) => l.startsWith("✓ ")));
  assert.ok(lines.some((l) => l.startsWith("○ ")));
  assert.ok(!lines.some((l) => l.includes("tutorial.allDone")));
  const all = createTutorialPanel({ steps: TUTORIAL_STEPS.map((id) => ({ id, done: true })) }, document) as unknown as FakeNode;
  assert.ok(texts(all).some((l) => l.includes("tutorial.allDone")));
});
