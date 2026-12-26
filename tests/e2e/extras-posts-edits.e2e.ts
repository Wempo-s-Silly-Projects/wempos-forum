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

// Optional ways to change a post: wiki posts anyone may edit, a quick fix of
// just the words you picked, ticking a checklist, and the link on a post.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { answering, card, cardControl, expectStatus, postAs, refused, saves, unique } from "./kit.ts";

after(closeBrowser);

test("an admin makes a post a wiki, another member edits it, and turning it off stops that", async () => {
  const author = await Person.open("member_a", "member_a");
  const admin = await Person.open("admin_c", "admin_c");
  const me = await Person.open("member_b", "member_b");
  const postId = await postAs(author, `${unique("wiki")} help me finish this`);
  try {
    await me.run("extras-posts-wiki", async () => {
      await me.goto(`/posts/${postId}`);
      await card(me, postId).waitFor();
      assert.equal(await card(me, postId).locator(".wiki-toggle, .wiki-edit").count(), 0, "not a wiki yet, and not a member's call");
      await refused(me, "a member makes a wiki", "PUT", `/api/wiki-posts?post=${postId}`, {}, 403);
      await refused(me, "editing someone else's plain post", "PATCH", `/api/posts/${postId}`, { body: "nope" }, 403);

      await admin.goto(`/posts/${postId}`);
      await saves(admin, "making a wiki", "PUT", /^\/api\/wiki-posts$/, async () =>
        (await cardControl(admin, postId, ".wiki-toggle")).click());

      await me.goto(`/posts/${postId}`);
      await card(me, postId).locator(".wiki-badge").waitFor();
      await (await cardControl(me, postId, ".wiki-edit")).click();
      const words = `${unique("finished")} by somebody else`;
      await me.page.fill(`#post-edit-${postId}-body`, words);
      await saves(me, "editing a wiki", "PATCH", new RegExp(`^/api/posts/${postId}$`), () =>
        me.page.locator(`form:has(#post-edit-${postId}-body) button[type=submit]`).click());
      await author.goto(`/posts/${postId}`);
      await card(author, postId).getByText(words).waitFor();
      await author.expectClean("the writer reads the edited wiki");

      await admin.goto(`/posts/${postId}`);
      await saves(admin, "turning a wiki off", "DELETE", /^\/api\/wiki-posts$/, async () =>
        (await cardControl(admin, postId, ".wiki-toggle")).click());
      await me.goto(`/posts/${postId}`);
      await card(me, postId).getByText(words).waitFor();
      assert.equal(await card(me, postId).locator(".wiki-badge, .wiki-edit").count(), 0, "not a wiki anymore");
      await refused(me, "editing after the wiki is off", "PATCH", `/api/posts/${postId}`, { body: "nope" }, 403);
    });
  } finally {
    await author.close();
    await admin.close();
  }
});

test("picking a word in your own post and pressing edit changes only that word", async () => {
  const me = await Person.open("member_a", "member_a");
  await me.run("extras-posts-fast-edit", async () => {
    const tag = unique("fast");
    const postId = await postAs(me, `mistaek ${tag}`);
    await me.goto(`/posts/${postId}`);
    const edit = await cardControl(me, postId, '[data-action="edit-post"]');
    const pick = () => card(me, postId).locator(".post-body").first().dblclick({ position: { x: 12, y: 10 } });
    await pick();
    await answering(me, [null], () => edit.click());
    assert.equal(await me.page.locator(`#post-edit-${postId}-body`).count(), 0, "cancelling changes nothing");
    await me.expectClean("cancelling a quick edit");
    await me.goto(`/posts/${postId}`);
    const again = await cardControl(me, postId, '[data-action="edit-post"]');
    await pick();
    await saves(me, "a quick edit", "PATCH", new RegExp(`^/api/posts/${postId}$`), () =>
      answering(me, ["mistake"], () => again.click()));
    await me.goto(`/posts/${postId}`);
    await card(me, postId).getByText(`mistake ${tag}`).waitFor();
    await me.expectClean("after a quick edit");
  });
});

