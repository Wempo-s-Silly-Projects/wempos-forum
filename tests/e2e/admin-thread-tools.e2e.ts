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

// What an admin can do from a post's own menu on the forum as it ships: pin,
// lock and move it to another board, each undone again, with what the writer
// and other members then see. (Slow mode and suggestions: member-posts-rules.)
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { deskGo, openAdminDesk, say, seeNotification, seeStatus, staffControl } from "./admin-kit.ts";
import { answering, card, freshMember, postAs, refused, replyInThread, saves, unique } from "./kit.ts";

after(closeBrowser);

test("pinning a post marks it for everybody, until it's unpinned", async () => {
  const { person: author } = await freshMember("pin");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    const id = await postAs(author, unique("pin me"));
    await admin.run("admin-pin", async () => {
      await admin.goto(`/posts/${id}`);
      await saves(admin, "pinning", "POST", new RegExp(`^/api/admin/threads/${id}/pin$`), async () =>
        (await staffControl(admin, id, '[data-action="thread-pin"]')).click());
      await seeStatus(admin, "admin.msg.threadPinned");
      await author.goto(`/posts/${id}`);
      await card(author, id).locator(".post-pinned").first().waitFor();
      assert.equal(await author.page.locator('[data-action="thread-unpin"]').count(), 0, "a member can't unpin");
      await admin.goto(`/posts/${id}`);
      await saves(admin, "unpinning", "POST", new RegExp(`^/api/admin/threads/${id}/unpin$`), async () =>
        (await staffControl(admin, id, '[data-action="thread-unpin"]')).click());
      await seeStatus(admin, "admin.msg.threadUnpinned");
      await author.goto(`/posts/${id}`);
      await card(author, id).waitFor();
      assert.equal(await card(author, id).locator(".post-pinned").count(), 0, "no longer pinned");
      await author.expectClean("reading an unpinned post");
    });
  } finally {
    await admin.close();
    await author.close();
  }
});

test("locking a post stops members replying, keeps the reason for admins, and unlocking opens it again", async () => {
  const { person: author } = await freshMember("lock");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    const id = await postAs(author, unique("lock me"));
    const reason = unique("too heated");
    const path = new RegExp(`^/api/admin/threads/${id}/lock$`);
    const press = async (action: string) => (await staffControl(admin, id, `[data-action="${action}"]`)).click();
    await admin.run("admin-lock", async () => {
      await admin.goto(`/posts/${id}`);
      // Cancelling the question locks nothing.
      await answering(admin, [null], () => press("thread-lock"));
      await admin.settle();
      assert.equal(await admin.page.locator(".thread-lock-note").count(), 0, "cancelled, so not locked");
      await answering(admin, [reason], () => saves(admin, "locking", "PUT", path, () => press("thread-lock")));
      await seeStatus(admin, "threadLock.locked");
      await admin.goto(`/posts/${id}`);
      await admin.page.locator(".thread-lock-reason", { hasText: reason }).waitFor();

      await author.goto(`/posts/${id}`);
      await author.page.locator(".thread-lock-note", { hasText: say("threadLock.note") }).waitFor();
      assert.equal(await author.page.getByText(reason).count(), 0, "the reason is for admins only");
      assert.equal(await author.page.locator(`form[data-form="reply"][data-post-id="${id}"]`).count(), 0, "no reply box on a locked post");
      await refused(author, "replying to a locked post", "POST", `/api/posts/${id}/replies`, { body: "but" }, 423);

      await admin.goto(`/posts/${id}`);
      await saves(admin, "unlocking", "DELETE", path, () => press("thread-unlock"));
      await seeStatus(admin, "threadLock.unlocked");
      await author.goto(`/posts/${id}`);
      await replyInThread(author, id, "open again");
      await author.expectClean("replying after the unlock");
    });
  } finally {
    await admin.close();
    await author.close();
  }
});

test("moving a post to another board tells its writer and lands in the log", async () => {
  const { person: author } = await freshMember("move");
  const admin = await openAdminDesk();
  try {
    const id = await postAs(author, unique("move me"));
    await admin.run("admin-move-board", async () => {
      await admin.goto(`/posts/${id}`);
      const pick = await staffControl(admin, id, `#move-board-${id}`);
      const target = await pick.locator("option").first().getAttribute("value");
      const name = await pick.locator("option").first().innerText();
      assert.ok(target, "there is a board to move to");
      await pick.selectOption(target);
      await saves(admin, "moving a post", "POST", /^\/api\/admin\/move-board$/, () => admin.page.locator(".move-board-go").first().click());
      await admin.page.locator(".move-board-status", { hasText: say("boardHint.moved", { board: name }) }).waitFor();
      await author.goto(`/c/${target}`);
      await author.page.locator(`article.post-card[data-post-id="${id}"]`).first().waitFor();
      await author.expectClean("finding the post in its new board");
      await seeNotification(author, name);
      await deskLog(admin, id);
    });
  } finally {
    await admin.close();
    await author.close();
  }
});

async function deskLog(admin: Person, id: number): Promise<void> {
  await deskGo(admin, "/admin/board-moves");
  await admin.page.locator(`.board-moves li a[href="/posts/${id}"]`, { hasText: "admin_c" }).waitFor();
  await admin.expectClean("reading the board moves log");
}

test("a plain member is refused every one of them", async () => {
  const { person: author } = await freshMember("mine");
  await author.run("admin-tools-refused", async () => {
    const id = await postAs(author, unique("hands off"));
    await author.goto(`/posts/${id}`);
    assert.equal(await author.page.locator(`#thread-staff-${id}`).count(), 0, "no admin menu, not even on their own post");
    for (const [method, path, body] of [
      ["POST", `/api/admin/threads/${id}/pin`, {}],
      ["POST", `/api/admin/threads/${id}/unpin`, {}],
      ["PUT", `/api/admin/threads/${id}/lock`, { reason: "" }],
      ["DELETE", `/api/admin/threads/${id}/lock`, {}],
      ["POST", "/api/admin/move-board", { postId: id, board: "general" }],
      ["GET", "/api/admin/move-board", {}],
    ] as const) await refused(author, `a member: ${method} ${path}`, method, path, body, 403);
  });
});
