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

// Polls: a member attaches a poll to a new post (open-poll-dialog /
// confirm-poll-dialog), another member votes, changes and takes back the
// vote, and the author sets a closing time, closes and reopens voting.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import { card, expectStatus, postAs, refused, unique } from "./kit.ts";

after(closeBrowser);

test("a member makes a post with a poll", async () => {
  const author = await Person.open("member_a", "member_a");
  const question = `${unique("poll")} pizza or pasta?`;
  let threadId = 0;
  await author.run("member-posts-poll-create", async () => {
    const page = author.page;
    await author.goto("/");
    const form = page.locator("form:has(#post-create-new-body)");
    await page.fill("#post-create-new-body", `${question} vote below`);
    await form.locator('[data-action="open-poll-dialog"]').click();
    await page.locator("#poll-dialog[open]").waitFor();
    await page.fill("#poll-question", question);
    await page.fill("#poll-option-1", "pizza");
    await page.fill("#poll-option-2", "pasta");
    await page.fill("#poll-option-3", "both");
    await page.click('#poll-dialog [data-action="confirm-poll-dialog"]');
    await page.locator("#poll-dialog[open]").waitFor({ state: "detached" });
    await expectStatus(author, "poll attached");
    await author.expectClean("attaching a poll");

    const postAnswer = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/posts");
    const poll = await author.write("POST", /^\/api\/posts\/\d+\/poll$/, () =>
      form.locator('button:has-text("post message")').click());
    const post = await postAnswer;
    assert.equal(post.status(), 201, `posting: ${await post.text()}`);
    assert.ok(poll.ok, `attaching the poll: ${poll.status} ${poll.text}`);
    threadId = Number(((await post.json()) as { id: number }).id);
    await page.waitForURL(new RegExp(`/posts/${threadId}$`));
    await expectStatus(author, "your post is live");
    await card(author, threadId).locator(".post-poll .poll-question", { hasText: question }).waitFor();
    assert.equal(await card(author, threadId).locator(".post-poll .poll-row").count(), 3, "three options");
    await author.expectClean("posting with a poll");
  });
});

