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

// Owner ask (2026-12-16): when an admin or the owner submits something that
// would wait for an admin to approve (avatar, custom CSS, GIF library upload,
// post/reply attachments), it is approved at intake. Members still queue, and
// a hash an admin revoked still goes to the desk even for admins.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { isAdminOrOwner, ROLE_ADMIN_DB, ROLE_MEMBER_DB, ROLE_OWNER_DB } from "../api/core/roles.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";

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
// `seed` varies the IDAT byte so each upload hashes differently.
const png = (seed = 0) => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk("IHDR", concat(u32be(4), u32be(4), Uint8Array.from([8, 6, 0, 0, 0]))),
  pngChunk("IDAT", Uint8Array.from([seed])),
  pngChunk("IEND", new Uint8Array(0)),
);

function send(env: TestEnv, path: string, session: ForgedSession, { method = "POST", form, body }: { method?: string; form?: FormData; body?: string } = {}) {
  const headers = new Headers({ Cookie: session.cookie, Origin: ORIGIN, "X-CSRF-Token": session.csrf });
  if (body !== undefined) headers.set("Content-Type", "text/css");
  return worker.fetch(new Request(ORIGIN + path, { method, headers, body: form ?? body ?? null }), env, ctx);
}
const imageForm = (field: string, seed: number, extra: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  form.append(field, new File([png(seed)], "pic.png", { type: "image/png" }));
  return form;
};

async function actor(role: string, name: string) {
  const env = makeEnv();
  const userId = await seedUser(env.__sqlite, { username: name, role });
  return { env, userId, session: forgeSession(env.__sqlite, userId), db: env.__sqlite };
}
const ROLES: [string, string, boolean][] = [
  [ROLE_MEMBER_DB, "member", false],
  [ROLE_ADMIN_DB, "admin", true],
  [ROLE_OWNER_DB, "owner", true],
];

test("isAdminOrOwner takes public roles only", () => {
  assert.equal(isAdminOrOwner("admin"), true);
  assert.equal(isAdminOrOwner("owner"), true);
  assert.equal(isAdminOrOwner("member"), false);
  assert.equal(isAdminOrOwner("moderator"), false, "raw stored values never pass");
  assert.equal(isAdminOrOwner(undefined), false);
});