test("the writer ticks and unticks a checklist, and others can only look", async () => {
  const author = await Person.open("member_a", "member_a");
  const other = await Person.open("member_b", "member_b");
  const postId = await postAs(author, `${unique("list")}\n[ ] milk\n[ ] eggs`);
  const boxes = (person: Person) => card(person, postId).locator(".md-checkbox");
  try {
    await author.run("extras-posts-checklist", async () => {
      const path = new RegExp(`^/api/posts/${postId}$`);
      await author.goto(`/posts/${postId}`);
      await saves(author, "ticking", "PATCH", path, () => boxes(author).nth(1).click());
      await other.goto(`/posts/${postId}`);
      await boxes(other).nth(1).waitFor();
      assert.deepEqual([await boxes(other).nth(0).isChecked(), await boxes(other).nth(1).isChecked()], [false, true], "only eggs is ticked");
      assert.ok(await boxes(other).nth(0).isDisabled(), "others can't tick");
      await other.expectClean("reading a checklist");
      await author.goto(`/posts/${postId}`);
      await saves(author, "unticking", "PATCH", path, () => boxes(author).nth(1).click());
      await author.goto(`/posts/${postId}`);
      await boxes(author).nth(1).waitFor();
      assert.equal(await boxes(author).nth(1).isChecked(), false, "unticked after a reload");
      await author.expectClean("the checklist after a reload");
    });
  } finally {
    await other.close();
  }
});

test("the writer puts a link on a post, a bad link is explained, and a blank one takes it off", async () => {
  const author = await Person.open("member_a", "member_a");
  const other = await Person.open("member_b", "member_b");
  const admin = await Person.open("admin_c", "admin_c");
  const postId = await postAs(author, `${unique("link")} look at this`);
  const chip = (person: Person) => card(person, postId).locator("a.featured-link");
  const plain = (person: Person) => card(person, postId).locator(".plain-link", { hasText: "example.org" });
  try {
    await author.run("extras-posts-link", async () => {
      const button = () => cardControl(author, postId, '[data-action="featured-link-edit"]');
      await author.goto(`/posts/${postId}`);
      await answering(author, ["javascript:alert(1)"], async () => (await button()).click());
      await author.page.getByText("that link doesn't work. paste a full web address.").waitFor();
      await author.goto(`/posts/${postId}`);
      await saves(author, "adding a link", "PUT", /featured-link/, () =>
        answering(author, ["https://example.org/page"], async () => (await button()).click()));
      await expectStatus(author, "link saved.");
      // A new account's link is there to read, not to click (src/client/plain-links.ts).
      await other.goto(`/posts/${postId}`);
      await plain(other).waitFor();
      assert.equal(await chip(other).count(), 0, "a new member's link can't be clicked");
      assert.equal(await card(other, postId).locator('[data-action="featured-link-edit"]').count(), 0, "others can't change it");
      await refused(other, "someone else changes the link", "PUT", `/api/posts/${postId}/featured-link`, { url: "https://example.org/other" }, 403);
      await author.goto(`/posts/${postId}`);
      await author.write("DELETE", /featured-link/, () => answering(author, [""], async () => (await button()).click()));
      await expectStatus(author, "link removed.");
      await other.goto(`/posts/${postId}`);
      await card(other, postId).waitFor();
      assert.equal(await plain(other).count(), 0, "the link is gone");
      // An admin's link works right away.
      const adminPost = await postAs(admin, `${unique("admin link")} look at this`);
      await admin.goto(`/posts/${adminPost}`);
      await saves(admin, "an admin adding a link", "PUT", /featured-link/, () =>
        answering(admin, ["https://example.org/page"], async () => (await cardControl(admin, adminPost, '[data-action="featured-link-edit"]')).click()));
      await admin.expectClean("an admin adding a link");
      await other.goto(`/posts/${adminPost}`);
      const working = card(other, adminPost).locator("a.featured-link");
      await working.waitFor();
      assert.equal(await working.getAttribute("href"), "https://example.org/page");
      await other.expectClean("reading a post without its link");
      await author.expectClean("removing a link");
    });
  } finally {
    await admin.close();
    await other.close();
  }
});
