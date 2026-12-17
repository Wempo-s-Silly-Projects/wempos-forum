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

// User cards (Discourse-parity D5, module user-card): the read's gates
// (private, blocked, banned get the minimal card and nothing else), the
// public-only count, and the client card (cache, render, open/close).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { FakeNode, asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { BIO_EXCERPT_LENGTH, bioExcerpt } from "../api/user-cards.ts";
import { CARD_TTL_MS, cardCache, closeUserCard, openUserCard, renderUserCard, userCardClick } from "#client/user-card.js";

let counter = 0;
async function person(env: TestEnv, role = "member", extra: { password?: string } = {}) {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "uc" + role.slice(0, 3) + counter, role, ...extra });
  const username = (env.__sqlite.prepare("SELECT username FROM users WHERE id = ?").get(id) as { username: string }).username;
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
type CardBody = { minimal: boolean; reason?: string; username: string; role: string; bio: string; postCount: number; self: boolean; joinedAt: string; [key: string]: unknown };
const card = async (env: TestEnv, who: Person | null, name: string) => {
  const res = await call(env, "/api/user-card/" + encodeURIComponent(name), who ? { session: who.session } : {});
  return { status: res.status, body: (res.status === 200 ? await res.json() : null) as CardBody };
};

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  env.__sqlite.prepare("UPDATE users SET bio = ? WHERE id = ?").run("hi there,\n\nI like **cats**", ann.id);
  if (on) assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key: "user-card", value: true } })).status, 200);
  return { env, admin, ann, bob };
}
const LEAKY = ["role", "bio", "joinedAt", "postCount"];

test("off by default: the card read 404s", async () => {
  const { env, bob, ann } = await setup({ on: false });
  assert.equal((await card(env, bob, ann.username)).status, 404);
});

test("a visible card: role, join date, one-line bio, public-only post count", async () => {
  const { env, ann, bob, admin } = await setup();
  const root = seedPost(env.__sqlite, { authorId: ann.id, body: "public root" });
  seedPost(env.__sqlite, { authorId: ann.id, body: "a reply", parentId: root });
  seedPost(env.__sqlite, { authorId: ann.id, body: "hidden one", visibility: "hidden" });
  const seen = await card(env, bob, ann.username);
  assert.equal(seen.status, 200);
  assert.equal(seen.body.minimal, false);
  assert.equal(seen.body.username, ann.username);
  assert.equal(seen.body.role, "member");
  assert.equal(seen.body.bio, "hi there, I like **cats**");
  assert.equal(seen.body.postCount, 2, "the hidden post isn't counted for others");
  assert.equal(seen.body.self, false);
  assert.ok(!Number.isNaN(Date.parse(seen.body.joinedAt)));
  assert.equal((await card(env, ann, ann.username)).body.postCount, 3, "your own card counts everything");
  assert.equal((await card(env, admin, ann.username)).body.postCount, 3);
  assert.equal((await card(env, null, ann.username.toUpperCase())).body.username, ann.username, "guests too, any case");
  assert.equal((await card(env, bob, "nobody-here")).status, 404);
});

test("private, blocked and banned accounts get the minimal card with nothing else", async () => {
  const { env, admin, ann, bob } = await setup();
  const check = (body: CardBody, reason: string) => {
    assert.equal(body.minimal, true);
    assert.equal(body.reason, reason);
    for (const key of LEAKY) assert.equal(body[key], undefined, key);
  };
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', 1), (?, '1', 1)").run("hide_profile." + ann.id);
  check((await card(env, bob, ann.username)).body, "private");
  assert.equal((await card(env, admin, ann.username)).body.minimal, false, "staff still see it");
  assert.equal((await card(env, ann, ann.username)).body.minimal, false, "so do you");
  env.__sqlite.prepare("DELETE FROM site_settings WHERE key LIKE 'hide_profile.%'").run();
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(ann.id, bob.id);
  check((await card(env, bob, ann.username)).body, "blocked");
  check((await card(env, ann, bob.username)).body, "blocked");
  env.__sqlite.prepare("DELETE FROM blocks").run();
  seedBan(env.__sqlite, ann.id);
  const carol = await person(env);
  check((await card(env, carol, ann.username)).body, "banned");
  assert.equal((await card(env, admin, ann.username)).body.minimal, false);
});

test("bioExcerpt: one line, capped, cut with an ellipsis", () => {
  assert.equal(bioExcerpt("  a\n\n b\t c "), "a b c");
  assert.equal(bioExcerpt(null), "");
  const long = bioExcerpt("x".repeat(BIO_EXCERPT_LENGTH + 50));
  assert.equal(Array.from(long).length, BIO_EXCERPT_LENGTH);
  assert.ok(long.endsWith("…"));
  assert.equal(Array.from(bioExcerpt("😀".repeat(300))).length, BIO_EXCERPT_LENGTH, "cuts by character, not code unit");
});

test("client cache: one read per member per minute, shared, failures retried", async () => {
  let clock = 0;
  const calls: string[] = [];
  let fail = true;
  const cache = cardCache({ now: () => clock, request: async (path: string) => { calls.push(path); if (fail) throw new Error("x"); return { ok: path } as never; } });
  await assert.rejects(cache.get("Ann"));
  fail = false;
  await cache.get("ann");
  const [a, b] = [cache.get("ANN"), cache.get("ann")];
  assert.equal(a, b);
  assert.equal(calls.length, 2);
  clock = CARD_TTL_MS + 1;
  await cache.get("ann");
  assert.equal(calls.length, 3);
  assert.deepEqual(calls, ["/api/user-card/Ann", "/api/user-card/ann", "/api/user-card/ann"]);
});