for (const [stored, label, autoApproved] of ROLES) {
  test(label + ": avatar upload " + (autoApproved ? "is approved at once" : "waits for review"), async () => {
    const { env, userId, session, db } = await actor(stored, label + "_av");
    const response = await send(env, "/api/me/avatar", session, { form: imageForm("avatar", 1) });
    assert.equal(response.status, 200, await response.clone().text());
    const payload = (await response.json()) as { avatarStatus: string; avatarUrl: string };
    const row = (db.prepare("SELECT avatar_status, avatar_mime, pending_avatar_mime, avatar_version FROM users WHERE id = ?").get(userId) as { avatar_status: string; avatar_mime: string | null; pending_avatar_mime: string | null; avatar_version: number } | undefined) ?? assert.fail("user row");
    if (autoApproved) {
      assert.equal(payload.avatarStatus, "approved");
      assert.equal(row.avatar_status, "approved");
      assert.equal(row.avatar_mime, "image/png");
      assert.equal(row.pending_avatar_mime, null);
      assert.ok(payload.avatarUrl.endsWith("?v=" + row.avatar_version));
      const queue = await worker.fetch(new Request(ORIGIN + "/api/admin/avatars", { headers: { Cookie: session.cookie } }), env, ctx);
      assert.deepEqual(((await queue.json()) as { avatars: unknown[] }).avatars, [] as unknown[]);
    } else {
      assert.equal(payload.avatarStatus, "pending");
      assert.equal(row.avatar_status, "pending");
      assert.equal(row.avatar_mime, null);
      assert.equal(row.pending_avatar_mime, "image/png");
    }
  });

  test(label + ": custom CSS " + (autoApproved ? "goes live at once" : "waits for review"), async () => {
    const { env, userId, session, db } = await actor(stored, label + "_css");
    const response = await send(env, "/api/me/css", session, { body: ".bio { color: red; }" });
    assert.equal(response.status, 200, await response.clone().text());
    const payload = (await response.json()) as { approved?: boolean };
    const row = (db.prepare("SELECT css_status, approved_css, pending_css FROM users WHERE id = ?").get(userId) as { css_status: string; approved_css: string | null; pending_css: string | null } | undefined) ?? assert.fail("user row");
    if (autoApproved) {
      assert.equal(payload.approved, true);
      assert.equal(row.css_status, "approved");
      assert.equal(row.approved_css, ".bio { color: red; }");
      assert.equal(row.pending_css, null);
    } else {
      assert.equal(payload.approved, undefined);
      assert.equal(row.css_status, "pending");
      assert.ok(!row.approved_css, "nothing approved yet");
      assert.equal(row.pending_css, ".bio { color: red; }");
    }
  });

  test(label + ": GIF library upload " + (autoApproved ? "is approved at once" : "waits for review"), async () => {
    const { env, session, db } = await actor(stored, label + "_gif");
    const response = await send(env, "/api/gifs", session, { form: imageForm("gif", 2) });
    assert.equal(response.status, 201, await response.clone().text());
    const payload = (await response.json()) as { id: number; reuse: boolean; approved?: boolean };
    const row = (db.prepare("SELECT status FROM gifs WHERE id = ?").get(payload.id) as { status: string } | undefined) ?? assert.fail("gif row");
    assert.equal(row.status, autoApproved ? "approved" : "pending");
    assert.equal(payload.reuse, false);
    assert.equal(payload.approved, autoApproved ? true : undefined);
  });

  test(label + ": post attachment " + (autoApproved ? "is approved at once" : "waits for review"), async () => {
    const { env, session, db } = await actor(stored, label + "_att");
    const response = await send(env, "/api/posts", session, {
      form: imageForm("images", 3, { title: "pics", body: "look at this" }),
    });
    assert.equal(response.status, 201, await response.clone().text());
    const rows = db.prepare("SELECT a.status, (SELECT group_concat(DISTINCT kind) FROM attachment_chunks c WHERE c.attachment_id = a.id) AS kinds FROM attachments a").all() as { status: string; kinds: string }[];
    assert.equal(rows.length, 1);
    const want = autoApproved ? "approved" : "pending";
    assert.equal(rows[0]?.status, want);
    assert.equal(rows[0]?.kinds, want, "chunks follow the row's status");
  });
}

test("admin: a revoked hash still goes to the desk (GIF and attachment)", async () => {
  const { env, session, db } = await actor(ROLE_ADMIN_DB, "admin_revoked");
  const { createHash } = await import("node:crypto");
  const { inspectImageUpload } = await import("../api/core/images.ts");
  for (const seed of [4, 5]) {
    const clean = (await inspectImageUpload(png(seed)))?.bytes ?? assert.fail("a clean image");
    db.prepare("INSERT INTO revoked_attachment_hashes (hash, revoked_at) VALUES (?, ?)")
      .run(createHash("sha256").update(clean).digest("hex"), 1);
  }
  const gif = await send(env, "/api/gifs", session, { form: imageForm("gif", 4) });
  assert.equal(gif.status, 201, await gif.clone().text());
  const gifPayload = (await gif.json()) as { id: number; approved?: boolean };
  assert.equal((db.prepare("SELECT status FROM gifs WHERE id = ?").get(gifPayload.id) as { status: string }).status, "pending");
  assert.equal(gifPayload.approved, undefined);
  const post = await send(env, "/api/posts", session, {
    form: imageForm("images", 5, { title: "pics", body: "look at this" }),
  });
  assert.equal(post.status, 201, await post.clone().text());
  assert.equal((db.prepare("SELECT status FROM attachments").get() as { status: string }).status, "pending");
});
