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

// Behaviour tests for safeguards in docs/online-safety/source/safeguards.json
// that no other suite pinned. Each title is named by a row there, and
// `pnpm run safety:prove` checks it fails once that safeguard is taken out, so
// every test stands on its own (they are also run one at a time).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { runWemposClaudeAutoModReview } from "../api/automod.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, now, seedBan, seedPost, seedUser, sha256, type ForgedSession } from "./helpers/seed.ts";

type Name = "mia" | "bo" | "mod" | "boss";
const ROLES: Readonly<Record<Name, string>> = { mia: "member", bo: "member", mod: "moderator", boss: "admin" };
const NAMES = Object.keys(ROLES) as Name[];

interface World {
  readonly env: TestEnv;
  readonly db: TestEnv["__sqlite"];
  readonly ids: Readonly<Record<Name, number>>;
  readonly as: Readonly<Record<Name, ForgedSession>>;
}

async function world(overrides: Readonly<Record<string, unknown>> = {}): Promise<World> {
  const env = makeEnv(overrides);
  const db = env.__sqlite;
  const seeded = [];
  for (const name of NAMES) seeded.push([name, await seedUser(db, { username: name, role: ROLES[name] })] as const);
  const ids = Object.fromEntries(seeded) as Record<Name, number>;
  const as = Object.fromEntries(NAMES.map((name) => [name, forgeSession(db, ids[name])])) as Record<Name, ForgedSession>;
  return { env, db, ids, as };
}

const statusOf = async (pending: Promise<Response>): Promise<number> => (await pending).status;

const chunk = (type: string, data: readonly number[]): number[] =>
  [0, 0, 0, data.length, ...[...type].map((letter) => letter.charCodeAt(0)), ...data, 0, 0, 0, 0];
// The smallest PNG the intake accepts; `tint` makes a different file.
const png = (tint = 0): Uint8Array<ArrayBuffer> => Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ...chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]), ...chunk("IDAT", [tint]), ...chunk("IEND", []),
]);

const upload = (env: TestEnv, path: string, session: ForgedSession, field: string, fields: Readonly<Record<string, string>> = {}, bytes = png()): Promise<Response> => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append(field, new Blob([bytes], { type: "image/png" }), "pic.png");
  const headers = { Origin: ORIGIN, Cookie: session.cookie, "X-CSRF-Token": session.csrf };
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  return worker.fetch(new Request(ORIGIN + path, { method: "POST", headers, body: form }), env, ctx);
};

test("reporting a post puts it in the staff queue", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.bo, body: "a post to report" });
  const sent = await call(env, `/api/posts/${postId}/reports`, { method: "POST", session: as.mia, body: { reason: "looks illegal" } });
  assert.equal(sent.status, 201);
  const queue = await (await call(env, "/api/admin/reports", { session: as.mod })).json<{ reports: { reason: string }[] }>();
  assert.deepEqual(queue.reports.map((row) => row.reason), ["looks illegal"]);
});

test("reporting a profile puts it in the staff queue", async () => {
  const { env, ids, as } = await world();
  const sent = await call(env, `/api/users/${ids.bo}/reports`, { method: "POST", session: as.mia, body: { reason: "bad bio" } });
  assert.equal(sent.status, 201);
  const queue = await (await call(env, "/api/admin/profile-reports", { session: as.mod })).json<{ profileReports: { reason: string }[] }>();
  assert.deepEqual(queue.profileReports.map((row) => row.reason), ["bad bio"]);
});

test("hiding a reported post takes it away from everyone but staff", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.bo, body: "a post to hide" });
  await call(env, `/api/posts/${postId}/reports`, { method: "POST", session: as.mia, body: { reason: "please look" } });
  const reportId = Number(db.prepare("SELECT id FROM reports").get()?.id);
  const done = await call(env, `/api/admin/reports/${reportId}/resolve`, { method: "POST", session: as.mod, body: { action: "hide_post" } });
  assert.equal(done.status, 200, await done.clone().text());
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`)), 404);
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`, { session: as.mia })), 404);
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`, { session: as.mod })), 200);
});

test("a hidden post is a 404 for guests, members and its own author", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.bo, body: "hidden", visibility: "hidden" });
  for (const session of [undefined, as.mia, as.bo]) {
    assert.equal(await statusOf(call(env, `/api/posts/${postId}`, session ? { session } : {})), 404);
  }
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`, { session: as.mod })), 200, "staff still see it");
});

