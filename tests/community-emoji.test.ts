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

// Community emoji (owner ask 2026-12-18): members upload, admins approve on
// the desk, then everyone gets the :name: shortcode. Pins the intake limits,
// the approval flow, who can see pending pictures, and removal.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { ROLE_ADMIN_DB } from "../api/core/roles.ts";
import { MAX_PENDING_PER_MEMBER, emojiNameProblem } from "../api/community-emoji.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";

const ctx = { waitUntil() {} } as unknown as ExecutionContext;
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const ascii = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const u32be = (n: number) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const pngChunk = (type: string, data: Uint8Array) => concat(u32be(data.length), ascii(type), data, new Uint8Array(4));
const png = (seed = 0, side = 32) => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk("IHDR", concat(u32be(side), u32be(side), Uint8Array.from([8, 6, 0, 0, 0]))),
  pngChunk("IDAT", Uint8Array.from([seed])),
  pngChunk("IEND", new Uint8Array(0)),
);

function send(env: TestEnv, path: string, session: ForgedSession | null, { method = "POST", form }: { method?: string; form?: FormData } = {}) {
  const headers = new Headers(session ? { Cookie: session.cookie, Origin: ORIGIN, "X-CSRF-Token": session.csrf } : {});
  return worker.fetch(new Request(ORIGIN + path, { method, headers, body: form ?? null }), env, ctx);
}
const emojiForm = (name: string, bytes: Uint8Array = png(), type = "image/png") => {
  const form = new FormData();
  form.append("name", name);
  form.append("image", new File([bytes], "emoji.png", { type }));
  return form;
};

async function setup() {
  const env = makeEnv();
  const member = await seedUser(env.__sqlite, { username: "memberx" });
  const other = await seedUser(env.__sqlite, { username: "otherx" });
  const admin = await seedUser(env.__sqlite, { username: "adminx", role: ROLE_ADMIN_DB });
  return {
    env, db: env.__sqlite, member,
    memberSession: forgeSession(env.__sqlite, member),
    otherSession: forgeSession(env.__sqlite, other),
    adminSession: forgeSession(env.__sqlite, admin),
  };
}
type Uploaded = { id: number; name: string; status: string; url: string };

test("emoji names: 2-32 lowercase letters, digits or underscores, never a built-in shortcode", () => {
  assert.equal(emojiNameProblem("party_cat"), null);
  assert.equal(emojiNameProblem("ok2"), null);
  for (const bad of ["a", "Party", "has-dash", "x".repeat(33), "sp ace", "", 7, null]) {
    assert.ok(emojiNameProblem(bad), String(bad));
  }
  assert.ok(emojiNameProblem("bi_flag"), "a built-in pride flag name is reserved");
});

test("a member's upload waits for review and is invisible to everyone else", async () => {
  const { env, memberSession, otherSession } = await setup();
  const response = await send(env, "/api/emoji", memberSession, { form: emojiForm(":Party_Cat:") });
  assert.equal(response.status, 201, await response.clone().text());
  const made = await response.json<Uploaded>();
  assert.equal(made.status, "pending");
  assert.equal(made.name, "party_cat", "colons are trimmed and the name lowercased");

  const list = await (await call(env, "/api/emoji")).json<{ emoji: unknown[] }>();
  assert.deepEqual(list.emoji, [], "pending emoji are not in the public list");
  assert.equal((await send(env, made.url, memberSession, { method: "GET" })).status, 200, "the uploader can preview it");
  assert.equal((await send(env, made.url, otherSession, { method: "GET" })).status, 404);
  assert.equal((await send(env, made.url, null, { method: "GET" })).status, 404);

  const mine = await (await send(env, "/api/emoji/mine", memberSession, { method: "GET" })).json<{ emoji: Uploaded[] }>();
  assert.deepEqual(mine.emoji.map((e) => [e.name, e.status]), [["party_cat", "pending"]]);
});

