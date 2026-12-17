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
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import type { ForgedSession, RequestOptions } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { CLAIM_LEASE_SECONDS, MAX_DRAFT_CHARS, MAX_SHARED_DRAFTS, SHARED_DRAFTS_MODULE, SHARED_DRAFTS_PATH, parseDraftBody, parseDraftBoard } from "../api/shared-drafts.ts";
import { createSharedDraftsPanel, readDrafts } from "#client/shared-drafts.js";

interface Seeded { env: TestEnv; staffId: number; memberId: number; staff: ForgedSession; member: ForgedSession }

async function setup(on: boolean): Promise<Seeded> {
  const env = makeEnv({ CAPTCHA: "off" });
  const staffId = await seedUser(env.__sqlite, { username: "sdstaff", role: "admin" });
  const memberId = await seedUser(env.__sqlite, { username: "sdmember" });
  const staff = forgeSession(env.__sqlite, staffId);
  const member = forgeSession(env.__sqlite, memberId);
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: staff, body: { key: SHARED_DRAFTS_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  return { env, staffId, memberId, staff, member };
}
const send = (s: Seeded, path: string, method: string, body?: unknown, session: ForgedSession | null = s.staff): Promise<Response> => {
  const options: RequestOptions = { method, session };
  if (body !== undefined) options.body = body;
  return call(s.env, path, options);
};
const create = async (s: Seeded, body = "hello team", board?: string): Promise<number> => {
  const res = await send(s, SHARED_DRAFTS_PATH, "POST", board ? { body, board } : { body });
  assert.equal(res.status, 201);
  return ((await res.json()) as { id: number }).id;
};

test("module off: every route 404s", async () => {
  const s = await setup(false);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "GET")).status, 404);
});

test("signed out gets 401 and a member gets 403", async () => {
  const s = await setup(true);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "GET", undefined, null)).status, 401);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "GET", undefined, s.member)).status, 403);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "POST", { body: "x" }, s.member)).status, 403);
});

test("staff can create, list, edit and delete a draft", async () => {
  const s = await setup(true);
  const id = await create(s, "first draft", "General");
  const list = (await (await send(s, SHARED_DRAFTS_PATH, "GET")).json()) as { drafts: { id: number; body: string; board: string | null; author: string | null }[]; max: number };
  assert.equal(list.max, MAX_SHARED_DRAFTS);
  assert.deepEqual(list.drafts.map((d) => [d.id, d.body, d.board, d.author]), [[id, "first draft", "general", "sdstaff"]]);
  assert.equal((await send(s, `${SHARED_DRAFTS_PATH}/${id}`, "PUT", { body: "second draft" })).status, 200);
  const edited = (await (await send(s, SHARED_DRAFTS_PATH, "GET")).json()) as { drafts: { body: string; board: string | null }[] };
  assert.deepEqual([edited.drafts[0]?.body, edited.drafts[0]?.board], ["second draft", null]);
  assert.equal((await send(s, `${SHARED_DRAFTS_PATH}/${id}`, "DELETE")).status, 200);
  assert.equal((await send(s, `${SHARED_DRAFTS_PATH}/${id}`, "DELETE")).status, 404);
  assert.equal((await send(s, `${SHARED_DRAFTS_PATH}/${id}`, "PUT", { body: "gone" })).status, 404);
});

test("bad bodies and boards are 400", async () => {
  const s = await setup(true);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "POST", { body: "   " })).status, 400);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "POST", { body: "x".repeat(MAX_DRAFT_CHARS + 1) })).status, 400);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "POST", { body: "ok", board: "no spaces!" })).status, 400);
});

test("the list is capped: the 51st draft is a 409", async () => {
  const s = await setup(true);
  const at = Math.floor(Date.now() / 1000);
  const insert = s.env.__sqlite.prepare("INSERT INTO shared_drafts (author_id, body, board, created_at, updated_at) VALUES (?, ?, NULL, ?, ?)");
  for (let i = 0; i < MAX_SHARED_DRAFTS; i++) insert.run(s.staffId, `d${i}`, at, at);
  assert.equal((await send(s, SHARED_DRAFTS_PATH, "POST", { body: "one too many" })).status, 409);
});