test("a banned member's posts are a 404 for everyone but staff until the ban ends", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.bo, body: "by someone banned" });
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`)), 200);
  seedBan(db, ids.bo);
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`)), 404);
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`, { session: as.mod })), 200);
  db.prepare("UPDATE bans SET revoked_at = ?").run(now());
  assert.equal(await statusOf(call(env, `/api/posts/${postId}`)), 200);
});

test("staff can hide a member's recent posts in one go", async () => {
  const { env, db, ids, as } = await world();
  for (const body of ["one", "two", "three"]) seedPost(db, { authorId: ids.bo, body });
  assert.equal(await statusOf(call(env, `/api/admin/users/${ids.bo}/hide-recent`, { method: "POST", session: as.mia, body: { count: 3 } })), 403);
  const done = await call(env, `/api/admin/users/${ids.bo}/hide-recent`, { method: "POST", session: as.mod, body: { count: 3 } });
  assert.equal(done.status, 200);
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM posts WHERE visibility = 'public'").get()?.n), 0);
});

test("a banned member can't post, reply or write on a wall", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.mia, body: "hello" });
  seedBan(db, ids.bo);
  const tries = [["/api/posts", { body: "let me in" }], [`/api/posts/${postId}/replies`, { body: "let me in" }], [`/api/users/${ids.mia}/wall`, { body: "let me in" }]] as const;
  for (const [path, body] of tries) assert.equal(await statusOf(call(env, path, { method: "POST", session: as.bo, body })), 403, path);
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM posts WHERE author_id = ?").get(ids.bo)?.n), 0);
});

test("a ban signs the member out everywhere", async () => {
  const { env, db, ids, as } = await world();
  forgeSession(db, ids.bo);
  const done = await call(env, "/api/admin/cases", {
    method: "POST", session: as.boss,
    body: { userId: ids.bo, outcome: "permanent_ban", staffNote: "test", infractions: [{ reason: "harassment", severity: "severe" }] },
  });
  assert.equal(done.status, 201, await done.clone().text());
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM sessions WHERE user_id = ?").get(ids.bo)?.n), 0);
});

test("a banned network can't sign in or make a new account", async () => {
  const { env, db, as } = await world();
  const member = await seedUser(db, { username: "calm_carol", password: "a long enough password" });
  const guest = forgeSession(db, null);
  const headers = { "CF-Connecting-IP": "203.0.113.9" };
  const login = () => call(env, "/api/auth/login", { method: "POST", session: guest, headers, body: { username: "calm_carol", password: "a long enough password" } });
  assert.equal(await statusOf(login()), 200);
  assert.equal(await statusOf(call(env, `/api/admin/users/${member}/bans`, { method: "POST", session: as.boss, body: { reason: "spam", ipBan: true } })), 201);
  const again = forgeSession(db, null);
  // Somebody else on that network, not only the banned member.
  await seedUser(db, { username: "other_olly", password: "a long enough password" });
  const refused = await call(env, "/api/auth/login", { method: "POST", session: again, headers, body: { username: "other_olly", password: "a long enough password" } });
  assert.equal(refused.status, 403);
  assert.match(await refused.text(), /network is banned/);
  const register = await call(env, "/api/auth/register", { method: "POST", session: again, headers, body: {} });
  assert.match(await register.text(), /network is banned/);
});

test("network addresses are kept only as keyed hashes", async () => {
  const { env, db } = await world();
  await seedUser(db, { username: "calm_carol", password: "a long enough password" });
  const signedIn = await call(env, "/api/auth/login", {
    method: "POST", session: forgeSession(db, null), headers: { "CF-Connecting-IP": "203.0.113.9" },
    body: { username: "calm_carol", password: "a long enough password" },
  });
  assert.equal(signedIn.status, 200);
  const stored = db.prepare("SELECT ip_hash FROM known_ips").all().map((row) => String(row.ip_hash));
  assert.equal(stored.length, 1);
  assert.match(stored[0] ?? "", /^[0-9a-f]{64}$/);
  assert.notEqual(stored[0], sha256("wempo-forum-ip:203.0.113.9"), "keyed, so a list of addresses can't be hashed and matched");
});

test("a session token is stored only as a hash", async () => {
  const guestVisit = async (overrides: Readonly<Record<string, unknown>> = {}) => {
    const { env, db } = await world(overrides);
    const opened = await call(env, "/api/session");
    const token = opened.headers.get("Set-Cookie")?.match(/__Host-wempo_session=([^;]+)/)?.[1] ?? assert.fail("no session cookie");
    const stored = db.prepare("SELECT token_hash FROM sessions WHERE user_id IS NULL").all().map((row) => String(row.token_hash));
    return { token, stored };
  };
  // With a pepper a guest's cookie proves itself, so nothing is stored at all.
  assert.deepEqual((await guestVisit()).stored, []);
  const { token, stored } = await guestVisit({ PASSWORD_PEPPER: undefined });
  assert.deepEqual(stored, [sha256(token)]);
});

test("a write without the session's CSRF token is refused", async () => {
  const { env, db, ids, as } = await world();
  for (const csrf of ["", "wrong"]) {
    assert.equal(await statusOf(call(env, "/api/posts", { method: "POST", session: { ...as.mia, csrf }, body: { body: "forged" } })), 403);
  }
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM posts WHERE author_id = ?").get(ids.mia)?.n), 0);
});

test("a guest can't post or reply", async () => {
  const { env, db, ids } = await world();
  const postId = seedPost(db, { authorId: ids.mia, body: "hello" });
  const guest = forgeSession(db, null);
  for (const path of ["/api/posts", `/api/posts/${postId}/replies`]) {
    assert.equal(await statusOf(call(env, path, { method: "POST", session: guest, body: { body: "drive-by" } })), 401, path);
  }
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM posts").get()?.n), 1);
});

test("a used-up rate limit refuses the write, and a missing limiter refuses it too", async () => {
  const body = { body: "one too many" };
  const full = await world({ WRITE_RATE_LIMITER: { limit: async () => ({ success: false }) } });
  assert.equal(await statusOf(call(full.env, "/api/posts", { method: "POST", session: full.as.mia, body })), 429);
  const missing = await world({ WRITE_RATE_LIMITER: undefined });
  assert.equal(await statusOf(call(missing.env, "/api/posts", { method: "POST", session: missing.as.mia, body })), 503);
});

test("only the owner can make or remove an admin", async () => {
  const { env, db, ids, as } = await world();
  const promote = (session: ForgedSession) => call(env, `/api/admin/users/${ids.mia}/promote`, { method: "POST", session, body: { reason: "helping out" } });
  assert.equal(await statusOf(promote(as.bo)), 403);
  assert.equal(await statusOf(promote(as.mod)), 403);
  assert.equal(db.prepare("SELECT role FROM users WHERE id = ?").get(ids.mia)?.role, "member");
  assert.equal(await statusOf(promote(as.boss)), 200);
});

test("the forum's own chatroom and DMs stay shut, whatever the owner's switch says", async () => {
  const { env, db, as, ids } = await world({ LEGACY_FORUM_CHAT: undefined });
  db.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('module.chat', 'on', ?)").run(now());
  const tries = [["/api/chat", { body: "hi" }], ["/api/dm/threads", { userId: ids.bo }], ["/api/dm/groups", { usernames: ["bo"] }]] as const;
  for (const [path, body] of tries) {
    assert.equal(await statusOf(call(env, path, { session: as.mia })), 404, path);
    assert.equal(await statusOf(call(env, path, { method: "POST", session: as.mia, body })), 404, path);
  }
});

test("a member's image waits for staff before anyone else can open it", async () => {
  const { env, db, as } = await world();
  const posted = await upload(env, "/api/posts", as.mia, "images", { body: "with a picture" });
  assert.equal(posted.status, 201, await posted.clone().text());
  const id = String(db.prepare("SELECT id FROM attachments").get()?.id);
  const open = (session?: ForgedSession) => statusOf(call(env, `/api/attachments/${id}`, session ? { session } : {}));
  assert.deepEqual([await open(), await open(as.bo), await open(as.mia), await open(as.mod)], [404, 404, 200, 200]);
  assert.equal(await statusOf(call(env, `/api/admin/attachments/${id}/approve`, { method: "POST", session: as.bo, body: {} })), 403);
  assert.equal(await statusOf(call(env, `/api/admin/attachments/${id}/approve`, { method: "POST", session: as.mod, body: {} })), 200);
  assert.equal(await open(), 200);
});

test("taking down an approved image takes down every copy of the same file", async () => {
  const { env, db, as } = await world();
  for (const who of ["mia", "bo"] as const) {
    assert.equal(await statusOf(upload(env, "/api/posts", as[who], "images", { body: `from ${who}` })), 201);
  }
  const ids = db.prepare("SELECT id FROM attachments ORDER BY rowid").all().map((row) => String(row.id));
  assert.equal(ids.length, 2);
  for (const id of ids) await call(env, `/api/admin/attachments/${id}/approve`, { method: "POST", session: as.mod, body: {} });
  for (const id of ids) assert.equal(await statusOf(call(env, `/api/attachments/${id}`)), 200);
  assert.equal(await statusOf(call(env, `/api/admin/attachments/${ids[0]}/reject`, { method: "POST", session: as.mod, body: {} })), 200);
  for (const id of ids) assert.equal(await statusOf(call(env, `/api/attachments/${id}`)), 404);
  assert.equal(await statusOf(upload(env, "/api/posts", as.mia, "images", { body: "again" })), 201);
  assert.equal(db.prepare("SELECT status FROM attachments ORDER BY rowid DESC").get()?.status, "pending", "the same file goes back to the queue");
});

test("a new profile picture waits for staff before anyone else can see it", async () => {
  const { env, ids, as } = await world();
  const sent = await upload(env, "/api/me/avatar", as.mia, "avatar");
  assert.ok(sent.ok, await sent.clone().text());
  const open = (session?: ForgedSession) => statusOf(call(env, `/api/avatars/${ids.mia}`, session ? { session } : {}));
  assert.deepEqual([await open(), await open(as.bo), await open(as.mia), await open(as.mod)], [404, 404, 200, 200]);
});

test("a gallery GIF waits for staff before anyone else can open it", async () => {
  const { env, db, as } = await world();
  const sent = await upload(env, "/api/gifs", as.mia, "gif");
  assert.equal(sent.status, 201, await sent.clone().text());
  const id = String(db.prepare("SELECT id FROM gifs").get()?.id);
  const open = (session?: ForgedSession) => statusOf(call(env, `/api/gifs/${id}`, session ? { session } : {}));
  assert.deepEqual([await open(), await open(as.bo), await open(as.mia), await open(as.mod)], [404, 404, 200, 200]);
  const list = await (await call(env, "/api/gifs", { session: as.bo })).json<{ gifs: unknown[] }>();
  assert.deepEqual(list.gifs, []);
});

test("custom profile CSS shows to nobody until staff approve it", async () => {
  const { env, db, ids, as } = await world();
  const sent = await call(env, "/api/me/css", { method: "POST", session: as.mia, body: ".profile { color: red; }" });
  assert.ok(sent.ok, await sent.clone().text());
  assert.equal(await statusOf(call(env, `/api/users/${ids.mia}/profile.css`, { session: as.bo })), 404);
  const { version } = db.prepare("SELECT pending_css_version AS version FROM users WHERE id = ?").get(ids.mia) ?? {};
  const approve = await call(env, `/api/admin/css/${ids.mia}/approve?version=${version}`, { method: "POST", session: as.mod, body: {} });
  assert.equal(approve.status, 200, await approve.clone().text());
  assert.equal(await statusOf(call(env, `/api/users/${ids.mia}/profile.css`, { session: as.bo })), 200);
});

test("a block hides each side's posts from the other and closes the wall", async () => {
  const { env, db, ids, as } = await world();
  const mine = seedPost(db, { authorId: ids.mia, body: "by mia" });
  const theirs = seedPost(db, { authorId: ids.bo, body: "by bo" });
  assert.equal(await statusOf(call(env, `/api/users/${ids.bo}/block`, { method: "POST", session: as.mia, body: {} })), 200);
  assert.equal(await statusOf(call(env, `/api/posts/${theirs}`, { session: as.mia })), 404);
  assert.equal(await statusOf(call(env, `/api/posts/${mine}`, { session: as.bo })), 404);
  assert.ok(await statusOf(call(env, `/api/posts/${mine}/replies`, { method: "POST", session: as.bo, body: { body: "hey" } })) >= 400);
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM posts WHERE parent_id = ?").get(mine)?.n), 0);
  assert.equal(await statusOf(call(env, `/api/users/${ids.mia}/wall`, { method: "POST", session: as.bo, body: { body: "hey" } })), 403);
});

test("an age-held account can't post until the owner lifts the hold", async () => {
  const { env, db, ids, as } = await world();
  db.prepare("UPDATE member_facts SET age_bracket = 'under' WHERE user_id = ?").run(ids.mia);
  const post = () => statusOf(call(env, "/api/posts", { method: "POST", session: as.mia, body: { body: "hello there" } }));
  assert.equal(await post(), 403);
  const lift = (session: ForgedSession) => statusOf(call(env, `/api/admin/users/${ids.mia}/age-hold`, { method: "POST", session, body: { ageGroup: "18+" } }));
  assert.equal(await lift(as.mia), 403);
  assert.equal(await lift(as.mod), 403);
  assert.equal(await post(), 403);
  assert.equal(await lift(as.boss), 200);
  assert.equal(await post(), 201);
});

test("staff can lock a post so members can't reply", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.mia, body: "getting heated" });
  assert.equal(await statusOf(call(env, `/api/admin/threads/${postId}/lock`, { method: "PUT", session: as.bo, body: {} })), 403);
  assert.ok((await call(env, `/api/admin/threads/${postId}/lock`, { method: "PUT", session: as.mod, body: {} })).ok);
  const reply = (session: ForgedSession) => call(env, `/api/posts/${postId}/replies`, { method: "POST", session, body: { body: "one more thing" } });
  assert.ok((await reply(as.bo)).status >= 400);
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM posts WHERE parent_id = ?").get(postId)?.n), 0);
});

test("the forum's AutoMod runner can't act on staff or ban for more than a day", async () => {
  const { env, db, ids } = await world({ AUTOMOD_ENABLED: "true", AUTOMOD_KEY: "test-automod-key" });
  const act = (body: object) => call(env, "/api/automod/action", {
    method: "POST", headers: { Authorization: "Bearer test-automod-key" }, body: { type: "profile", action: "ban", reason: "spam", ban_hours: 999, ...body },
  });
  assert.equal(await statusOf(act({ id: ids.mod })), 403);
  await act({ id: ids.bo });
  const longest = Number(db.prepare("SELECT max(expires_at - created_at) AS seconds FROM bans").get()?.seconds);
  assert.ok(longest > 0 && longest <= 24 * 3600, `banned for ${longest}s`);
});

test("a member's age group shows on no profile or post", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.bo, body: "hello from bo" });
  for (const bracket of ["13-15", "under"]) {
    db.prepare("UPDATE member_facts SET age_bracket = ? WHERE user_id = ?").run(bracket, ids.bo);
    for (const session of [undefined, as.mia, as.mod, as.boss]) {
      for (const path of ["/api/users/bo", `/api/posts/${postId}`, "/api/posts"]) {
        const response = await call(env, path, session ? { session } : {});
        assert.equal(response.status, 200, path);
        const text = await response.text();
        assert.match(text, /bo/);
        assert.doesNotMatch(text, /13-15|ageBracket|birth/i, path);
        // Only the owner sees that posting is locked over the age answer.
        if (session !== as.boss) assert.doesNotMatch(text, /"under"|ageHold":true/i, path);
      }
    }
  }
});

test("suggested posts are off until the owner turns them on", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.bo, body: "a post about gardens" });
  seedPost(db, { authorId: ids.mia, body: "another post about gardens" });
  assert.equal(await statusOf(call(env, `/api/posts/${postId}/suggested`, { session: as.mia })), 404);
});

test("a file taken down as an intimate image can't be posted again", async () => {
  const { env, db, ids, as } = await world();
  assert.equal(await statusOf(upload(env, "/api/posts", as.mia, "images", { body: "first" })), 201);
  const postId = Number(db.prepare("SELECT id FROM posts WHERE author_id = ?").get(ids.mia)?.id);
  const request = await call(env, "/api/take-it-down", {
    method: "POST", session: as.bo,
    body: { locations: `${ORIGIN}/posts/${postId}`, actingFor: "self", goodFaith: true, details: "", signature: "Sam Example", contact: "sam@example.com" },
  });
  const { id } = await request.json<{ id: number }>();
  assert.equal(await statusOf(call(env, `/api/admin/take-it-down/${id}/remove`, { method: "POST", session: as.boss, body: { postIds: [postId] } })), 200);
  assert.equal(await statusOf(upload(env, "/api/posts", as.bo, "images", { body: "again" })), 400);
  assert.equal(db.prepare("SELECT count(*) AS n FROM attachments").get()?.n, 0);
});

test("a file that only starts like an image is refused", async () => {
  const { env, db, as } = await world();
  const fake = Uint8Array.from([...png().slice(0, 8), ...new TextEncoder().encode("<script>alert(1)</script>")]);
  const post = (bytes: Uint8Array<ArrayBuffer>) => statusOf(upload(env, "/api/posts", as.mia, "images", { body: "look" }, bytes));
  assert.equal(await post(fake), 400);
  assert.equal(await post(png()), 201);
  assert.equal(db.prepare("SELECT count(*) AS n FROM attachments").get()?.n, 1);
});

test("a legal hold stops an account from being deleted", async () => {
  const { env, db, ids, as } = await world();
  const leave = (session: ForgedSession) => statusOf(call(env, "/api/me/delete", { method: "POST", session, body: {} }));
  assert.equal(await statusOf(call(env, "/api/admin/legal-holds", { method: "POST", session: as.boss, body: { kind: "user", target: "mia" } })), 201);
  assert.equal(await leave(as.mia), 409);
  assert.equal(await leave(as.bo), 200);
  assert.deepEqual(db.prepare("SELECT id FROM users WHERE id IN (?, ?)").all(ids.mia, ids.bo).map((row) => row.id), [ids.mia]);
});

test("a legal hold keeps a held account's images", async () => {
  const { env, db, as } = await world();
  assert.equal(await statusOf(upload(env, "/api/posts", as.mia, "images", { body: "a picture" })), 201);
  const id = String(db.prepare("SELECT id FROM attachments").get()?.id);
  assert.equal(await statusOf(call(env, "/api/admin/legal-holds", { method: "POST", session: as.boss, body: { kind: "user", target: "mia" } })), 201);
  assert.equal(await statusOf(call(env, `/api/admin/attachments/${id}/reject`, { method: "POST", session: as.mod, body: {} })), 409);
  assert.equal(db.prepare("SELECT count(*) AS n FROM attachments").get()?.n, 1);
});

test("the built-in AI review reports a post and leaves it up for staff to decide", async () => {
  const { env, db, ids } = await world({
    AUTOMOD_ENABLED: "true",
    AI: { run: async () => ({ response: JSON.stringify({ decision: "review", confidence: 0.99, category: "spam", reason: "Repeated promotional spam" }) }) },
  });
  db.prepare("INSERT INTO instance_modules (id, enabled, updated_at, updated_by) VALUES ('wemposclaude', 1, ?, NULL)").run(now());
  const postId = seedPost(db, { authorId: ids.mia, body: "buy buy buy" });
  assert.equal(await runWemposClaudeAutoModReview(env, new Request(ORIGIN), { kind: "post", id: postId }), "reported");
  assert.equal(db.prepare("SELECT visibility FROM posts WHERE id = ?").get(postId)?.visibility, "public");
  assert.equal(db.prepare("SELECT count(*) AS n FROM bans").get()?.n, 0);
});

const pings = (db: World["db"], userId: number): number =>
  Number(db.prepare("SELECT count(*) AS n FROM notifications WHERE user_id = ?").get(userId)?.n);

test("a mention across a block writes no notification", async () => {
  const { env, db, ids, as } = await world();
  const mention = () => statusOf(call(env, "/api/posts", { method: "POST", session: as.bo, body: { body: `hey @mia number ${pings(db, ids.mia)}` } }));
  assert.equal(await mention(), 201);
  assert.equal(pings(db, ids.mia), 1);
  assert.equal(await statusOf(call(env, `/api/users/${ids.bo}/block`, { method: "POST", session: as.mia, body: {} })), 200);
  assert.equal(await mention(), 201);
  assert.equal(pings(db, ids.mia), 1);
});

test("a muted post sends its author no more notifications", async () => {
  const { env, db, ids, as } = await world();
  const postId = seedPost(db, { authorId: ids.mia, body: "a busy post" });
  const reply = (body: string) => statusOf(call(env, `/api/posts/${postId}/replies`, { method: "POST", session: as.bo, body: { body } }));
  assert.equal(await reply("one"), 201);
  assert.equal(pings(db, ids.mia), 1);
  assert.equal(await statusOf(call(env, `/api/posts/${postId}/mute`, { method: "PUT", session: as.mia, body: {} })), 200);
  assert.equal(await reply("two"), 201);
  assert.equal(pings(db, ids.mia), 1);
});