test("members vote, change and take back a vote; the writer sets a closing time, closes and reopens", async () => {
  const author = await Person.open("member_a", "member_a");
  const voter = await Person.open("member_b", "member_b");
  const question = `${unique("vote")} pizza or pasta?`;
  const threadId = await postAs(author, `${question} vote below`);
  const setup = await callAs(author, "POST", `/api/posts/${threadId}/poll`, { question, options: ["pizza", "pasta", "both"] });
  assert.equal(setup.status, 201, `setup poll: ${JSON.stringify(setup)}`);
  await author.close();

  const pollPath = () => new RegExp(`^/api/posts/${threadId}/poll$`);
  await voter.run("member-posts-poll-vote", async () => {
    const page = voter.page;
    await voter.goto(`/posts/${threadId}`);
    const vote = (label: string) => page.locator(`.post-poll button[data-action="poll-vote"][aria-label="vote: ${label}"]`);
    const voted = await voter.write("PUT", pollPath(), () => vote("pizza").click());
    assert.ok(voted.ok, `voting: ${voted.status} ${voted.text}`);
    await page.locator(".poll-row-yours", { hasText: "pizza" }).waitFor();
    await page.locator(".poll-total", { hasText: "1 vote" }).waitFor();
    await voter.expectClean("voting");

    const changed = await voter.write("PUT", pollPath(), () => vote("pasta").click());
    assert.ok(changed.ok, `changing the vote: ${changed.status} ${changed.text}`);
    await page.locator(".poll-row-yours", { hasText: "pasta" }).waitFor();
    await page.locator(".poll-total", { hasText: "1 vote" }).waitFor();
    await voter.expectClean("changing the vote");

    const taken = await voter.write("DELETE", pollPath(), () => page.click('[data-action="poll-unvote"]'));
    assert.ok(taken.ok, `taking back the vote: ${taken.status} ${taken.text}`);
    await page.locator(".poll-total", { hasText: "0 votes" }).waitFor();
    assert.equal(await page.locator(".poll-row-yours").count(), 0, "no vote left");
    await voter.expectClean("taking back the vote");

    const again = await voter.write("PUT", pollPath(), () => vote("both").click());
    assert.ok(again.ok, `voting again: ${again.status} ${again.text}`);
    await page.locator(".poll-row-yours", { hasText: "both" }).waitFor();
    await voter.expectClean("voting again");
    await voter.goto(`/posts/${threadId}`);
    await page.locator(".poll-row-yours", { hasText: "both" }).waitFor();
    await page.locator(".poll-total", { hasText: /^1 vote$/ }).waitFor();

    // Someone else's poll: no closing controls, and the server says no too.
    assert.equal(await page.locator('[data-action="poll-close"], [data-action="poll-deadline"]').count(), 0, "a voter can't close the poll");
    await refused(voter, "closing someone else's poll", "PATCH", `/api/posts/${threadId}/poll`, { closed: true }, 403);
  });

  const manager = await Person.open("member_a", "member_a");
  await manager.run("member-posts-poll-manage", async () => {
    const page = manager.page;
    await manager.goto(`/posts/${threadId}`);
    await page.selectOption(".poll-deadline-select", "86400");
    const deadline = await manager.write("PATCH", pollPath(), () => page.click('[data-action="poll-deadline"]'));
    assert.ok(deadline.ok, `closing time: ${deadline.status} ${deadline.text}`);
    await page.locator(".poll-closes", { hasText: /closes in (1 day|24 hours)/ }).waitFor();
    await manager.expectClean("setting a closing time");

    const closed = await manager.write("PATCH", pollPath(), () => page.click('[data-action="poll-close"]'));
    assert.ok(closed.ok, `closing: ${closed.status} ${closed.text}`);
    await page.locator(".poll-closed", { hasText: "voting's closed" }).waitFor();
    assert.equal(await page.locator('[data-action="poll-vote"]').count(), 0, "no vote buttons once closed");
    await page.locator(".poll-row", { hasText: "both" }).locator(".poll-count", { hasText: "1" }).waitFor();
    await manager.expectClean("closing voting");

    const reopened = await manager.write("PATCH", pollPath(), () => page.click('[data-action="poll-close"]'));
    assert.ok(reopened.ok, `reopening: ${reopened.status} ${reopened.text}`);
    await page.locator('[data-action="poll-vote"]').first().waitFor();
    assert.equal(await page.locator(".poll-closed").count(), 0, "open again");
    await manager.expectClean("reopening voting");

    await page.selectOption(".poll-deadline-select", "");
    const cleared = await manager.write("PATCH", pollPath(), () => page.click('[data-action="poll-deadline"]'));
    assert.ok(cleared.ok, `no closing time: ${cleared.status} ${cleared.text}`);
    await page.locator(".poll-closes").waitFor({ state: "detached" });
    await manager.goto(`/posts/${threadId}`);
    await page.locator(".post-poll .poll-question").waitFor();
    assert.equal(await page.locator(".poll-closes").count(), 0, "still no closing time after a reload");
    await manager.expectClean("clearing the closing time");
  });
});

test("a poll that isn't finished can be fixed or cancelled, and no poll goes out", async () => {
  const me = await Person.open("member_a", "member_a");
  await me.run("member-posts-poll-cancel", async () => {
    const page = me.page;
    await me.goto("/");
    const form = page.locator("form:has(#post-create-new-body)");
    const body = `${unique("nopoll")} no poll after all`;
    await page.fill("#post-create-new-body", body);
    await form.locator('[data-action="open-poll-dialog"]').click();
    await page.locator("#poll-dialog[open]").waitFor();
    await page.fill("#poll-question", "will this go out?");
    await page.fill("#poll-option-1", "yes");
    await page.fill("#poll-option-2", "no");
    await page.click('#poll-dialog [data-action="cancel-poll-dialog"]');
    await page.locator("#poll-dialog[open]").waitFor({ state: "detached" });
    const made = await me.write("POST", /^\/api\/posts$/, () => form.locator('button:has-text("post message")').click());
    assert.equal(made.status, 201, `posting: ${made.text}`);
    const { id } = made.json() as { id: number };
    await page.waitForURL(new RegExp(`/posts/${id}$`));
    await card(me, id).getByText(body).waitFor();
    assert.equal(await page.locator(".post-poll").count(), 0, "a cancelled poll must not go out");
    await me.expectClean("posting after cancelling a poll");
  });
});
