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

// Optional features on answers: emoji reactions, votes on help answers and
// the picked answer. Who may, who may not, and what the other person sees.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import { alertRow, card, freshMember, refused, replyAs, saves, unique } from "./kit.ts";

after(closeBrowser);

async function helpPost(author: Person, body: string): Promise<number> {
  const made = await callAs(author, "POST", "/api/posts", { body, board: "help" });
  assert.equal(made.status, 201, `setup help post: ${JSON.stringify(made)}`);
  return (made.data as { id: number }).id;
}

test("a member reacts, swaps it for another emoji, the writer sees that one, and it can be taken back", async () => {
  const author = await Person.open("member_a", "member_a");
  const me = await Person.open("member_b", "member_b");
  const postId = await helpPost(author, `${unique("emoji")} react to me`);
  const face = (person: Person, emoji: string, count: number, mine: boolean) => card(person, postId)
    .locator(`button.emoji-reaction[aria-label="react with ${emoji} (${count})"][aria-pressed="${mine}"]`);
  try {
    await me.run("extras-posts-emoji", async () => {
      const route = /^\/api\/post-reactions$/;
      await me.goto(`/posts/${postId}`);
      await saves(me, "reacting", "PUT", route, () => face(me, "😆", 0, false).click());
      await face(me, "😆", 1, true).waitFor();
      await saves(me, "swapping the reaction", "PUT", route, () => face(me, "🎊", 0, false).click());
      await author.goto(`/posts/${postId}`);
      await face(author, "🎊", 1, false).waitFor();
      await face(author, "😆", 0, false).waitFor();
      await author.expectClean("reading the reactions");
      await me.goto(`/posts/${postId}`);
      await saves(me, "taking the reaction back", "DELETE", route, () => face(me, "🎊", 1, true).click());
      await me.goto(`/posts/${postId}`);
      await face(me, "🎊", 0, false).waitFor();
      await me.expectClean("after taking the reaction back");
    });
  } finally {
    await author.close();
  }
});

test("answers on the help board: members vote, the best goes first, and nobody votes for themselves", async () => {
  const author = await Person.open("member_a", "member_a");
  const me = await Person.open("member_b", "member_b");
  const threadId = await helpPost(author, `${unique("votes")} which one works?`);
  const older = await replyAs(author, threadId, `${unique("a1")} the first idea`);
  const newer = await replyAs(author, threadId, `${unique("a2")} the second idea`);
  const mine = await replyAs(me, threadId, `${unique("a3")} my own idea`);
  const score = (person: Person, id: number, value: number) => card(person, id).locator(`.post-vote-score[aria-label="score: ${value}"]`).first();
  const order = (person: Person) => person.page.locator(`.replies-list[data-replies-for="${threadId}"] > article.post-card`)
    .evaluateAll((cards) => cards.map((entry) => Number(entry.getAttribute("data-post-id"))));
  try {
    await me.run("extras-posts-votes", async () => {
      await me.goto(`/posts/${threadId}`);
      const vote = (id: number, way: "up" | "down") => card(me, id).locator(`.post-vote-${way}`).first();
      await saves(me, "voting up", "PUT", /^\/api\/post-votes$/, () => vote(older, "up").click());
      await score(me, older, 1).waitFor();
      await saves(me, "voting down", "PUT", /^\/api\/post-votes$/, () => vote(newer, "down").click());
      await score(me, newer, -1).waitFor();
      assert.equal(await card(me, mine).locator(".post-vote-up:not([disabled])").count(), 0, "no voting for yourself");
      await refused(me, "voting for my own answer", "PUT", `/api/post-votes?post=${mine}`, { direction: "up" }, 403);
      const newestFirst = await order(me);
      const sort = me.page.locator(".post-votes-sort");
      await sort.click();
      assert.deepEqual(await order(me), [older, mine, newer], "sorted by votes");
      await sort.click();
      assert.deepEqual(await order(me), newestFirst, "and back again");

      await saves(me, "taking a vote back", "DELETE", /^\/api\/post-votes$/, () => vote(newer, "down").click());
      await score(me, newer, 0).waitFor();
      await saves(me, "changing a vote", "PUT", /^\/api\/post-votes$/, () => vote(older, "down").click());
      await author.goto(`/posts/${threadId}`);
      await score(author, older, -1).waitFor();
      await score(author, newer, 0).waitFor();
      await author.expectClean("the writer sees the scores");
    });
  } finally {
    await author.close();
  }
});

test("the writer of a help post picks the answer, its author gets an alert, and unmarking takes it back", async () => {
  const asker = await Person.open("member_a", "member_a");
  const other = await Person.open("member_b", "member_b");
  const { person: helper } = await freshMember("helper");
  const threadId = await helpPost(asker, `${unique("solve")} how do i do this?`);
  const words = `${unique("fix")} like this`;
  const answerId = await replyAs(helper, threadId, words);
  try {
    await asker.run("extras-posts-solved", async () => {
      await other.goto(`/posts/${threadId}`);
      await card(other, answerId).getByText(words).waitFor();
      assert.equal(await other.page.locator(".solved-button", { hasText: "mark as answer" }).count(), 0, "others can't pick the answer");
      await refused(other, "someone else picks the answer", "PUT", `/api/solved?post=${threadId}`, { replyId: answerId }, 403);

      await asker.goto(`/posts/${threadId}`);
      await saves(asker, "marking the answer", "PUT", /^\/api\/solved$/, () =>
        card(asker, answerId).locator(".solved-button", { hasText: "mark as answer" }).click());
      await asker.page.locator(".solved-status", { hasText: "marked as the answer." }).waitFor();
      await other.goto(`/posts/${threadId}`);
      await card(other, answerId).locator(".solved-answer-label", { hasText: "the answer" }).waitFor();
      await other.expectClean("reading a solved post");

      await helper.goto("/notifications");
      await alertRow(helper, "your reply was picked as the answer!").waitFor();
      await helper.expectClean("the helper's alert");

      await asker.goto(`/posts/${threadId}`);
      await saves(asker, "unmarking the answer", "DELETE", /^\/api\/solved$/, () =>
        card(asker, answerId).locator(".solved-button", { hasText: "unmark answer" }).click());
      await asker.page.locator(".solved-status", { hasText: "the answer is unmarked." }).waitFor();
      await other.goto(`/posts/${threadId}`);
      await card(other, answerId).getByText(words).waitFor();
      assert.equal(await other.page.locator(".solved-answer-label").count(), 0, "unmarked for everyone");
      await other.expectClean("reading an unmarked post");
    });
  } finally {
    await other.close();
    await helper.close();
  }
});
