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

// Banner (Discourse-parity A3): staff-only PUT/DELETE, visibility-checked
// GET, off-by-default module, plain-text painting. Pins Discourse's
// GHSA-8v26-9f7h-jc8x (members promoting their own topic), GHSA-5f4f-35fx-gqhq
// (banner reaching guests on login-required sites) and GHSA-5mm6-j5vq-6884
// (HTML in a banner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { BANNER_EXCERPT_CHARS, BANNER_KEY } from "../api/banner.ts";
import { BANNER_DISMISS_KEY, bannerPostId, loadBanner, paintBanner, paintBannerButton } from "#client/banner.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "bn" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin"); // stored 'admin' = public owner
  const staff = await person(env, "moderator"); // stored 'moderator' = public admin
  const member = await person(env);
  if (on) {
    const saved = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "banner", value: true } });
    assert.equal(saved.status, 200);
  }
  const postId = seedPost(env.__sqlite, { authorId: member.id, body: "big news ||the twist|| <b>tonight</b>" });
  return { env, owner, staff, member, postId };
}

const setBanner = (env: TestEnv, who: { session: ForgedSession } | null | undefined, postId: unknown) => call(env, "/api/admin/banner", { method: "PUT", session: who?.session ?? null, body: { postId } });
const readBanner = async (env: TestEnv, who?: { session: ForgedSession } | null) =>
  (await (await call(env, "/api/banner", { session: who?.session ?? null })).json<{ banner: { postId: unknown; author: string; excerpt: string } }>()).banner;
const stored = (env: TestEnv) => env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = ?").get(BANNER_KEY)?.value ?? null;

test("module off by default: both banner routes 404", async () => {
  const { env, staff, postId } = await setup({ on: false });
  assert.equal((await call(env, "/api/banner")).status, 404);
  assert.equal((await setBanner(env, staff, postId)).status, 404);
  assert.equal(stored(env), null);
});

test("only staff set the banner (GHSA-8v26): members, guests and banned staff are refused", async () => {
  const { env, staff, member, postId } = await setup();
  assert.equal((await setBanner(env, member, postId)).status, 403);
  assert.ok([401, 403].includes((await setBanner(env, null, postId)).status), "guest refused");
  assert.equal(stored(env), null);
  const banned = await person(env, "moderator");
  seedBan(env.__sqlite, banned.id);
  assert.notEqual((await setBanner(env, banned, postId)).status, 200);
  assert.equal(stored(env), null);
  const ok = await setBanner(env, staff, postId);
  assert.equal(ok.status, 200);
  assert.equal(stored(env), String(postId));
});

test("a post edit can never make a banner (GHSA-8v26 mass assignment)", async () => {
  const { env, member, postId } = await setup();
  for (const extra of [{ banner: true }, { isBanner: true }, { pinnedGlobally: true }]) {
    await call(env, "/api/posts/" + postId, { method: "PATCH", session: member.session, body: { body: "edited text here", ...extra } });
  }
  assert.equal(stored(env), null);
});

test("only a public root post can be the banner", async () => {
  const { env, staff, member, postId } = await setup();
  const reply = seedPost(env.__sqlite, { authorId: member.id, body: "a reply", parentId: postId });
  assert.equal((await setBanner(env, staff, reply)).status, 400);
  const hidden = seedPost(env.__sqlite, { authorId: member.id, body: "hidden", visibility: "hidden" });
  assert.equal((await setBanner(env, staff, hidden)).status, 400);
  assert.equal((await setBanner(env, staff, 999999)).status, 404);
  for (const bad of ["1", 0, -2, 1.5, null]) assert.equal((await setBanner(env, staff, bad)).status, 400, String(bad));
  assert.equal(stored(env), null);
});

test("GET: plain text excerpt with spoilers masked, for guests and members alike", async () => {
  const { env, owner, member, postId } = await setup();
  await setBanner(env, owner, postId);
  for (const who of [null, member]) {
    const banner = await readBanner(env, who);
    assert.equal(banner.postId, postId);
    assert.match(banner.author, /^bnmem/);
    assert.doesNotMatch(banner.excerpt, /the twist/, "spoiler masked");
    assert.match(banner.excerpt, /<b>tonight<\/b>/, "sent as text, painted as text");
  }
  const long = seedPost(env.__sqlite, { authorId: member.id, body: "x".repeat(1000) });
  await setBanner(env, owner, long);
  assert.equal((await readBanner(env, null)).excerpt.length, BANNER_EXCERPT_CHARS + 1, "cut with an ellipsis");
});

test("the visibility law: hidden post, banned author and blocks all hide the banner", async () => {
  const { env, owner, staff, member, postId } = await setup();
  await setBanner(env, owner, postId);
  const viewer = await person(env);
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(viewer.id, member.id, now());
  assert.equal(await readBanner(env, viewer), null, "blocked author");
  assert.ok(await readBanner(env, null));
  seedBan(env.__sqlite, member.id);
  assert.equal(await readBanner(env, null), null, "banned author");
  assert.ok(await readBanner(env, staff), "staff still see it");
  env.__sqlite.prepare("DELETE FROM bans").run();
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(postId);
  assert.equal(await readBanner(env, null), null, "hidden post");
  env.__sqlite.prepare("DELETE FROM posts WHERE id = ?").run(postId);
  assert.equal(await readBanner(env, null), null, "deleted post");
});