test("claim: the first claim wins, a second is 409 until the lease runs out, a missing id is 404", async () => {
  const s = await setup(true);
  const id = await create(s, "publish me", "news");
  const first = await send(s, `${SHARED_DRAFTS_PATH}/${id}/claim`, "POST");
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { id, body: "publish me", board: "news" });
  assert.equal((await send(s, `${SHARED_DRAFTS_PATH}/${id}/claim`, "POST")).status, 409);
  s.env.__sqlite.prepare("UPDATE shared_drafts SET claimed_at = claimed_at - ? WHERE id = ?").run(CLAIM_LEASE_SECONDS + 5, id);
  assert.equal((await send(s, `${SHARED_DRAFTS_PATH}/${id}/claim`, "POST")).status, 200);
  assert.equal((await send(s, `${SHARED_DRAFTS_PATH}/9999/claim`, "POST")).status, 404);
});

test("parse helpers trim, cap and check slugs", () => {
  assert.equal(parseDraftBody("  hi  "), "hi");
  assert.equal(parseDraftBody(""), null);
  assert.equal(parseDraftBody(5), null);
  assert.equal(parseDraftBody("x".repeat(MAX_DRAFT_CHARS)), "x".repeat(MAX_DRAFT_CHARS));
  assert.equal(parseDraftBoard(undefined), null);
  assert.equal(parseDraftBoard(""), null);
  assert.equal(parseDraftBoard(" Meta "), "meta");
  assert.equal(parseDraftBoard("bad slug"), false);
  assert.equal(parseDraftBoard(3), false);
});

test("client readDrafts drops junk rows and defaults max", () => {
  const view = readDrafts({ drafts: [{ id: 1, body: "a", board: "b", author: "x" }, { id: "no", body: "c" }, { id: 2, body: 9 }, { id: 3, body: "d", board: "" }] });
  assert.deepEqual(view, { drafts: [{ id: 1, body: "a", board: "b", author: "x" }, { id: 3, body: "d", board: null, author: null }], max: 50 });
  assert.deepEqual(readDrafts(null), { drafts: [], max: 50 });
});

const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await new Promise<void>((resolve) => setImmediate(resolve)); };
const collect = (root: FakeNode, tag: string, out: FakeNode[] = []): FakeNode[] => {
  for (const child of root.children) { if (child.tagName === tag) out.push(child); collect(child, tag, out); }
  return out;
};

test("client panel: publish claims, posts through /api/posts, then deletes", async () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createSharedDraftsPanel>[1];
  const calls: [string, string | undefined][] = [];
  const request = (async (path: string, options?: { method?: string }): Promise<unknown> => {
    calls.push([path, options?.method]);
    if (path.endsWith("/claim")) return { id: 7, body: "go live", board: "news" };
    if (path === SHARED_DRAFTS_PATH) return { drafts: [], max: 50 };
    return { ok: true };
  }) as Parameters<typeof createSharedDraftsPanel>[2];
  const panel = createSharedDraftsPanel({ drafts: [{ id: 7, body: "go live", board: "news", author: "sdstaff" }], max: 50 }, document, request) as unknown as FakeNode;
  const buttons = collect(panel, "BUTTON").filter((b) => (b as unknown as { type?: string }).type === "button");
  assert.equal(buttons.length, 2);
  buttons[0]?.dispatch("click");
  await flush();
  assert.deepEqual(calls.slice(0, 3), [[`${SHARED_DRAFTS_PATH}/7/claim`, "POST"], ["/api/posts", "POST"], [`${SHARED_DRAFTS_PATH}/7`, "DELETE"]]);
});

test("client panel: delete removes the draft, and the editor submit saves", async () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createSharedDraftsPanel>[1];
  const calls: [string, string | undefined][] = [];
  const request = (async (path: string, options?: { method?: string }): Promise<unknown> => {
    calls.push([path, options?.method]);
    return path === SHARED_DRAFTS_PATH && !options?.method ? { drafts: [], max: 50 } : { ok: true };
  }) as Parameters<typeof createSharedDraftsPanel>[2];
  const panel = createSharedDraftsPanel({ drafts: [{ id: 4, body: "x", board: null, author: null }], max: 50 }, document, request) as unknown as FakeNode;
  const forms = collect(panel, "FORM");
  assert.equal(forms.length, 2);
  forms[0]?.dispatch("submit");
  await flush();
  assert.deepEqual(calls[0], [SHARED_DRAFTS_PATH, "POST"]);
  const remove = collect(panel, "BUTTON").filter((b) => (b as unknown as { type?: string }).type === "button")[1];
  remove?.dispatch("click");
  await flush();
  assert.ok(calls.some(([p, m]) => p === `${SHARED_DRAFTS_PATH}/4` && m === "DELETE"));
});
