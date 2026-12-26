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

// Members writing: a text post to every board a member can pick, replies,
// reply-to-a-reply, quotes, sub-replies, editing and deleting a reply, edit
// history, a picture on a reply, taking a file back out of the composer and
// the gallery picker's upload. (posts.e2e.ts covers the picture post and
// editing/deleting a top-level post.) Every step must save, show what it
// saved, and leave no error behind.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import { card, cardControl, expectStatus, PICTURE, postAs, replyInThread, unique } from "./kit.ts";

after(closeBrowser);

test("a member posts a text post to every board the picker offers", async () => {
  const me = await Person.open("member_a", "member_a");
  await me.run("member-posts-boards", async () => {
    await me.goto("/");
    const page = me.page;
    const boards = await page.locator("#post-create-new-board option").evaluateAll((options) =>
      options.map((option) => (option as unknown as { value: string }).value));
    assert.ok(boards.length >= 5, `board choices: ${boards.join(",")}`);
    assert.ok(!boards.includes("updates"), "a member must not be offered the staff-only updates board");
    for (const board of boards) {
      await me.goto("/");
      const body = `${unique("board")} a post for ${board}`;
      await page.selectOption("#post-create-new-board", board);
      await page.fill("#post-create-new-body", body);
      const created = await me.write("POST", /^\/api\/posts$/, () =>
        page.click('form:has(#post-create-new-body) button:has-text("post message")'));
      assert.equal(created.status, 201, `posting to ${board}: ${created.text}`);
      const { id } = created.json() as { id: number };
      await page.waitForURL(new RegExp(`/posts/${id}$`));
      await card(me, id).getByText(body).waitFor();
      await expectStatus(me, "your post is live");
      const saved = await callAs(me, "GET", `/api/posts/${id}`);
      assert.equal((saved.data as { board?: string }).board, board, `board saved for ${board}`);
      await me.expectClean(`posting to ${board}`);
    }
  });
});

test("replies: reply, reply to a reply, sub-replies, quote, edit, history, delete", async () => {
  const author = await Person.open("member_a", "member_a");
  const threadId = await postAs(author, `${unique("thread")} a thread for replies`);
  const me = await Person.open("member_b", "member_b");
  await me.run("member-posts-replies", async () => {
    const page = me.page;
    await me.goto(`/posts/${threadId}`);
    const firstBody = `${unique("reply")} first reply`;
    const first = await replyInThread(me, threadId, firstBody);
    await expectStatus(me, "reply posted");
    await card(me, first).getByText(firstBody).waitFor();
    await me.expectClean("replying");

    // Reply to a reply: the mini composer under the level-1 reply.
    await card(me, first).locator('[data-action="reply-to"]').click();
    const mini = page.locator(`[data-reply-composer-for="${first}"] form`);
    const subBody = `${unique("sub")} a reply to the reply`;
    await page.fill(`#reply-${first}-body`, subBody);
    const sub = await me.write("POST", new RegExp(`^/api/posts/${first}/replies$`), () =>
      mini.locator("button[type=submit]").click());
    assert.equal(sub.status, 201, `reply to a reply: ${sub.text}`);
    await expectStatus(me, "reply posted");
    await me.expectClean("replying to a reply");

    // The thread comes back with the level-1 reply showing "show 1 reply".
    await page.waitForURL(new RegExp(`/posts/${threadId}$`));
    const expand = card(me, first).locator('[data-action="expand-sub-replies"]');
    await expand.waitFor();
    const opened = await me.write("GET", new RegExp(`^/api/posts/${first}/replies$`), () => expand.click());
    assert.equal(opened.status, 200, `sub-replies: ${opened.text}`);
    await page.locator(`[data-sub-replies-for="${first}"]`).getByText(subBody).waitFor();
    assert.equal(await expand.getAttribute("aria-expanded"), "true");
    await me.expectClean("opening sub-replies");

    // Edit the reply, then read its edit history.
    await (await cardControl(me, first, '[data-action="edit-post"]')).click();
    const editedBody = `${firstBody} (edited)`;
    await page.fill(`#post-edit-${first}-body`, editedBody);
    const edited = await me.write("PATCH", new RegExp(`^/api/posts/${first}$`), () =>
      page.click(`form[data-form="post-edit"][data-post-id="${first}"] button[type=submit]`));
    assert.ok(edited.ok, `editing a reply: ${edited.status} ${edited.text}`);
    await expectStatus(me, "edit saved");
    await card(me, first).getByText(editedBody).waitFor();
    await me.expectClean("editing a reply");

    const history = card(me, first).locator('[data-action="edit-history"]');
    const past = await me.write("GET", new RegExp(`^/api/posts/${first}/edits$`), () => history.click());
    assert.equal(past.status, 200, `edit history: ${past.text}`);
    await card(me, first).locator(".edit-history-panel .edit-history-body", { hasText: firstBody }).first().waitFor();
    await me.expectClean("reading the edit history");

    // Delete a reply of my own through the confirm dialog.
    const doomedBody = `${unique("doomed")} a reply to delete`;
    const doomed = await replyInThread(me, threadId, doomedBody);
    await card(me, doomed).getByText(doomedBody).waitFor();
    await me.expectClean("replying again");
    await (await cardControl(me, doomed, '[data-action="delete-post"]')).click();
    await page.locator("#confirm-dialog[open]").waitFor();
    const deleted = await me.write("DELETE", new RegExp(`^/api/posts/${doomed}$`), () => page.click("#confirm-delete"));
    assert.ok(deleted.ok, `deleting a reply: ${deleted.status} ${deleted.text}`);
    await card(me, doomed).waitFor({ state: "detached" });
    await card(me, first).waitFor();
    await me.expectClean("deleting a reply");
  });

  // Quote: another member quotes the reply into the thread's reply box.
  await author.run("member-posts-quote", async () => {
    const page = author.page;
    await author.goto(`/posts/${threadId}`);
    const target = page.locator(`article.post-card .post-actions [data-action="quote"][data-quote-username="member_b"]`).first();
    await target.click();
    const box = page.locator(`#reply-${threadId}-body`);
    assert.match(await box.inputValue(), /member_b/, "the quote names who said it");
    await box.press("End");
    const tail = unique("quote");
    await box.pressSequentially(`\n\n${tail} agreed`);
    const form = page.locator(`form[data-form="reply"][data-post-id="${threadId}"]`);
    const quoted = await author.write("POST", new RegExp(`^/api/posts/${threadId}/replies$`), () =>
      form.locator("button[type=submit]").click());
    assert.equal(quoted.status, 201, `quoting: ${quoted.text}`);
    const { id } = quoted.json() as { id: number };
    await card(author, id).locator(".post-quote").first().waitFor();
    await card(author, id).getByText(tail).waitFor();
    await author.expectClean("quoting a reply");
  });
});