test("an admin approves it: everyone gets the name and the picture", async () => {
  const { env, memberSession, adminSession } = await setup();
  const made = await (await send(env, "/api/emoji", memberSession, { form: emojiForm("blob_wave") })).json<Uploaded>();
  const queue = await (await send(env, "/api/admin/emoji", adminSession, { method: "GET" })).json<{ emoji: { id: number; name: string; uploader: string }[] }>();
  assert.deepEqual(queue.emoji.map((e) => [e.name, e.uploader]), [["blob_wave", "memberx"]]);
  assert.equal((await send(env, "/api/admin/emoji", memberSession, { method: "GET" })).status, 403);
  assert.equal((await send(env, `/api/admin/emoji/${made.id}/approve`, memberSession)).status, 403, "members can't approve");

  const approve = await send(env, `/api/admin/emoji/${made.id}/approve`, adminSession);
  assert.equal(approve.status, 200, await approve.clone().text());
  const list = await (await call(env, "/api/emoji")).json<{ emoji: { name: string; url: string }[] }>();
  assert.deepEqual(list.emoji.map((e) => e.name), ["blob_wave"]);
  const image = await send(env, list.emoji[0]?.url ?? "", null, { method: "GET" });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("Content-Type"), "image/png");
  assert.equal(image.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(image.headers.get("Cache-Control") ?? "", /immutable/);
});

test("rejecting deletes the upload and frees the name", async () => {
  const { env, db, memberSession, otherSession, adminSession } = await setup();
  const made = await (await send(env, "/api/emoji", memberSession, { form: emojiForm("taken_name") })).json<Uploaded>();
  const clash = await send(env, "/api/emoji", otherSession, { form: emojiForm("taken_name", png(2)) });
  assert.equal(clash.status, 409, "a pending name is already taken");
  assert.equal((await send(env, `/api/admin/emoji/${made.id}/reject`, adminSession)).status, 200);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM community_emoji").get()?.n), 0);
  assert.equal((await send(env, "/api/emoji", otherSession, { form: emojiForm("taken_name", png(3)) })).status, 201);
});

test("intake refuses non-images, SVG, big files and big pictures", async () => {
  const { env, memberSession } = await setup();
  const svg = ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const cases: [string, FormData, number][] = [
    ["svg", emojiForm("svg_one", svg, "image/svg+xml"), 400],
    ["text", emojiForm("text_one", ascii("hello there, not a picture"), "image/png"), 400],
    ["too wide", emojiForm("wide_one", png(1, 512)), 400],
    ["too big", emojiForm("big_one", concat(png(1), new Uint8Array(140 * 1024))), 413],
    ["bad name", emojiForm("Bad Name"), 400],
    ["reserved", emojiForm("bi_flag"), 400],
  ];
  for (const [label, form, status] of cases) {
    const response = await send(env, "/api/emoji", memberSession, { form });
    assert.equal(response.status, status, label + ": " + await response.text());
  }
  assert.equal((await send(env, "/api/emoji", null, { form: emojiForm("guest_one") })).status, 403, "guests can't upload");
});

test("a member can have at most five emoji waiting", async () => {
  const { env, memberSession } = await setup();
  for (let i = 0; i < MAX_PENDING_PER_MEMBER; i += 1) {
    const response = await send(env, "/api/emoji", memberSession, { form: emojiForm("queued_" + i, png(i)) });
    assert.equal(response.status, 201, await response.text());
  }
  assert.equal((await send(env, "/api/emoji", memberSession, { form: emojiForm("one_more", png(9)) })).status, 429);
});

test("an admin's own upload is approved at once", async () => {
  const { env, adminSession } = await setup();
  const made = await (await send(env, "/api/emoji", adminSession, { form: emojiForm("staff_pick") })).json<Uploaded>();
  assert.equal(made.status, "approved");
  const list = await (await call(env, "/api/emoji")).json<{ emoji: { name: string }[] }>();
  assert.deepEqual(list.emoji.map((e) => e.name), ["staff_pick"]);
});

test("uploaders withdraw their own pending emoji; only admins remove approved ones", async () => {
  const { env, memberSession, otherSession, adminSession } = await setup();
  const pending = await (await send(env, "/api/emoji", memberSession, { form: emojiForm("withdraw_me") })).json<Uploaded>();
  assert.equal((await send(env, `/api/emoji/${pending.id}`, otherSession, { method: "DELETE" })).status, 404);
  assert.equal((await send(env, `/api/emoji/${pending.id}`, memberSession, { method: "DELETE" })).status, 200);

  const kept = await (await send(env, "/api/emoji", memberSession, { form: emojiForm("keep_me", png(5)) })).json<Uploaded>();
  await send(env, `/api/admin/emoji/${kept.id}/approve`, adminSession);
  assert.equal((await send(env, `/api/emoji/${kept.id}`, memberSession, { method: "DELETE" })).status, 404, "approved emoji belong to everyone now");
  assert.equal((await send(env, `/api/emoji/${kept.id}`, adminSession, { method: "DELETE" })).status, 200);
  const list = await (await call(env, "/api/emoji")).json<{ emoji: unknown[] }>();
  assert.deepEqual(list.emoji, []);
});
