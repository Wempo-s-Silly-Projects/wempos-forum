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

// Members' own posts: the three actions that worked but showed an error on
// a local copy while every unit test passed (12-26). Each step must save AND
// show no error, in a real browser on the real local engine.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { join } from "node:path";
import { closeBrowser, Person } from "./browser.ts";
import { ROOT } from "./server.ts";

const PICTURE = join(ROOT, "tests", "e2e", "files", "pic.png");

after(closeBrowser);

test("a member posts with a picture, edits it and deletes it, with no error", async () => {
  const me = await Person.open("member_a", "member_a");
  await me.run("picture-post", async () => {
    await me.goto("/");
    const page = me.page;
    const body = `a picture post ${Date.now()}`;
    await page.fill("#post-create-new-body", body);
    await page.locator("form:has(#post-create-new-body) input[data-composer-input]").setInputFiles(PICTURE);
    const created = await me.write("POST", /^\/api\/posts$/, () =>
      page.click('form:has(#post-create-new-body) button:has-text("post message")'));
    assert.equal(created.status, 201, `posting: ${created.text}`);
    const { id } = created.json() as { id: number };
    await me.expectClean("posting with a picture");

    await me.goto(`/posts/${id}`);
    await page.locator(`article.post-card[data-post-id="${id}"] :is(.post-more-toggle, .thread-more-toggle)`).first().click();
    await page.locator(`[data-action="edit-post"][data-post-id="${id}"]`).first().click();
    await page.fill(`#post-edit-${id}-body`, `${body} (edited)`);
    const edited = await me.write("PATCH", new RegExp(`^/api/posts/${id}$`), () =>
      page.click(`form[data-form="post-edit"][data-post-id="${id}"] button[type=submit]`));
    assert.ok(edited.ok, `editing: ${edited.status} ${edited.text}`);
    await me.expectClean("editing the post");
    await page.getByText(`${body} (edited)`).first().waitFor();

    await page.locator(`article.post-card[data-post-id="${id}"] :is(.post-more-toggle, .thread-more-toggle)`).first().click();
    await page.locator(`[data-action="delete-post"][data-post-id="${id}"]`).first().click();
    const deleted = await me.write("DELETE", new RegExp(`^/api/posts/${id}$`), () => page.click("#confirm-delete"));
    assert.ok(deleted.ok, `deleting: ${deleted.status} ${deleted.text}`);
    await me.expectClean("deleting the post");
  });
});