const fullCard = (extra: Record<string, unknown> = {}) => ({ minimal: false, id: 5, username: "ann", avatarUrl: null, role: "owner", joinedAt: "2026-01-02T00:00:00.000Z", bio: "hey", postCount: 1, self: false, ...extra });
const walk = (nodes: readonly unknown[]): FakeNode[] => nodes.map(asFake).flatMap((node) => [node, ...node.getElementsByTagName("*")]);
const texts = (nodes: readonly unknown[]) => walk(nodes).map((node) => node.textContent);
// A fake document with a body/head and document-level lookups and listeners.
function pageDoc() {
  const root = new FakeNode("html");
  const head = new FakeNode("head");
  const body = new FakeNode("body");
  root.append(head, body);
  return makeFakeDocument({
    head, body, querySelector: (selector: string) => root.querySelector(selector),
    addEventListener: (type: string, fn: Parameters<FakeNode["addEventListener"]>[1]) => root.addEventListener(type, fn),
    removeEventListener: (type: string, fn: Parameters<FakeNode["addEventListener"]>[1]) => root.removeEventListener(type, fn),
  });
}
const after = (node: FakeNode) => { const siblings = Array.from(node.parentNode?.children ?? []); return siblings[siblings.indexOf(node) + 1] ?? null; };

test("client render: full card, the message button rules, and the minimal card", () => {
  const doc = makeFakeDocument();
  const onMessage = () => {};
  const full = renderUserCard(doc, fullCard(), { viewer: { id: 1 }, chatOn: true, onMessage });
  const all = walk(full);
  assert.ok(all.some((node) => node.className === "avatar-crowned"), "owner crown");
  assert.ok(all.some((node) => node.className === "role-badge role-badge-owner"));
  assert.ok(all.some((node) => node.className === "user-card-bio" && node.textContent === "hey"));
  const anchor = all.find((node) => node.tagName === "A") ?? assert.fail("a link");
  assert.equal(anchor.getAttribute("href") ?? anchor.href, "/users/ann");
  assert.equal(all.filter((node) => node.tagName === "BUTTON").length, 1, "message");
  const count = (opts: { viewer: { id: number } | null; chatOn: boolean; onMessage: () => void; card?: Record<string, unknown> }) => (renderUserCard(doc, fullCard(opts.card), opts) as unknown as FakeNode[]).flatMap((node) => [node, ...node.getElementsByTagName("button")]).filter((node) => node.tagName === "BUTTON").length;
  assert.equal(count({ viewer: null, chatOn: true, onMessage }), 0, "guests get no message");
  assert.equal(count({ viewer: { id: 5 }, chatOn: true, onMessage, card: { self: true } }), 0, "not on your own card");
  assert.equal(count({ viewer: { id: 1 }, chatOn: false, onMessage }), 0, "not while chat is off");
  const minimal = renderUserCard(doc, { minimal: true, reason: "private", id: 5, username: "ann", avatarUrl: null });
  const minimalAll = walk(minimal);
  assert.ok(!minimalAll.some((node) => node.tagName === "A" || node.tagName === "BUTTON"));
  assert.ok(minimalAll.some((node) => node.className === "user-card-note"));
  assert.ok(texts(minimal).every((value) => !value.includes("hey")));
});

function postAuthor(doc: ReturnType<typeof pageDoc>) {
  const article = doc.createElement("article");
  const author = doc.createElement("div");
  author.className = "post-author";
  const link = doc.createElement("a");
  link.className = "author-name";
  link.textContent = "ann";
  author.append(link);
  article.append(author);
  asFake(doc.body).append(article);
  return { article, author, link };
}

test("client open: loading line at once, then the card; errors show a line, never an empty popup", async () => {
  const doc = pageDoc();
  const { author, link } = postAuthor(doc);
  const { panel, done } = openUserCard(link, "ann", { doc, load: async () => fullCard(), chatOn: false });
  assert.equal(panel.getAttribute("role"), "dialog");
  assert.equal(panel.className, "user-card");
  assert.equal(after(author), panel, "right under the author line");
  assert.equal(panel.querySelector(".user-card-status").textContent.length > 0, true, "loading");
  await done;
  assert.ok(panel.querySelector(".user-card-head"));
  closeUserCard();
  assert.equal(after(author), null, "closed");
  assert.equal(link.ownerFocused, true, "focus goes back");
  const failed = openUserCard(link, "ann", { doc, load: async () => { throw new Error("nope"); } });
  await failed.done;
  assert.ok(failed.panel.querySelector(".user-card-status").textContent.length > 0);
  closeUserCard();
});

test("client click: plain clicks on the author open a card; modifier clicks and other links don't", () => {
  const doc = pageDoc();
  const meta = doc.createElement("meta");
  meta.setAttribute("name", "site-modules-on");
  meta.setAttribute("content", "topic-timers,user-card");
  asFake(doc.head).append(meta);
  const { link } = postAuthor(doc);
  const click = (target: FakeNode, extra: Record<string, unknown> = {}) => {
    const event = { target, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
    return [userCardClick(event, { doc }), event.defaultPrevented];
  };
  assert.deepEqual(click(link, { ctrlKey: true }), [false, false]);
  assert.deepEqual(click(link, { button: 1 }), [false, false]);
  const other = doc.createElement("a");
  asFake(doc.body).append(other);
  assert.deepEqual(click(other), [false, false]);
  assert.deepEqual(click(link), [true, true]);
  assert.ok(asFake(doc.body).querySelector(".user-card"));
  assert.deepEqual(click(link), [true, true], "second click closes");
  assert.equal(asFake(doc.body).querySelector(".user-card"), null);
});
