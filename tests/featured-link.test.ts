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

// Link posts (Discourse-parity A11, module "featured-link"): a root post can
// carry one outside link. Off by default. Pins GHSA-695w-7fv8-mxg3 (stored
// XSS through the featured link): only absolute http(s) links without
// credentials are stored, and the chip is built with setAttribute +
// textContent, never markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import type { TestEnv } from "./helpers/d1.ts";
import type { ForgedSession } from "./helpers/seed.ts";

type Who = { session: ForgedSession } | null | undefined;
import { FEATURED_LINK_MAX, featuredLinkHost, safeFeaturedLink } from "#client/featured-link-url.js";
import { askFeaturedLink, createFeaturedLinkButton, createFeaturedLinkChip } from "#client/featured-link.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "fl" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const author = await person(env);
  const other = await person(env);
  if (on) {
    const saved = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "featured-link", value: true } });
    assert.equal(saved.status, 200);
  }
  const root = seedPost(env.__sqlite, { authorId: author.id, body: "a post with a link" });
  return { env, owner, staff, author, other, root };
}
const setLink = (env: TestEnv, who: Who, id: number, url: unknown) =>
  call(env, "/api/posts/" + id + "/featured-link", { method: "PUT", session: who?.session ?? null, body: { url } });
const dropLink = (env: TestEnv, who: Who, id: number) => call(env, "/api/posts/" + id + "/featured-link", { method: "DELETE", session: who?.session ?? null });
const feedLink = async (env: TestEnv, who: Who, id: number) => {
  const posts = ((await (await call(env, "/api/posts", { session: who?.session ?? null })).json()) as { posts?: { id: number; featuredLink?: unknown }[] }).posts || [];
  return posts.find((post) => post.id === id)?.featuredLink;
};

test("safeFeaturedLink keeps only absolute http(s) links", () => {
  assert.equal(safeFeaturedLink("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(safeFeaturedLink("  http://example.com  "), "http://example.com/");
  for (const bad of [
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>x</b>", "vbscript:x",
    "/relative/path", "//example.com/x", "example.com", "ftp://example.com/",
    "https://user:pass@example.com/", "https://example.com/\u0000x", "https://exa\nmple.com/",
    "https:\\\\example.com", "", null, undefined, 42, {},
    "https://example.com/" + "a".repeat(FEATURED_LINK_MAX),
  ]) assert.equal(safeFeaturedLink(bad), "", String(bad));
  assert.equal(featuredLinkHost("https://www.example.com/x"), "example.com");
  assert.equal(featuredLinkHost("https://bücher.example/"), "xn--bcher-kva.example");
});

test("the route answers 404 while the module is off, and the feed has no link", async () => {
  const { env, author, root } = await setup({ on: false });
  assert.equal((await setLink(env, author, root, "https://example.com/")).status, 404);
  assert.equal((await dropLink(env, author, root)).status, 404);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 0)").run("featured_link." + root, "https://example.com/");
  assert.equal(await feedLink(env, author, root), null);
});

test("the author sets, replaces and removes a link; the feed carries it", async () => {
  const { env, author, other, root } = await setup();
  const saved = await setLink(env, author, root, "https://example.com/story");
  assert.equal(saved.status, 200);
  assert.equal(((await saved.json()) as { featuredLink: unknown }).featuredLink, "https://example.com/story");
  assert.equal(await feedLink(env, other, root), "https://example.com/story");
  assert.equal((await setLink(env, author, root, "https://example.org/")).status, 200);
  assert.equal(await feedLink(env, null, root), "https://example.org/");
  assert.equal((await dropLink(env, author, root)).status, 200);
  assert.equal(await feedLink(env, other, root), null);
});

test("only the author or staff, only roots, only real links", async () => {
  const { env, owner, staff, author, other, root } = await setup();
  assert.equal((await setLink(env, other, root, "https://example.com/")).status, 403);
  assert.equal((await dropLink(env, other, root)).status, 403);
  assert.ok([401, 403].includes((await setLink(env, null, root, "https://example.com/")).status));
  assert.equal((await setLink(env, staff, root, "https://example.com/s")).status, 200);
  assert.equal((await setLink(env, owner, root, "https://example.com/o")).status, 200);
  assert.equal((await setLink(env, author, root, "javascript:alert(1)")).status, 400);
  assert.equal(await feedLink(env, author, root), "https://example.com/o");
  const reply = seedPost(env.__sqlite, { authorId: author.id, body: "a reply", parentId: root });
  assert.equal((await setLink(env, author, reply, "https://example.com/")).status, 400);
  assert.equal((await setLink(env, author, 999999, "https://example.com/")).status, 404);
});

test("a hidden post 404s for members; a locked post refuses its author but not staff", async () => {
  const { env, staff, author, root } = await setup();
  const hidden = seedPost(env.__sqlite, { authorId: author.id, body: "hidden one", visibility: "hidden" });
  assert.equal((await setLink(env, author, hidden, "https://example.com/")).status, 404);
  env.__sqlite.prepare("INSERT INTO thread_locks (post_id, locked_by, locked_at) VALUES (?, ?, 0)").run(root, staff.id);
  assert.equal((await setLink(env, author, root, "https://example.com/")).status, 403);
  assert.equal((await setLink(env, staff, root, "https://example.com/")).status, 200);
});

const docWith = (on: boolean) => makeFakeDocument({
  querySelector: (selector: string) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "featured-link" } : null),
});

