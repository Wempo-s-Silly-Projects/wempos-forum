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

// Hide my profile (Discourse-parity D8): allow_users_to_hide_profile plus the
// member's own choice, and default_hide_presence. Off by default; a hidden
// profile gives everyone but staff and the member only name, avatar, role;
// every side door (recent posts, wall, theme css, cakeday chip) checks the
// same gate; turning the setting off shows profiles again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { createHideProfilePanel, wireHideProfile, HIDE_PROFILE_PATH } from "#client/hide-profile.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const username = "hp" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
type Viewer = Pick<Person, "session">;
type ProfileJson = { hidden?: boolean; bio?: string };
type SearchJson = { users: { id: number; bio: string }[]; posts: unknown[] };
const setSetting = (env: TestEnv, who: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });
const choose = (env: TestEnv, who: Person, hidden: unknown) =>
  call(env, HIDE_PROFILE_PATH, { method: "PUT", session: who.session, body: { hidden } });
const guest = (env: TestEnv) => ({ session: forgeSession(env.__sqlite, null) });

async function setup({ allow = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const shy = await person(env);
  const other = await person(env);
  if (allow) assert.equal((await setSetting(env, owner, "allow_users_to_hide_profile", true)).status, 200);
  env.__sqlite.prepare("UPDATE users SET bio = ? WHERE id = ?").run("secret bio", shy.id);
  return { env, owner, shy, other };
}
const profileOf = async (env: TestEnv, viewer: Viewer, who: Person) =>
  await (await call(env, "/api/users/" + who.username, { session: viewer.session })).json<ProfileJson>();

test("off by default: hiding is refused and profiles stay whole", async () => {
  const { env, shy, other } = await setup({ allow: false });
  const res = await choose(env, shy, true);
  assert.equal(res.status, 403);
  assert.deepEqual(await (await call(env, HIDE_PROFILE_PATH, { session: shy.session })).json(), { allowed: false, hidden: false });
  assert.equal((await profileOf(env, other, shy)).bio, "secret bio");
});

test("a hidden profile shows others only name, avatar and role; staff and self see it all", async () => {
  const { env, owner, shy, other } = await setup();
  assert.equal((await choose(env, shy, true)).status, 200);
  for (const viewer of [other, guest(env)]) {
    const body = await profileOf(env, viewer, shy);
    assert.equal(body.hidden, true);
    assert.deepEqual(Object.keys(body).sort(), ["avatarUrl", "hidden", "id", "role", "username"]);
  }
  assert.equal((await profileOf(env, owner, shy)).bio, "secret bio");
  assert.equal((await profileOf(env, shy, shy)).bio, "secret bio");
});

test("side doors: recent posts, wall read and write, theme css", async () => {
  const { env, owner, shy, other } = await setup();
  seedPost(env.__sqlite, { authorId: shy.id, body: "my public post" });
  env.__sqlite.prepare("UPDATE users SET approved_css = ? WHERE id = ?").run(".x { color: red; }", shy.id);
  const cssPath = "/api/users/" + shy.id + "/profile.css";
  const cssBefore = (await call(env, cssPath, { session: other.session })).status;
  assert.equal((await choose(env, shy, true)).status, 200);
  const threads = (path: string, who: Viewer) =>
    call(env, path, { session: who.session }).then((r) => r.json<{ threads: unknown[] }>());
  assert.deepEqual((await threads("/api/users/" + shy.id + "/threads", other)).threads, []);
  assert.equal((await threads("/api/users/" + shy.id + "/threads", owner)).threads.length, 1);
  assert.equal((await call(env, "/api/users/" + shy.id + "/wall", { session: other.session })).status, 403);
  assert.equal((await call(env, "/api/users/" + shy.id + "/wall", { session: owner.session })).status, 200);
  const write = await call(env, "/api/users/" + shy.id + "/wall", { method: "POST", session: other.session, body: { body: "hi" } });
  assert.equal(write.status, 403);
  assert.equal((await call(env, cssPath, { session: other.session })).status, 404);
  assert.equal((await call(env, cssPath, { session: owner.session })).status, cssBefore);
});

type CakeBody = { author: { cakeday: boolean } };

test("the cakeday chip drops on a hidden author's posts", async () => {
  const { env, shy, other } = await setup();
  const today = new Date();
  if (today.getUTCMonth() === 1 && today.getUTCDate() === 29) return;
  const lastYear = Math.floor(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), today.getUTCDate(), 0, 30) / 1000);
  env.__sqlite.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(lastYear, shy.id);
  const post = seedPost(env.__sqlite, { authorId: shy.id, body: "cake time" });
  const cake = async () => {
    const body = await (await call(env, "/api/posts/" + post, { session: other.session })).json<{ post?: CakeBody } & CakeBody>();
    return (body.post ?? body).author.cakeday;
  };
  assert.equal(await cake(), true);
  await choose(env, shy, true);
  assert.equal(await cake(), false);
});

