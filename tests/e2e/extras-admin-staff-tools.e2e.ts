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

// The optional desk pages for keeping order: silencing a member, hiding and
// restoring several posts at once, and moving a reply under another post.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { deskGo, openAdminDesk, say } from "./admin-kit.ts";
import { card, freshMember, postAs, refused, replyAs, saves, unique } from "./kit.ts";

after(closeBrowser);

const COMPOSER = "form:has(#post-create-new-body)";

test("a silenced member can read but not post, until the silence is lifted", async () => {
  const { person: member, username } = await freshMember("hush");
  const admin = await openAdminDesk("/admin/silence");
  const send = (status: number) => async (): Promise<void> => {
    await member.goto("/");
    await member.page.fill("#post-create-new-body", unique("let me talk"));
    if (status !== 201) member.allow({ method: "POST", path: /^\/api\/posts$/, status });
    const answer = await member.write("POST", /^\/api\/posts$/, () => member.page.click(`${COMPOSER} button:has-text("post message")`));
    assert.equal(answer.status, status, `posting: ${answer.text}`);
  };
  try {
    await admin.run("extras-admin-silence", async () => {
      const panel = admin.page.locator(".silence-panel");
      await panel.locator(".silence-name").fill(username);
      await panel.locator(".silence-hours").fill("2");
      await panel.locator(".silence-reason").fill("cool down");
      await saves(admin, "silencing", "POST", /^\/api\/admin\/silence$/, () => panel.locator('button[type="submit"]').click());
      const row = panel.locator(".silence-row", { hasText: username });
      await row.waitFor();
      await deskGo(admin, "/admin/silence");
      await row.waitFor();
      await send(403)();
      await member.page.locator("#error-message", { hasText: "you're silenced until" }).waitFor();
      await member.goto("/");
      await member.expectClean("reading while silenced");
      await saves(admin, "lifting a silence", "DELETE", /^\/api\/admin\/silence\/\d+$/, () => row.getByRole("button", { name: say("staffTools.lift") }).click());
      await row.waitFor({ state: "detached" });
      await send(201)();
      await member.expectClean("posting after the silence");
      // The owner can't be silenced, and the desk says why.
      await panel.locator(".silence-name").fill("wempo_owner");
      await panel.locator(".silence-hours").fill("1");
      await panel.locator(".silence-reason").fill("no");
      admin.allow({ method: "POST", path: /^\/api\/admin\/silence$/, status: 403 });
      await admin.write("POST", /^\/api\/admin\/silence$/, () => panel.locator('button[type="submit"]').click());
      await panel.getByText("can't be silenced").waitFor();
      await admin.expectClean("trying to silence the owner");
    });
  } finally {
    await admin.close();
    await member.close();
  }
});

test("bulk hide takes several posts away at once and restore brings them back", async () => {
  const { person: author } = await freshMember("bulk");
  const reader = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk("/admin/bulk-actions");
  try {
    const ids = [await postAs(author, unique("bulk one")), await postAs(author, unique("bulk two"))];
    await admin.run("extras-admin-bulk", async () => {
      const panel = admin.page.locator(".bulk-panel");
      await panel.locator(".bulk-ids").fill("not a number");
      await panel.locator('button[type="submit"]').click();
      await panel.getByRole("status").getByText(say("staffTools.postIds")).waitFor();
      await panel.locator(".bulk-ids").fill(ids.join(" "));
      await panel.locator(".bulk-reason").fill("clearing up");
      const done = () => panel.getByRole("status").getByText(say("staffTools.bulkDone", { count: 2, skipped: 0 })).waitFor();
      await saves(admin, "hiding in bulk", "POST", /^\/api\/admin\/bulk-hide$/, () => panel.locator('button[type="submit"]').click());
      await done();
      for (const id of ids) await refused(reader, "reading a hidden post", "GET", `/api/posts/${id}`, {}, 404);
      await saves(admin, "restoring in bulk", "POST", /^\/api\/admin\/posts\/unhide$/, () => panel.getByRole("button", { name: say("staffTools.restore") }).click());
      await done();
      for (const id of ids) {
        await reader.goto(`/posts/${id}`);
        await card(reader, id).waitFor();
      }
      await reader.expectClean("reading the restored posts");
    });
  } finally {
    for (const person of [admin, reader, author]) await person.close();
  }
});

test("a reply moved under another post is there and not where it was", async () => {
  const { person: author } = await freshMember("shift");
  const reader = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk("/admin/move-reply");
  try {
    const from = await postAs(author, unique("wrong post"));
    const to = await postAs(author, unique("right post"));
    const words = unique("a reply to move");
    const reply = await replyAs(reader, from, words);
    await admin.run("extras-admin-move", async () => {
      const panel = admin.page.locator(".move-panel");
      await panel.locator(".move-reply").fill(String(reply));
      await panel.locator(".move-root").fill(String(to));
      await panel.locator(".move-reason").fill("belongs there");
      await saves(admin, "moving a reply", "POST", /^\/api\/admin\/move-reply$/, () => panel.locator('button[type="submit"]').click());
      await panel.getByText(say("staffTools.moved")).waitFor();
      await reader.goto(`/posts/${to}`);
      await reader.page.getByText(words).first().waitFor();
      await reader.goto(`/posts/${from}`);
      await card(reader, from).waitFor();
      assert.equal(await reader.page.getByText(words).count(), 0, "gone from the old post");
      await reader.expectClean("reading a moved reply");
    });
  } finally {
    for (const person of [admin, reader, author]) await person.close();
  }
});
