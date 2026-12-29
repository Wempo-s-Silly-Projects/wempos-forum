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

// Tags on posts: the writer sets them, others find the post by them, and a
// busy tag loads its older posts.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { FEED_PAGE_SIZE } from "../../constants.ts";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import { card, cardControl, expectStatus, freshMember, postAs, refused, saves, unique } from "./kit.ts";

after(closeBrowser);

test("a writer tags a post and untags it; other members can't", async () => {
  const slug = `t${unique("x").slice(2, 12)}`;
  const label = `tag ${slug}`;
  const owner = await Person.open("owner", "owner");
  assert.equal((await callAs(owner, "POST", "/api/admin/tags", { slug, label })).status, 201, "setup tag");
  await owner.close();
  const author = await Person.open("member_a", "member_a");
  const other = await Person.open("member_b", "member_b");
  const body = `${unique("tagged")} find me by tag`;
  const postId = await postAs(author, body);
  try {
    await author.run("member-posts-tags", async () => {
      const page = author.page;
      const form = page.locator(`form[data-form="thread-tags"][data-post-id="${postId}"]`);
      const setTag = async (on: boolean): Promise<void> => {
        await author.goto(`/posts/${postId}`);
        await (await cardControl(author, postId, ".thread-tags-toggle")).click();
        await form.getByLabel(label, { exact: true }).setChecked(on);
        await saves(author, on ? "tagging" : "untagging", "PUT", new RegExp(`^/api/posts/${postId}/tags$`), () =>
          form.locator("button[type=submit]").click());
        await expectStatus(author, "tags saved!");
      };
      await setTag(true);
      await author.goto(`/posts/${postId}`);
      await card(author, postId).locator(".tag-chip", { hasText: label }).waitFor();

      await other.goto(`/posts/${postId}`);
      await card(other, postId).locator(".tag-chip", { hasText: label }).click();
      await other.page.locator(`.tag-thread-link[href="/posts/${postId}"]`, { hasText: body }).waitFor();
      await other.expectClean("finding a post by its tag");
      await other.goto(`/posts/${postId}`);
      assert.equal(await other.page.locator('form[data-form="thread-tags"]').count(), 0, "no tag picker on someone else's post");
      await refused(other, "tagging someone else's post", "PUT", `/api/posts/${postId}/tags`, { tagIds: [] }, 403);

      await setTag(false);
      await author.goto(`/posts/${postId}`);
      await card(author, postId).getByText(body).waitFor();
      assert.equal(await card(author, postId).locator(".tag-chip").count(), 0, "untagged after a reload");
      await author.expectClean("untagged");
    });
  } finally {
    await author.close();
    await other.close();
  }
});

test("a tag with more posts than one page loads the older ones", async () => {
  const slug = `t${unique("x").slice(2, 12)}`;
  const owner = await Person.open("owner", "owner");
  const tag = await callAs(owner, "POST", "/api/admin/tags", { slug, label: `tag ${slug}` });
  assert.equal(tag.status, 201, "setup tag");
  await owner.close();
  const { person: me } = await freshMember("tagger");
  await me.run("member-posts-tag-page", async () => {
    const listed = await callAs(me, "GET", "/api/tags");
    const found = (listed.data as { tags: { id: number; slug: string }[] }).tags.find((entry) => entry.slug === slug);
    assert.ok(found, "setup: the new tag is listed");
    const total = FEED_PAGE_SIZE + 1;
    for (let index = 0; index < total; index += 1) {
      const id = await postAs(me, `${unique("many")} tagged post`);
      const tagged = await callAs(me, "PUT", `/api/posts/${id}/tags`, { tagIds: [found.id] });
      assert.equal(tagged.status, 200, `setup tagging: ${JSON.stringify(tagged)}`);
    }
    await me.goto(`/tag/${slug}`);
    const links = me.page.locator(".tag-thread-link");
    await links.nth(FEED_PAGE_SIZE - 1).waitFor();
    assert.equal(await links.count(), FEED_PAGE_SIZE, "one page of posts first");
    const more = me.page.locator('[data-action="load-more-tag"]');
    const older = await me.write("GET", /^\/api\/tags\//, () => more.click());
    assert.equal(older.status, 200, `older tagged posts: ${older.text}`);
    await links.nth(total - 1).waitFor();
    assert.equal(await links.count(), total, "every tagged post once");
    await more.waitFor({ state: "detached" });
    await me.expectClean("loading older tagged posts");
  });
});
