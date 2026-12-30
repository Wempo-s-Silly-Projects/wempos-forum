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

// The optional pages about members: the card behind a name, the summary on a
// profile, the member directory and the first steps. Mostly who is counted.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say, seenBy, userId } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { allFine, DAY, does, nowSeconds, reads, turnedDown } from "./deep-members-kit.js";
import { card, freshMember, postAs, replyAs, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const like = (post, ...who) => changeRows(...who.map((id) =>
  ["INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)", post, id, nowSeconds()]));

test("a user card counts only what others can read, shows a bio of 200 whole, and Escape closes it", async () => {
  const { person, username } = await freshMember("carded");
  await person.run("user-card", async () => {
    const post = await postAs(person, `a card for ${username}`);
    const hidden = await postAs(person, `hidden ${username}`);
    await replyAs(person, post, "a reply that stays");
    const gone = await replyAs(person, post, "a reply that goes");
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id IN (?, ?)", hidden, gone]);
    const bio = `${"b".repeat(199)}.`;
    await does(person, "PATCH", "/api/me", { bio });
    const path = `/api/user-card/${username}`;
    const mine = await reads(person, path);
    assert.deepEqual([mine.postCount, mine.self, mine.bio], [4, true, bio]);
    await seenBy("admin_c", "user-card-staff", async (admin) => { assert.equal((await reads(admin, path)).postCount, 4); });

    await seenBy("member_b", "user-card-other", async (other) => {
      const { page } = other;
      await other.goto(`/posts/${post}`);
      const name = card(other, post).locator(".post-author a.author-name").first();
      const shown = page.locator(".user-card");
      await name.click();
      await shown.locator(".user-card-posts").waitFor();
      assert.equal(await shown.locator(".user-card-posts").innerText(), say("userCard.posts.other", { count: "2" }), "hidden posts are counted for others");
      assert.equal(await shown.locator(".user-card-bio").innerText(), bio);
      assert.equal(await shown.getAttribute("aria-label"), say("userCard.label", { name: username }));
      await page.keyboard.press("Escape");
      await shown.waitFor({ state: "detached" });
      assert.ok(await name.evaluate((link) => link === link.ownerDocument.activeElement), "Escape loses the place on the page");
      await name.click();
      await shown.waitFor();
      await shown.locator(".user-card-close").click();
      await shown.waitFor({ state: "detached" });
      await name.click();
      await shown.waitFor();
      await page.locator("h1, footer").first().click({ position: { x: 1, y: 1 } });
      await shown.waitFor({ state: "detached" });

      await does(person, "PATCH", "/api/me", { bio: `${bio}!` });
      assert.equal((await reads(other, path)).bio, `${"b".repeat(199)}…`);
      await does(person, "POST", `/api/users/${await userId(other, "member_b")}/block`);
      const apart = await reads(other, path);
      assert.deepEqual([apart.minimal, apart.bio, apart.postCount], [true, undefined, undefined], "a member apart gets the whole card");
      await does(person, "DELETE", `/api/users/${await userId(other, "member_b")}/block`);
      await allFine(other, "somebody's card");
    });
    await allFine(person, "the own card");
  });
});

test("the summary puts the most liked first and links a reply to its place in the thread", async () => {
  const { person, username } = await freshMember("summed");
  await person.run("user-summary", async () => {
    const page = person.page;
    const [a, b, me] = [await userId(person, "member_a"), await userId(person, "member_b"), await userId(person, username)];
    const liked = await postAs(person, `most liked ${username}`);
    const newer = await postAs(person, `newer ${username}`);
    await postAs(person, `not liked ${username}`, "showcase");
    const [low, top] = [await replyAs(person, liked, "a fine reply"), await replyAs(person, newer, "the best reply")];
    const hidden = await replyAs(person, newer, "a hidden reply");
    await like(liked, a, b);
    // A like of your own doesn't count.
    await like(newer, a, me);
    await like(low, a);
    await like(top, a, b);
    await like(hidden, a, b);
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", hidden]);
    await person.goto(`/users/${username}`);
    // The year in review further down is drawn with the same parts.
    const summary = page.locator("section.user-summary", { hasText: say("userSummary.title") }).first();
    const blocks = summary.locator(".user-summary-block");
    await blocks.first().waitFor();
    const rows = async (index) => await blocks.nth(index).locator(".user-summary-item").evaluateAll((items) =>
      items.map((item) => [item.querySelector("a").getAttribute("href"), item.querySelector(".user-summary-likes, .user-summary-count").textContent]));
    const likes = (count) => say("userSummary.likeCount", { count: String(count) });
    assert.deepEqual(await rows(0), [[`/posts/${liked}`, likes(2)], [`/posts/${newer}`, likes(1)]]);
    assert.deepEqual(await rows(1), [[`/posts/${newer}#reply-${top}`, likes(2)], [`/posts/${liked}#reply-${low}`, likes(1)]]);
    assert.deepEqual(await rows(2), [["/c/general", "4"], ["/c/showcase", "1"]]);
    assert.deepEqual(await summary.locator(".user-summary-stat-value").allInnerTexts(), ["3", "2", "6", "0"]);
    await allFine(person, "the own summary");
  });
});

test("the directory sorts by what was asked, counts the asked days, and leaves out who is banned", async () => {
  const start = unique("dq").slice(0, 9);
  const people = [];
  try {
    for (const letter of ["a", "b", "c"]) {
      const made = await freshMember(`${start}${letter}`);
      people.push({ ...made, id: await userId(made.person, made.username) });
    }
    const [first, second, third] = people;
    await first.person.run("directory", async () => {
      const post = await postAs(first.person, `a thread for the directory ${start}`);
      await replyAs(first.person, post, "one");
      for (const words of ["one", "two"]) await replyAs(second.person, post, words);
      await replyAs(third.person, post, "from somebody banned");
      const old = await postAs(second.person, `an old thread ${start}`);
      await changeRows(["UPDATE posts SET created_at = ? WHERE id = ?", nowSeconds() - 20 * DAY, old]);
      await changeRows(["UPDATE posts SET created_at = ? WHERE id = ?", nowSeconds() - 20 * DAY, post]);
      await seenBy("admin_c", "directory-ban", async (admin) => { await does(admin, "POST", `/api/admin/users/${third.id}/bans`, { reason: "not here" }, 201); });
      // An answer is kept for a few minutes, so each question is asked once.
      const asks = async (query) => (await reads(first.person, `/api/user-directory?name=${start}&${query}`)).members
        .map(({ username, posts, replies }) => [username, posts, replies]);
      const [one, two] = [first.username, second.username];
      assert.deepEqual(await asks("order=replies"), [[two, 1, 2], [one, 1, 1]]);
      assert.deepEqual(await asks("order=posts&period=week"), [[one, 0, 1], [two, 0, 2]], "posts from before the week are counted");
      assert.deepEqual(await asks("order=posts&period=month"), [[one, 1, 1], [two, 1, 2]]);
      await changeRows(["UPDATE posts SET created_at = ? WHERE author_id = ?", nowSeconds() - 40 * DAY, second.id]);
      assert.deepEqual(await asks("order=replies&period=month"), [[one, 1, 1]], "somebody who did nothing in these days is listed");
      assert.deepEqual(await asks("order=replies&page=1"), []);
      await allFine(first.person, "the member directory");
    });
  } finally {
    for (const { person } of people) await person.close();
  }
});

test("first steps tick off one by one", async () => {
  const { person, username } = await freshMember("steps");
  await person.run("first-steps", async () => {
    const done = async () => (await reads(person, "/api/me/tutorial")).steps.filter((step) => step.done).map(({ id }) => id);
    assert.deepEqual(await done(), []);
    const post = await postAs(person, `first steps of ${username}`);
    assert.deepEqual(await done(), ["post"], "a post is no reply");
    await replyAs(person, post, "one");
    assert.deepEqual(await done(), ["post", "reply"]);
    await does(person, "PATCH", "/api/me", { bio: "hi!" });
    const { done: ticked, total } = await reads(person, "/api/me/tutorial");
    assert.deepEqual([ticked, total], [3, 5]);
    await turnedDown(person, "changing the steps", "POST", "/api/me/tutorial", {}, 405);
    await allFine(person, "first steps");
  });
});
