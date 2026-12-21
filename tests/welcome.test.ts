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

// Welcome banner + welcome message (Discourse-parity D11): off-by-default
// module, guests and new members only, one notification at sign-up, plain
// text painting. Pins Discourse's GHSA-5mm6-j5vq-6884 (name painted as HTML
// in the welcome banner), GHSA-5f4f-35fx-gqhq (banner data reaching guests
// on login-required sites) and GHSA-8v26-9f7h-jc8x (members setting banners).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { isNewMember } from "../api/welcome.ts";
import { notificationItemView } from "#client/notifications.js";
import { WELCOME_DISMISS_KEY, loadWelcomeBanner, paintWelcomeBanner, welcomeText } from "#client/welcome-banner.js";

const DAY = 24 * 60 * 60;
let counter = 0;
interface Person { session: ForgedSession }
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "wl" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

const setSetting = (env: TestEnv, owner: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin"); // stored 'admin' = public owner
  if (on) assert.equal((await setSetting(env, owner, "welcome", true)).status, 200);
  return { env, owner };
}

interface Banner { text: string; name: string | null }
const readWelcome = async (env: TestEnv, who?: Person | null) => (await (await call(env, "/api/welcome", { session: who?.session ?? null })).json<{ banner: Banner | null }>()).banner;
const joinedDaysAgo = (env: TestEnv, id: number, days: number) =>
  env.__sqlite.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(now() - days * DAY, id);

async function register(env: TestEnv, username: string) {
  const token = randomBytes(33).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  env.__sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), csrf, now(), now() + 3600);
  const res = await call(env, "/api/auth/register", {
    method: "POST", body: { username, password: "correct-horse-battery", consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 } },
    session: { cookie: "__Host-wempo_session=" + token, csrf },
  });
  assert.equal(res.status, 201, await res.clone().text());
  return Number(env.__sqlite.prepare("SELECT id FROM users WHERE username_key = ?").get(username.toLowerCase())?.id);
}
const welcomeRows = (env: TestEnv, userId: number) =>
  env.__sqlite.prepare("SELECT label, target_post_id FROM notifications WHERE user_id = ?").all(userId).map((row) => ({ ...row }));

test("module off by default: /api/welcome 404s and sign-up sends nothing", async () => {
  const { env } = await setup({ on: false });
  assert.equal((await call(env, "/api/welcome")).status, 404);
  const id = await register(env, "quietnewbie");
  assert.deepEqual(welcomeRows(env, id), []);
});

test("guests get the banner; custom text rides as plain text", async () => {
  const { env, owner } = await setup();
  assert.deepEqual(await readWelcome(env, null), { text: "", name: null });
  assert.equal((await setSetting(env, owner, "welcome_banner_text", "hi <b>there</b>")).status, 200);
  assert.equal((await readWelcome(env, null))?.text, "hi <b>there</b>");
});

test("new members get it with their name; established members never do", async () => {
  const { env, owner } = await setup();
  const fresh = await person(env);
  const banner = await readWelcome(env, fresh);
  assert.match(String(banner?.name), /^wlmem/);
  const old = await person(env);
  joinedDaysAgo(env, old.id, 8);
  assert.equal(await readWelcome(env, old), null, "past the 7-day default");
  joinedDaysAgo(env, fresh.id, 6);
  assert.ok(await readWelcome(env, fresh), "still inside the window");
  assert.equal((await setSetting(env, owner, "welcome_banner_new_member_days", 0)).status, 200);
  assert.equal(await readWelcome(env, fresh), null, "0 days = guests only");
  assert.ok(await readWelcome(env, null));
});

test("enable_welcome_banner off hides it for everyone", async () => {
  const { env, owner } = await setup();
  assert.equal((await setSetting(env, owner, "enable_welcome_banner", false)).status, 200);
  assert.equal(await readWelcome(env, null), null);
  assert.equal(await readWelcome(env, await person(env)), null);
});

test("login_required: guests never get the banner (GHSA-5f4f)", async () => {
  const { env, owner } = await setup();
  await setSetting(env, owner, "welcome_banner_text", "secret club welcome");
  await setSetting(env, owner, "login_required", true);
  const guest = await call(env, "/api/welcome");
  assert.equal(guest.status, 403);
  assert.doesNotMatch(await guest.text(), /secret club/);
});