test("the chip is a plain link built through the DOM, never markup", () => {
  const doc = docWith(true);
  const chip = createFeaturedLinkChip(doc, { id: 1, parent: null, featuredLink: "https://www.example.com/\"><b>x</b>" });
  assert.equal(chip.tagName, "A");
  assert.equal(chip.attributes.href, "https://www.example.com/%22%3E%3Cb%3Ex%3C/b%3E");
  assert.equal(chip.attributes.rel, "nofollow ugc noopener noreferrer");
  assert.equal(chip.attributes.target, "_blank");
  assert.equal(chip.textContent, "example.com");
  assert.equal(chip.innerHTML, undefined);
  assert.equal(createFeaturedLinkChip(doc, { id: 1, parent: null, featuredLink: "javascript:alert(1)" }), null);
  assert.equal(createFeaturedLinkChip(doc, { id: 1, parent: null, featuredLink: "https://example.com/a b" }), null);
  assert.equal(createFeaturedLinkChip(doc, { id: 2, parent: 1, featuredLink: "https://example.com/" }), null);
  assert.equal(createFeaturedLinkChip(docWith(false), { id: 1, parent: null, featuredLink: "https://example.com/" }), null);
});

test("the edit button shows for the author and staff only; the prompt checks links", () => {
  const doc = docWith(true);
  const post = { id: 5, parent: null, author: { id: 9 }, featuredLink: null };
  assert.equal(createFeaturedLinkButton(doc, post, { id: 9, role: "member" }).dataset.action, "featured-link-edit");
  assert.ok(createFeaturedLinkButton(doc, post, { id: 1, role: "admin" }));
  assert.equal(createFeaturedLinkButton(doc, post, { id: 3, role: "member" }), null);
  assert.equal(createFeaturedLinkButton(doc, post, null), null);
  assert.equal(createFeaturedLinkButton(docWith(false), post, { id: 9, role: "member" }), null);
  const win = (answer: string | null) => ({ prompt: () => answer });
  assert.equal(askFeaturedLink(win(null)), null);
  assert.deepEqual(askFeaturedLink(win("  ")), { clear: true });
  assert.deepEqual(askFeaturedLink(win("https://example.com/")), { url: "https://example.com/" });
  assert.ok((askFeaturedLink(win("javascript:alert(1)")) as { error?: unknown } | null)?.error);
});
