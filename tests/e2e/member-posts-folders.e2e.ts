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

// Bookmark folders: make one, put saved posts in it, rename it, take a post
// out, delete it. The posts stay saved, and nobody else can touch a folder.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import { answering, card, expectStatus, freshMember, postAs, refused, saves, unique } from "./kit.ts";

after(closeBrowser);

const FOLDERS = "/api/me/bookmark-folders";

test("a member sorts saved posts into a folder, renames it and deletes it", async () => {
  const { person: me } = await freshMember("folders");
  const other = await Person.open("member_b", "member_b");
  const inside = `${unique("inside")} goes in the folder`;
  const outside = `${unique("outside")} stays out`;
  const insideId = await postAs(other, inside);
  const outsideId = await postAs(other, outside);
  try {
    await me.run("member-posts-folders", async () => {
      const page = me.page;
      for (const id of [insideId, outsideId]) {
        assert.ok((await callAs(me, "PUT", `/api/posts/${id}/bookmark`)).status < 300, "setup bookmark");
      }
      await me.goto("/bookmarks");
      const name = unique("reading");
      const made = await saves(me, "making a folder", "POST", new RegExp(`^${FOLDERS}$`), () =>
        answering(me, [name], () => page.click('[data-action="folder-create"]')));
      const folderId = (made.json() as { folder: { id: number } }).folder.id;
      await page.waitForURL(new RegExp(`/bookmarks\\?folder=${folderId}$`));
      await page.getByRole("heading", { name, exact: true }).waitFor();
      await page.getByText("nothing in this folder yet.").waitFor();
      await me.expectClean("opening the new folder");

      await me.goto("/bookmarks");
      await saves(me, "adding a post to a folder", "PUT", new RegExp(`^${FOLDERS}/${folderId}/items/${insideId}$`), () =>
        card(me, insideId).locator("select.folder-add").selectOption({ label: name }));
      await expectStatus(me, `added to ${name}!`);
      await page.locator(".saved-filters a", { hasText: name }).click();
      await card(me, insideId).getByText(inside).waitFor();
      assert.equal(await card(me, outsideId).count(), 0, "only the post put in the folder is in it");

      const renamed = unique("later");
      await saves(me, "renaming a folder", "PATCH", new RegExp(`^${FOLDERS}/${folderId}$`), () =>
        answering(me, [renamed], () => page.click('[data-action="folder-rename"]')));
      await me.goto(`/bookmarks?folder=${folderId}`);
      await page.getByRole("heading", { name: renamed, exact: true }).waitFor();
      await card(me, insideId).waitFor();
      await me.expectClean("the renamed folder after a reload");

      // Somebody else can't read, rename, fill or delete it.
      await other.goto("/about");
      await refused(other, "reading someone's folder", "GET", `${FOLDERS}/${folderId}/items`, {}, 404);
      await refused(other, "renaming someone's folder", "PATCH", `${FOLDERS}/${folderId}`, { name: "mine now" }, 404);

      await saves(me, "taking a post out of a folder", "DELETE", new RegExp(`^${FOLDERS}/${folderId}/items/${insideId}$`), () =>
        card(me, insideId).locator('[data-action="folder-remove-item"]').click());
      await expectStatus(me, "removed from the folder.");
      await card(me, insideId).waitFor({ state: "detached" });

      // Saying no to the question keeps the folder; yes deletes it.
      await answering(me, [false], () => page.click('[data-action="folder-delete"]'));
      await saves(me, "deleting a folder", "DELETE", new RegExp(`^${FOLDERS}/${folderId}$`), () =>
        answering(me, [true], () => page.click('[data-action="folder-delete"]')));
      await page.waitForURL(/\/bookmarks$/);
      await me.goto("/bookmarks");
      await card(me, insideId).waitFor();
      await card(me, outsideId).waitFor();
      assert.equal(await page.locator(".saved-filters a", { hasText: renamed }).count(), 0, "the folder is gone, the posts stay saved");
      await me.expectClean("saved posts after deleting the folder");
    });
  } finally {
    await other.close();
  }
});