test("DELETE takes the banner down; staff only", async () => {
  const { env, staff, member, postId } = await setup();
  await setBanner(env, staff, postId);
  assert.equal((await call(env, "/api/admin/banner", { method: "DELETE", session: member.session })).status, 403);
  assert.equal(stored(env), String(postId));
  assert.equal((await call(env, "/api/admin/banner", { method: "DELETE", session: staff.session })).status, 200);
  assert.equal(stored(env), null);
  assert.equal(await readBanner(env, null), null);
});

test("login_required: guests never get the banner (GHSA-5f4f)", async () => {
  const { env, owner, member, postId } = await setup();
  await setBanner(env, owner, postId);
  await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "login_required", value: true } });
  const guest = await call(env, "/api/banner");
  assert.equal(guest.status, 403);
  assert.doesNotMatch(await guest.text(), /big news/);
  assert.equal((await readBanner(env, member)).postId, postId);
});

// ------------------------------------------------------------------ browser

function page({ modulesOn = "banner" }: { modulesOn?: string | null } = {}) {
  const doc = makeFakeDocument();
  const body = doc.createElement("body");
  const header = doc.createElement("header");
  header.className = "site-header";
  body.append(header, doc.createElement("main"));
  doc.querySelector = (selector: string) => {
    if (selector === 'meta[name="site-modules-on"]') return modulesOn === null ? null : { getAttribute: () => modulesOn, content: modulesOn };
    return body.querySelector(selector);
  };
  Object.assign(doc, { querySelectorAll: (selector: string) => body.querySelectorAll(selector) });
  return { doc, body };
}
const memoryStorage = () => {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: unknown) => map.set(key, String(value)) };
};

test("paintBanner: text only, links to the post, dismiss remembers that banner", () => {
  const { doc, body } = page();
  const storage = memoryStorage();
  const bar = paintBanner(doc, { postId: 7, excerpt: "<img src=x onerror=alert(1)>" }, storage);
  assert.equal(bar.querySelector(".site-banner-text").textContent, "<img src=x onerror=alert(1)>");
  assert.equal(bar.querySelector(".site-banner-text").children.length, 0, "no parsed HTML");
  assert.equal(bar.querySelector(".site-banner-link").getAttribute("href") ?? bar.querySelector(".site-banner-link").href, "/posts/7");
  assert.deepEqual(Array.from(body.children).map((node) => node.className), ["site-header", "site-banner", ""]);
  bar.querySelector(".site-banner-dismiss").dispatch("click");
  assert.equal(storage.getItem(BANNER_DISMISS_KEY), "7");
  assert.equal(body.querySelector(".site-banner"), null);
  assert.equal(paintBanner(doc, { postId: 7, excerpt: "again" }, storage), null, "same banner stays dismissed");
  assert.ok(paintBanner(doc, { postId: 8, excerpt: "a new one" }, storage), "a new banner shows again");
  assert.equal(paintBanner(doc, null, storage), null);
  assert.equal(body.querySelector(".site-banner"), null, "no banner removes the bar");
});

test("loadBanner: never fetches while the opt-in module is off; keeps the id for the staff toggle", async () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return { banner: { postId: 3, excerpt: "hi" } }; };
  await loadBanner({ doc: page({ modulesOn: null }).doc, fetcher, storage: memoryStorage() });
  await loadBanner({ doc: page({ modulesOn: "checklist" }).doc, fetcher, storage: memoryStorage() });
  assert.equal(calls, 0);
  assert.equal(bannerPostId(), null);
  const on = page();
  await loadBanner({ doc: on.doc, fetcher, storage: memoryStorage() });
  assert.equal(calls, 1);
  assert.equal(bannerPostId(), 3);
  assert.ok(on.body.querySelector(".site-banner"));
  await loadBanner({ doc: on.doc, fetcher: async () => { throw new Error("403"); }, storage: memoryStorage() });
  assert.equal(bannerPostId(), null, "a refused fetch (guest on a login-required forum) means no banner");
  assert.equal(on.body.querySelector(".site-banner"), null);
});

test("a post painted before the banner loaded gets its staff button put right", async () => {
  const { doc, body } = page();
  const buttons = [3, 4].map((postId) => {
    const button = doc.createElement("button");
    paintBannerButton(button, postId);
    // A real page mirrors dataset into the attribute; the fake one doesn't.
    button.setAttribute("data-action", "banner-set");
    body.append(button);
    return button;
  });
  assert.deepEqual(buttons.map((b) => b.dataset.action), ["banner-set", "banner-set"], "nothing loaded yet");
  await loadBanner({ doc, fetcher: async () => ({ banner: { postId: 3, excerpt: "hi" } }), storage: memoryStorage() });
  assert.deepEqual(buttons.map((b) => b.dataset.action), ["banner-clear", "banner-set"]);
  assert.notEqual(buttons[0]?.textContent, buttons[1]?.textContent, "the words follow the action");
  await loadBanner({ doc, fetcher: async () => ({ banner: null }), storage: memoryStorage() });
  assert.deepEqual(buttons.map((b) => b.dataset.action), ["banner-set", "banner-set"]);
});