test("only staff change the welcome text (GHSA-8v26)", async () => {
  const { env } = await setup();
  const member = await person(env);
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: member.session, body: { key: "welcome_banner_text", value: "pwned" } })).status, 403);
  assert.equal((await readWelcome(env, null))?.text, "");
  const multi = await setup();
  assert.equal((await setSetting(multi.env, multi.owner, "welcome_banner_text", "two\nlines")).status, 400, "one line only");
});

test("sign-up sends one welcome notification (and only while both switches are on)", async () => {
  const { env, owner } = await setup();
  const plain = await register(env, "newbieone");
  assert.deepEqual(welcomeRows(env, plain), [{ label: "welcome:", target_post_id: null }]);
  await setSetting(env, owner, "welcome_message_text", "glad you made it!");
  const custom = await register(env, "newbietwo");
  assert.deepEqual(welcomeRows(env, custom).map((row) => row.label), ["welcome:glad you made it!"]);
  await setSetting(env, owner, "send_welcome_message", false);
  assert.deepEqual(welcomeRows(env, await register(env, "newbiethree")), []);
});

test("isNewMember: window edges and bad input", () => {
  const at = 1_000_000;
  assert.equal(isNewMember(at - 1, 7, at), true);
  assert.equal(isNewMember(at - 7 * DAY, 7, at), false);
  assert.equal(isNewMember(at, 0, at), false);
  assert.equal(isNewMember(null, 7, at), false);
  assert.equal(isNewMember("x", 7, at), false);
});

// ------------------------------------------------------------------ browser

test("notification view: welcome rows use the stored text or our own line", () => {
  assert.equal(notificationItemView({ id: 1, label: "welcome:hey you" }).label, "hey you");
  assert.equal(notificationItemView({ id: 2, label: "welcome:" }).label, "welcome.message");
  assert.equal(notificationItemView({ id: 3, label: "welcome:x", targetPostId: 9 }).label, "welcome:x", "post-linked rows are never the welcome note");
});

const memoryStorage = () => {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: unknown) => map.set(key, String(value)) };
};
function page(modulesOn: string | null = "welcome") {
  const doc = makeFakeDocument();
  const slot = doc.createElement("div");
  Reflect.set(doc, "querySelector", (selector: string) => (selector === 'meta[name="site-modules-on"]' && modulesOn !== null
    ? { getAttribute: () => modulesOn, content: modulesOn }
    : null));
  return { doc, slot };
}

test("paintWelcomeBanner: text only (GHSA-5mm6), name never parsed, dismiss keyed by text", () => {
  const { doc, slot } = page();
  const storage = memoryStorage();
  const box = paintWelcomeBanner(doc, slot, { text: "", name: "<img src=x onerror=alert(1)>" }, storage);
  const line = box.querySelector(".welcome-banner-text");
  assert.equal(line.textContent, "welcome.bannerMember");
  assert.equal(line.children.length, 0, "no parsed HTML");
  assert.equal(welcomeText({ text: "", name: null }), "welcome.bannerGuest");
  assert.equal(welcomeText({ text: "  staff words  ", name: "x" }), "staff words");
  box.querySelector(".welcome-banner-dismiss").dispatch("click");
  assert.equal(storage.getItem(WELCOME_DISMISS_KEY), "welcome.bannerMember");
  assert.equal(slot.querySelector(".welcome-banner"), null);
  assert.equal(paintWelcomeBanner(doc, slot, { text: "", name: "y" }, storage), null, "same text stays dismissed");
  assert.ok(paintWelcomeBanner(doc, slot, { text: "new text", name: null }, storage), "new text shows again");
  const raw = paintWelcomeBanner(doc, slot, { text: "<b>x</b>", name: null }, storage);
  assert.equal(raw.querySelector(".welcome-banner-text").textContent, "<b>x</b>");
});

test("loadWelcomeBanner: never fetches while the module is off; errors mean no banner", async () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return { banner: { text: "hi", name: null } }; };
  const off = page(null);
  assert.equal(await loadWelcomeBanner({ doc: off.doc, slot: off.slot, fetcher, storage: memoryStorage() }), null);
  assert.equal(calls, 0);
  const on = page();
  await loadWelcomeBanner({ doc: on.doc, slot: on.slot, fetcher, storage: memoryStorage() });
  assert.equal(calls, 1);
  assert.ok(on.slot.querySelector(".welcome-banner"));
  const failing = page();
  assert.equal(await loadWelcomeBanner({ doc: failing.doc, slot: failing.slot, fetcher: async () => { throw new Error("403"); }, storage: memoryStorage() }), null);
  assert.equal(failing.slot.querySelector(".welcome-banner"), null);
});