test("a member takes a picture back out of the reply box, then replies with one", async () => {
  const author = await Person.open("member_b", "member_b");
  const threadId = await postAs(author, `${unique("thread")} a thread for pictures`);
  await author.close();
  const me = await Person.open("member_a", "member_a");
  await me.run("member-posts-picture-reply", async () => {
    const page = me.page;
    await me.goto(`/posts/${threadId}`);
    const form = page.locator(`form[data-form="reply"][data-post-id="${threadId}"]`);
    const strip = form.locator('[data-composer-strip="images"]');
    const files = page.waitForEvent("filechooser");
    await form.locator('[data-action="composer-attach"]').click();
    await (await files).setFiles(PICTURE);
    await strip.locator(".composer-file", { hasText: "pic.png" }).waitFor();
    await strip.locator('[data-action="remove-composer-file"]').click();
    await strip.waitFor({ state: "hidden" });
    assert.equal(await strip.locator(".composer-file").count(), 0, "the file is gone from the strip");
    await me.expectClean("removing a file from the composer");

    const plainBody = `${unique("plain")} no picture after all`;
    const plain = await replyInThread(me, threadId, plainBody);
    await card(me, plain).getByText(plainBody).waitFor();
    assert.equal(await card(me, plain).locator(".post-attachments img").count(), 0, "the removed file did not go up");
    await me.expectClean("replying without the removed file");

    const picBody = `${unique("pic")} a reply with a picture`;
    await page.fill(`#reply-${threadId}-body`, picBody);
    await form.locator("input[data-composer-input]").setInputFiles(PICTURE);
    await strip.locator(".composer-file", { hasText: "pic.png" }).waitFor();
    const made = await me.write("POST", new RegExp(`^/api/posts/${threadId}/replies$`), () =>
      form.locator("button[type=submit]").click());
    assert.equal(made.status, 201, `replying with a picture: ${made.text}`);
    const { id } = made.json() as { id: number };
    await expectStatus(me, "reply posted");
    await card(me, id).getByText(picBody).waitFor();
    await card(me, id).locator(".post-attachments img").first().waitFor();
    await me.expectClean("replying with a picture");
  });
});

test("the gallery picker opens and takes an upload for review", async () => {
  const me = await Person.open("member_a", "member_a");
  await me.run("member-posts-gallery", async () => {
    const page = me.page;
    await me.goto("/");
    const listed = await me.write("GET", /^\/api\/gifs$/, () =>
      page.locator('form:has(#post-create-new-body) [data-action="open-gif-picker"]').click());
    assert.equal(listed.status, 200, `gallery list: ${listed.text}`);
    await page.locator("#gif-picker[open]").waitFor();
    await me.expectClean("opening the gallery");

    const chooser = page.waitForEvent("filechooser");
    await page.click('#gif-picker [data-action="choose-gif-upload"]');
    const uploaded = await me.write("POST", /^\/api\/gifs$/, async () => (await chooser).setFiles(PICTURE));
    assert.ok(uploaded.ok, `gallery upload: ${uploaded.status} ${uploaded.text}`);
    await page.locator("#status-message", {
      hasText: /sent off for admin review|already in the approved GIF library|attached it for you|added to the GIF library/,
    }).waitFor();
    await me.expectClean("uploading to the gallery");
    if (await page.locator("#gif-picker[open]").count()) {
      await page.click('#gif-picker [data-action="cancel-gif-picker"]');
      await page.locator("#gif-picker[open]").waitFor({ state: "detached" });
    }
    await me.expectClean("closing the gallery");
  });
});
