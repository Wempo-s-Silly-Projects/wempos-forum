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

// Optional writing help for staff: saved replies and shared drafts. Members
// get no buttons for them and the server refuses them too.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import { card, eventually, openDeskPage, postAs, refused, replyInThread, saves, unique, valuesOf } from "./kit.ts";

after(closeBrowser);

test("staff drop a saved reply into the reply box and send it; members have no saved replies", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const me = await Person.open("member_b", "member_b");
  const title = unique("canned");
  const words = `${unique("hello")} thanks for asking!`;
  const made = await callAs(admin, "POST", "/api/admin/canned-replies", { title, body: words });
  assert.ok(made.status < 300, `setup saved reply: ${JSON.stringify(made)}`);
  const threadId = await postAs(me, `${unique("ask")} a question`);
  try {
    await admin.run("extras-posts-canned", async () => {
      await me.goto(`/posts/${threadId}`);
      await me.page.locator(`#reply-${threadId}-body`).waitFor();
      assert.equal(await me.page.locator(".composer-tool-canned").count(), 0, "no saved replies button for members");
      await refused(me, "a member reads saved replies", "GET", "/api/canned-replies", undefined, 403);

      const form = admin.page.locator(`form[data-form="reply"][data-post-id="${threadId}"]`);
      await admin.goto(`/posts/${threadId}`);
      await form.locator(".composer-tool-canned").click();
      await admin.page.locator(".canned-replies-search").fill(title);
      const picks = admin.page.locator(".canned-replies-item");
      await picks.filter({ hasText: title }).waitFor();
      assert.equal(await picks.filter({ visible: true }).count(), 1, "the search finds just that one");
      await saves(admin, "using a saved reply", "POST", /^\/api\/canned-replies\/[^/]+\/use$/, () => picks.filter({ hasText: title }).click());
      assert.equal((await admin.page.locator(`#reply-${threadId}-body`).inputValue()).trim(), words, "the reply is in the box");
      const replyId = await replyInThread(admin, threadId, words);
      await me.goto(`/posts/${threadId}`);
      await card(me, replyId).getByText(words).waitFor();
      await admin.expectClean("sending a saved reply");
      await me.expectClean("reading the answer");
    });
  } finally {
    await me.close();
  }
});

test("admins share drafts: one writes it, another changes and publishes it, one is deleted", async () => {
  const owner = await Person.open("owner", "owner");
  const admin = await Person.open("admin_c", "admin_c");
  const member = await Person.open("member_b", "member_b");
  const words = `${unique("shared")} coming soon`;
  const scrap = `${unique("scrap")} never mind`;
  const listed = (person: Person) => valuesOf(person.page.locator(".shared-draft .shared-draft-body"));
  const drafts = /^\/api\/(admin\/)?shared-drafts(\/\d+)?$/;
  try {
    await admin.run("extras-posts-shared-drafts", async () => {
      const page = owner.page;
      await openDeskPage(owner, "/admin/shared-drafts");
      for (const text of [words, scrap]) {
        await page.locator(".shared-drafts > .shared-draft-form .shared-draft-body").fill(text);
        await saves(owner, "saving a shared draft", "POST", drafts, () =>
          page.locator(".shared-drafts > .shared-draft-form button[type=submit]").click());
        await eventually("the saved draft is listed", async () => (await listed(owner)).includes(text));
      }
      await openDeskPage(admin, "/admin/shared-drafts");
      const row = async (text: string) => {
        const values = await listed(admin);
        assert.ok(values.includes(text), `the other admin sees the draft: ${values.join(" | ")}`);
        return admin.page.locator(".shared-draft").nth(values.indexOf(text));
      };
      await admin.page.locator(".shared-draft").first().waitFor();
      await saves(admin, "deleting a shared draft", "DELETE", drafts, async () => (await row(scrap)).getByRole("button", { name: "delete" }).click());
      await eventually("the deleted draft is gone", async () => !(await listed(admin)).includes(scrap));
      const edited = `${words}, now with more`;
      const mine = await row(words);
      await mine.locator(".shared-draft-body").fill(edited);
      await saves(admin, "changing a shared draft", "PUT", drafts, () => mine.locator("button[type=submit]").click());
      await openDeskPage(admin, "/admin/shared-drafts");
      await admin.page.locator(".shared-draft").first().waitFor();
      const posted = await saves(admin, "publishing a shared draft", "POST", /^\/api\/posts$/, async () =>
        (await row(edited)).getByRole("button", { name: "publish" }).click());
      const { id } = posted.json() as { id: number };
      await member.goto(`/posts/${id}`);
      await card(member, id).getByText(edited).waitFor();
      await member.expectClean("reading a published draft");
      const listPath = "/api/shared-drafts";
      await openDeskPage(admin, "/admin/shared-drafts");
      await admin.page.locator(".shared-drafts").waitFor();
      assert.ok(!(await listed(admin)).includes(edited), "a published draft leaves the list");
      await refused(member, "a member reads shared drafts", "GET", listPath, undefined, 403);
    });
  } finally {
    await owner.close();
    await member.close();
  }
});
