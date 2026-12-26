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

// Only their writer can change a post, a report reaches the admins once, and
// what deleting takes with it. Each from both sides: who may, who may not.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import {
  answering, card, cardControl, expectStatus, freshMember, openDeskPage, openMissingPost, postAs, refused, replyAs, saves, unique,
} from "./kit.ts";

after(closeBrowser);

test("only the writer can edit or delete a post, and leaving an edit keeps the old text", async () => {
  const author = await Person.open("member_a", "member_a");
  const other = await Person.open("member_b", "member_b");
  const body = `${unique("mine")} hands off`;
  const postId = await postAs(author, body);
  try {
    for (const [person, who] of [[other, "another member"], [await Person.open("admin_c", "admin_c"), "an admin"]] as const) {
      await person.run(`member-posts-not-mine-${who}`, async () => {
        await person.goto(`/posts/${postId}`);
        await card(person, postId).getByText(body).waitFor();
        assert.equal(await card(person, postId).locator('[data-action="edit-post"], [data-action="delete-post"]').count(), 0, `${who} gets no edit or delete`);
        await refused(person, `${who} edits it anyway`, "PATCH", `/api/posts/${postId}`, { body: "changed by someone else" }, 403);
        await refused(person, `${who} deletes it anyway`, "DELETE", `/api/posts/${postId}`, {}, 403);
      });
    }
    await author.run("member-posts-cancel-edit", async () => {
      const page = author.page;
      await author.goto(`/posts/${postId}`);
      await (await cardControl(author, postId, '[data-action="edit-post"]')).click();
      const box = page.locator(`#post-edit-${postId}-body`);
      assert.equal(await box.inputValue(), body, "the edit starts from the saved text");
      await box.fill("half an idea");
      const cancel = card(author, postId).locator('[data-action="cancel-edit"]');
      await answering(author, [false], () => cancel.click());
      assert.equal(await box.inputValue(), "half an idea", "saying no keeps the edit open");
      await answering(author, [true], () => cancel.click());
      await card(author, postId).getByText(body).waitFor();
      await author.goto(`/posts/${postId}`);
      await card(author, postId).getByText(body).waitFor();
      assert.equal(await card(author, postId).locator(".post-edited").count(), 0, "nothing was saved");
      await author.expectClean("leaving an edit");
    });
  } finally {
    await other.close();
    await author.close();
  }
});

test("a member reports a post once, and the admins see who and why", async () => {
  const author = await Person.open("member_a", "member_a");
  const postId = await postAs(author, `${unique("rude")} please report me`);
  const { person: me, username } = await freshMember("reporter");
  const reason = `${unique("reason")} this is rude`;
  try {
    await me.run("member-posts-report", async () => {
      const page = me.page;
      await me.goto(`/posts/${postId}`);
      await (await cardControl(me, postId, '[data-action="report"]')).click();
      await page.locator("#report-dialog[open]").waitFor();
      await page.locator('#report-dialog [data-action="close-report"]').click();
      await page.locator("#report-dialog[open]").waitFor({ state: "detached" });
      const send = async (): Promise<void> => {
        await (await cardControl(me, postId, '[data-action="report"]')).click();
        await page.fill("#report-reason", reason);
        await page.locator("#report-dialog button[type=submit]").click();
      };
      await saves(me, "reporting a post", "POST", new RegExp(`^/api/posts/${postId}/reports$`), send);
      await expectStatus(me, "report sent to the admins.");
      await page.locator("#report-dialog[open]").waitFor({ state: "detached" });

      // Twice is told apart from a failure.
      me.allow({ method: "POST", path: /\/reports$/, status: 409 });
      await me.write("POST", new RegExp(`^/api/posts/${postId}/reports$`), send);
      assert.match(await me.errorLine(), /already have an open report/);
      await me.goto(`/posts/${postId}`);
      await me.expectClean("reporting twice");
      await refused(me, "a member reads the reports", "GET", "/api/admin/reports", {}, 403);
    });
    const admin = await Person.open("admin_c", "admin_c");
    await admin.run("member-posts-report-admin", async () => {
      await openDeskPage(admin, "/admin/reports");
      const row = admin.page.locator(".desk-content").getByText(reason);
      await row.first().waitFor();
      assert.equal(await row.count(), 1, "one report, not two");
      await admin.expectClean("the report reached the admins");
      const listed = await callAs(admin, "GET", "/api/admin/reports");
      const mine = JSON.stringify((listed.data as { reports: { reason: string }[] }).reports.filter((entry) => entry.reason === reason));
      assert.ok(mine.includes(username) && mine.includes(String(postId)), `the report names its sender and post: ${mine}`);
    });
  } finally {
    await author.close();
  }
});

test("deleting a reply keeps the answers under it, and deleting a post takes it away for everyone", async () => {
  const me = await Person.open("member_a", "member_a");
  const other = await Person.open("member_b", "member_b");
  try {
    await me.run("member-posts-delete-tree", async () => {
      const page = me.page;
      const threadId = await postAs(me, `${unique("tree")} the whole post`);
      const replyId = await replyAs(me, threadId, `${unique("branch")} a reply that goes`);
      const answer = `${unique("leaf")} an answer that stays`;
      const answerId = await replyAs(other, replyId, answer);
      const remove = async (id: number): Promise<void> => {
        await (await cardControl(me, id, '[data-action="delete-post"]')).click();
        await page.locator("#confirm-dialog[open]").waitFor();
        // First a no: nothing happens.
        await page.click('#confirm-dialog [data-action="confirm-cancel"]');
        await page.locator("#confirm-dialog[open]").waitFor({ state: "detached" });
        await (await cardControl(me, id, '[data-action="delete-post"]')).click();
        await saves(me, `deleting ${id}`, "DELETE", new RegExp(`^/api/posts/${id}$`), () => page.click("#confirm-delete"));
      };
      await me.goto(`/posts/${threadId}`);
      await remove(replyId);
      await other.goto(`/posts/${threadId}`);
      await card(other, answerId).getByText(answer).waitFor();
      assert.equal(await card(other, replyId).count(), 0, "the deleted reply is gone for others too");
      await other.expectClean("the post after a reply was deleted");

      await me.goto(`/posts/${threadId}`);
      await remove(threadId);
      const gone = await callAs(other, "GET", `/api/posts/${answerId}`);
      other.problems.length = 0;
      assert.equal(gone.status, 404, "answers go with their post");
      await openMissingPost(other, threadId);
    });
  } finally {
    await me.close();
    await other.close();
  }
});
