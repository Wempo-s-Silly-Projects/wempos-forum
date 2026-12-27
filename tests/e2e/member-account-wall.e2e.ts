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

// The parts of a profile other people take part in: a thread pinned to it,
// the wall, and reporting the profile.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say, seenBy, userId } from "./account-kit.ts";
import { closeBrowser } from "./browser.ts";
import { expectStatus, freshMember, postAs, refused, saves } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

test("a member pins a thread to their profile, others see it, and unpins it", async () => {
  const { person, username } = await freshMember("pin");
  await person.run("profile-pin", async () => {
    const page = person.page;
    const body = `a thread worth pinning ${username}`;
    const threadId = await postAs(person, body);
    const pin = `[data-action="profile-pin"][data-post-id="${threadId}"]`;
    await person.goto(`/users/${username}`);
    await saves(person, "pinning a thread", "PUT", /^\/api\/me\/profile-pin$/, () => page.click(pin));
    await page.locator(".pinned-thread .pinned-thread-link", { hasText: body }).waitFor();

    await seenBy("member_a", "profile-pin-seen", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.locator(".pinned-thread .pinned-thread-link", { hasText: body }).waitFor();
      assert.equal(await other.page.locator('[data-action="profile-pin"], [data-action="profile-unpin"]').count(), 0,
        "somebody else's profile offers its pin");
      await refused(other, "pinning somebody else's thread", "PUT", "/api/me/profile-pin", { postId: threadId }, 404);
    });

    await saves(person, "unpinning", "DELETE", /^\/api\/me\/profile-pin$/, () => page.click('[data-action="profile-unpin"]'));
    await person.goto(`/users/${username}`);
    await page.locator(pin).waitFor();
    assert.equal(await page.locator(".pinned-thread").count(), 0, "the unpinned thread is still pinned");
    await person.expectClean("a profile with nothing pinned");
  });
});

test("somebody writes on a member's wall, and only that member can pin it there", async () => {
  const { person, username } = await freshMember("wall");
  await person.run("profile-wall", async () => {
    const page = person.page;
    const first = `first note for ${username}`;
    const second = `second note for ${username}`;
    let firstId = 0;
    await seenBy("member_a", "wall-writer", async (writer) => {
      await writer.goto(`/users/${username}`);
      for (const note of [first, second]) {
        await writer.page.locator('form[data-form="wall-post"] textarea').fill(note);
        const made = await saves(writer, "writing on a wall", "POST", /^\/api\/users\/\d+\/wall$/, () =>
          writer.page.click('form[data-form="wall-post"] button[type=submit]'));
        firstId ||= (made.json() as { wallPost: { id: number } }).wallPost.id;
        await writer.page.locator(".wall-post", { hasText: note }).waitFor();
      }
      assert.equal(await writer.page.locator('[data-action="wall-pin"]').count(), 0, "a visitor to a wall may pin on it");
      await refused(writer, "pinning on somebody else's wall", "POST", `/api/wall/${firstId}/pin`, {}, 403);
    });

    await person.goto(`/users/${username}`);
    const rows = page.locator(".wall-post");
    const note = (text: string) => page.locator(".wall-post", { hasText: text });
    await note(second).locator(".wall-post-author", { hasText: "member_a" }).waitFor();
    assert.match(await rows.first().innerText(), new RegExp(second), "the newest note comes first");
    await saves(person, "pinning a wall post", "POST", /^\/api\/wall\/\d+\/pin$/, () => note(first).locator('[data-action="wall-pin"]').click());
    await person.goto(`/users/${username}`);
    await page.locator(".wall-post-pinned", { hasText: first }).waitFor();
    assert.match(await rows.first().innerText(), new RegExp(first), "the pinned note comes first");
    assert.equal(await page.locator(".wall-post-pinned").count(), 1, "one pin marks one note");
    await saves(person, "unpinning a wall post", "DELETE", /^\/api\/wall\/\d+\/pin$/, () => note(first).locator('[data-action="wall-unpin"]').click());
    await person.goto(`/users/${username}`);
    await note(first).waitFor();
    assert.equal(await page.locator(".wall-post-pinned").count(), 0, "the unpinned note is still pinned");

    await note(first).locator(".wall-reply").click();
    const box = page.locator('form[data-form="wall-post"] textarea');
    assert.match(await box.inputValue(), /^@member_a /, "replying to a note starts with its writer's name");
    await box.pressSequentially("thank you!");
    await saves(person, "answering on the own wall", "POST", /^\/api\/users\/\d+\/wall$/, () =>
      page.click('form[data-form="wall-post"] button[type=submit]'));
    await seenBy(null, "wall-visitor", async (visitor) => {
      await visitor.goto(`/users/${username}`);
      await visitor.page.locator(".wall-post", { hasText: "@member_a thank you!" }).waitFor();
      assert.equal(await visitor.page.locator(".wall-post").count(), 3);
      assert.equal(await visitor.page.locator('form[data-form="wall-post"]').count(), 0, "a signed-out visitor may write on a wall");
      await visitor.expectClean("reading a wall signed out");
    });
  });
});

test("a member reports a profile and the admins get the reason", async () => {
  const { person, username } = await freshMember("rep");
  const reported = await freshMember("badprof");
  const targetId = await userId(reported.person, reported.username);
  await reported.person.goto(`/users/${reported.username}`);
  assert.equal(await reported.person.page.locator('[data-action="report-profile"]').count(), 0, "a member may report themselves");
  await reported.person.close();
  await person.run("profile-report", async () => {
    const page = person.page;
    const reason = `pretends to be somebody ${username}`;
    await person.goto(`/users/${reported.username}`);
    await page.click('[data-action="report-profile"]');
    await page.locator("#report-title", { hasText: say("reports.titleProfile") }).waitFor();
    await page.click('[data-action="close-report"]');
    await page.locator("#report-dialog").waitFor({ state: "hidden" });
    await page.click('[data-action="report-profile"]');
    await page.fill("#report-reason", reason);
    await saves(person, "reporting a profile", "POST", new RegExp(`^/api/users/${targetId}/reports$`), () =>
      page.click('#report-dialog button[type=submit]'));
    await expectStatus(person, say("reports.sent"));
    await page.locator("#report-dialog").waitFor({ state: "hidden" });
    await seenBy("admin_c", "profile-report-queue", async (admin) => {
      const queue = await callAs(admin, "GET", "/api/admin/profile-reports");
      assert.equal(queue.status, 200);
      const text = JSON.stringify(queue.data);
      assert.ok(text.includes(reason) && text.includes(reported.username), `the report isn't in the queue: ${text.slice(0, 600)}`);
    });
    await refused(person, "a member reading reports", "GET", "/api/admin/profile-reports", {}, 403);
  });
});