test("member search: a hidden profile is not matched on its bio, its bio is blank to others, and by= finds nothing", async () => {
  const { env, owner, shy, other } = await setup();
  seedPost(env.__sqlite, { authorId: shy.id, body: "shy body" });
  assert.equal((await choose(env, shy, true)).status, 200);
  const search = async (viewer: Viewer, query: string) =>
    await (await call(env, "/api/search?" + query, { session: viewer.session })).json<SearchJson>();
  for (const viewer of [other, guest(env)]) {
    const byBio = await search(viewer, "q=secret");
    assert.equal(byBio.users.some((u) => u.id === shy.id), false, "matched on a hidden bio");
    const byName = (await search(viewer, "q=" + shy.username)).users.find((u) => u.id === shy.id);
    assert.ok(byName, "the name still matches");
    assert.equal(byName.bio, "");
    assert.deepEqual((await search(viewer, "q=shy&by=" + shy.username)).posts, []);
  }
  for (const viewer of [owner, shy]) {
    const byName = (await search(viewer, "q=" + shy.username)).users.find((u) => u.id === shy.id);
    assert.equal(byName?.bio, "secret bio");
  }
});

test("turning the setting off shows the profile again; the choice is kept", async () => {
  const { env, owner, shy, other } = await setup();
  await choose(env, shy, true);
  assert.equal((await profileOf(env, other, shy)).hidden, true);
  assert.equal((await setSetting(env, owner, "allow_users_to_hide_profile", false)).status, 200);
  assert.equal((await profileOf(env, other, shy)).bio, "secret bio");
  assert.equal((await setSetting(env, owner, "allow_users_to_hide_profile", true)).status, 200);
  assert.equal((await profileOf(env, other, shy)).hidden, true);
  assert.equal((await choose(env, shy, false)).status, 200);
  assert.equal((await profileOf(env, other, shy)).bio, "secret bio");
});

test("the route wants a boolean, a session, and staff-only settings", async () => {
  const { env, shy, other } = await setup();
  assert.equal((await choose(env, shy, "yes")).status, 400);
  assert.equal((await call(env, HIDE_PROFILE_PATH, guest(env))).status, 401);
  assert.equal((await setSetting(env, other, "allow_users_to_hide_profile", true)).status, 403);
  assert.equal((await setSetting(env, other, "default_hide_presence", true)).status, 403);
});

test("default_hide_presence: a member's first presence row starts invisible", async () => {
  const { env, owner, shy, other } = await setup({ allow: false });
  const ping = (who: Person) =>
    call(env, "/api/presence", { method: "POST", session: who.session, body: {} }).then((r) => r.json<{ invisible: number }>());
  assert.equal((await ping(shy)).invisible, 0);
  assert.equal((await setSetting(env, owner, "default_hide_presence", true)).status, 200);
  assert.equal((await ping(other)).invisible, 1);
  assert.equal((await ping(shy)).invisible, 0, "existing rows keep their flag");
  const roster = await (await call(env, "/api/presence", guest(env))).json<{ online: { id: number }[] }>();
  assert.ok(!roster.online.some((m) => m.id === other.id));
});

test("settings panel: disabled until the server answers; the answer sets the box", async () => {
  const doc = makeFakeDocument();
  const parts = createHideProfilePanel(toDom(doc));
  const box = asFake(parts.box);
  const status = asFake(parts.status);
  assert.equal(box.disabled, true);
  const calls: [string, unknown][] = [];
  let fail = false;
  const request = async (path: string, options?: { body?: unknown }) => {
    calls.push([path, options?.body]);
    if (fail) throw new Error("nope");
    return { allowed: true, hidden: options ? (options.body as { hidden: boolean }).hidden : false };
  };
  await wireHideProfile(parts, request);
  assert.equal(box.disabled, false);
  assert.equal(box.checked, false);
  box.checked = true;
  for (const listener of box.listeners.change ?? []) await listener({ preventDefault: () => undefined });
  assert.equal(box.checked, true);
  assert.deepEqual(calls.at(-1), [HIDE_PROFILE_PATH, { hidden: true }]);
  fail = true;
  box.checked = false;
  for (const listener of box.listeners.change ?? []) await listener({ preventDefault: () => undefined });
  assert.equal(box.checked, true, "a failed save puts the box back");
  assert.notEqual(status.textContent, "");
});

test("hiding is saved together with dropping the shared copies, or not at all", async () => {
  const { env, shy } = await setup();
  const gen = () => Number((env.__sqlite.prepare("SELECT gen FROM guest_cache_gen WHERE id = 1").get() as { gen: number }).gen);
  const before = gen();
  assert.equal((await choose(env, shy, true)).status, 200);
  assert.equal(gen(), before + 1);
  assert.equal((await choose(env, shy, false)).status, 200);
  env.__sqlite.exec("ALTER TABLE guest_cache_gen RENAME TO guest_cache_gen_gone");
  assert.equal((await choose(env, shy, true)).status, 500);
  assert.deepEqual(await (await call(env, HIDE_PROFILE_PATH, { session: shy.session })).json(), { allowed: true, hidden: false });
});
