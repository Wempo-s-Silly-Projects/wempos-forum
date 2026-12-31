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

// Small optional features and who they listen to: the link on a post, the
// getting-started list, hints while you answer, and links in the menus.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser, Person } from "./browser.js";
import { DAY, asks, newMember, now, putPosts, saysNo } from "./deep-read-kit.js";
import { card, eventually, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("the link on a post: only its writer or an admin, only on a post, not while it's locked, and never one with a login in it", async () => {
  const { person: writer, id } = await newMember("linker");
  const { person: other } = await newMember("linkno");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await writer.run("deep-app-featured", async () => {
      const [post, reply] = await putPosts([{ by: id, body: unique("carries a link"), age: 60 }]).then(async ([root]) =>
        [root, ...await putPosts([{ by: id, under: root, body: unique("an answer") }])]);
      const at = (postId) => `/api/posts/${postId}/featured-link`;
      await writer.goto("/tags");
      await other.goto("/tags");
      await admin.goto("/tags");
      const saved = await asks(writer, "PUT", at(post), { url: "  https://example.org/one  " });
      assert.equal(saved.featuredLink, "https://example.org/one");
      const linkOf = async (person) => (await asks(person, "GET", `/api/posts/${post}`)).featuredLink;
      const wrong = /^that link doesn't work\. paste a full web address\.$/;
      for (const url of ["https://me:secret@example.org/", "https://me@example.org/", "javascript:alert(1)", "example.org", "https://example.org/a b", `https://example.org/${"x".repeat(481)}`, "", null]) {
        await saysNo(writer, "PUT", at(post), { url }, 400, wrong);
      }
      await saysNo(writer, "PUT", at(reply), { url: "https://example.org/" }, 400, /^only a post can have a link, not a reply\.$/);
      const notYours = /^only the person who posted this \(or an admin\) can change its link\.$/;
      await saysNo(other, "PUT", at(post), { url: "https://example.org/other" }, 403, notYours);
      await saysNo(other, "DELETE", at(post), {}, 403, notYours);
      assert.equal(await linkOf(other), "https://example.org/one", "still the writer's");
      const longest = `https://example.org/${"x".repeat(480)}`;
      assert.equal((await asks(writer, "PUT", at(post), { url: longest })).featuredLink, longest, "500 characters fit");

      await changeRows(["INSERT INTO thread_locks (post_id, locked_by, locked_at) VALUES (?, ?, ?)", post, id, now()]);
      const locked = /^this post is locked, so its link can't change\.$/;
      await saysNo(writer, "PUT", at(post), { url: "https://example.org/two" }, 403, locked);
      await saysNo(writer, "DELETE", at(post), {}, 403, locked);
      assert.equal(await linkOf(writer), longest);
      await asks(admin, "DELETE", at(post));
      assert.equal(await linkOf(writer) ?? null, null, "an admin can take it off a locked post");
      await saysNo(writer, "PUT", at(99999999), { url: "https://example.org/" }, 404, /./);
    });
  } finally {
    await other.close();
    await admin.close();
  }
});

test("the getting-started list ticks what people can see: a hidden post or reply doesn't count", async () => {
  const { person: me, id } = await newMember("starter");
  await me.run("deep-app-tutorial", async () => {
    await me.goto("/tags");
    const list = () => asks(me, "GET", "/api/me/tutorial");
    const ticked = async () => (await list()).steps.filter(({ done }) => done).map((step) => step.id);
    const fresh = await list();
    assert.deepEqual([fresh.steps.map((step) => step.id), fresh.done, fresh.total], [["bio", "avatar", "post", "reply", "bookmark"], 0, 5]);
    const [hidden] = await putPosts([{ by: id, body: unique("taken away"), hidden: true }]);
    assert.deepEqual(await ticked(), [], "a hidden post");
    const [post] = await putPosts([{ by: id, body: unique("still here") }]);
    assert.deepEqual(await ticked(), ["post"], "a post isn't a reply");
    await putPosts([{ by: id, under: post, body: unique("taken away too"), hidden: true }]);
    assert.deepEqual(await ticked(), ["post"], "a hidden reply");
    await putPosts([{ by: id, under: post, body: unique("an answer") }]);
    assert.deepEqual(await ticked(), ["post", "reply"]);
    await changeRows(["UPDATE users SET bio = '   ' WHERE id = ?", id]);
    assert.deepEqual(await ticked(), ["post", "reply"], "a blank text isn't one");
    await changeRows(["UPDATE users SET bio = 'hi' WHERE id = ?", id]);
    await asks(me, "PUT", `/api/posts/${post}/bookmark`);
    const all = await list();
    assert.deepEqual([await ticked(), all.done], [["bio", "post", "reply", "bookmark"], 4]);
    assert.ok(hidden < post);
  });
});

test("hints while you answer: a post you reported asks loudly, one you fill up asks nicely and once, and yours says nothing", async () => {
  const { person: me, id } = await newMember("hinted");
  const { person: other, id: otherId } = await newMember("hinter");
  await other.close();
  await me.run("deep-app-hints", async () => {
    const page = me.page;
    const [reported, busy, quiet, mine] = await putPosts([
      { by: otherId, body: unique("bait"), age: DAY }, { by: otherId, body: unique("a long one"), age: DAY },
      { by: otherId, body: unique("an almost long one"), age: DAY }, { by: id, body: unique("my own"), age: DAY },
    ]);
    // 50 posts with the first one, and 40 in 100 of them mine.
    const answers = (under, own) => Array.from({ length: 49 }, (_, index) => ({ by: index < own ? id : otherId, under, body: `answer ${index}`, age: DAY - 100 + index }));
    await putPosts([...answers(busy, 20), ...answers(quiet, 19), ...answers(mine, 30)]);
    await changeRows(["INSERT INTO reports (post_id, reporter_id, reason, created_at) VALUES (?, ?, 'bait', ?)", reported, id, now()]);
    const box = page.locator(".composer-message");
    const startsTyping = async (post) => {
      await me.goto(`/posts/${post}`);
      const field = page.locator(`#reply-body-${post}, form[data-form="reply"] textarea`).first();
      const asked = page.waitForResponse((answer) => answer.url().includes(`/api/composer-messages?postId=${post}`));
      await field.pressSequentially("hm");
      return (await (await asked).json()).message;
    };
    assert.deepEqual(await startsTyping(reported), { id: "dont_feed_the_trolls" });
    await box.waitFor();
    assert.equal(await box.locator("p").textContent(), say("composerMessages.dontFeedTheTrolls"));
    assert.deepEqual([await box.getAttribute("role"), await box.getAttribute("class")], ["status", "composer-message composer-message-urgent"]);
    await box.getByRole("button", { name: say("composerMessages.dismiss") }).click();
    await box.waitFor({ state: "detached" });

    assert.deepEqual(await startsTyping(busy), { id: "dominating_topic" });
    await box.waitFor();
    assert.equal(await box.locator("p").textContent(), say("composerMessages.dominatingTopic"));
    assert.equal(await box.getAttribute("class"), "composer-message", "not an alarm");
    assert.equal(await startsTyping(busy), null, "once is enough");
    assert.equal(await startsTyping(quiet), null, "38 in 100 is fine");
    assert.equal(await startsTyping(mine), null, "it's your own post");
    assert.equal(await box.count(), 0);
    await card(me, mine).waitFor();
    await me.expectClean("hints");
  });
});

test("links in the menu: your own are yours alone, and an address that only looks like a page here never gets in", async () => {
  const { person: me } = await newMember("shortcut");
  const { person: other } = await newMember("shortno");
  try {
    await me.run("deep-app-menu-links", async () => {
      const page = me.page;
      await me.goto("/tags");
      await other.goto("/tags");
      const path = "/api/sidebar-links";
      const add = (label, href, status = 201, scope = "mine") => asks(me, "POST", path, { scope, label, href }, status);
      const { id } = await add("my cats", "/c/general?view=new");
      await add("a site", "https://example.org/there");
      for (const href of ["//example.org/", "/\\example.org", "http://example.org/", "https://me:pw@example.org/", "javascript:alert(1)", "tags"]) await add("bad", href, 400);
      await add("  ", "/tags", 400);
      await add("x".repeat(41), "/tags", 400);
      await add("for all", "/tags", 403, "community");
      assert.deepEqual((await asks(other, "GET", path)).mine, []);
      await asks(other, "DELETE", `${path}/${id}`, {}, 404);
      const openMenu = async (person) => {
        await person.goto("/tags");
        await person.page.getByRole("button", { name: "browse", exact: true }).first().click();
        return person.page.locator(".nav-menu-panel:visible .nav-group-links-mine");
      };
      const group = await openMenu(me);
      await group.waitFor();
      assert.equal(await group.locator(".nav-group-label").textContent(), say("sidebarLinks.mine"));
      const drawn = () => page.locator(".nav-menu-panel:visible .nav-group-links-mine a").evaluateAll((all) => all.map((link) => [link.textContent, link.getAttribute("href"), link.rel]));
      assert.deepEqual(await drawn(), [["my cats", "/c/general?view=new", ""], ["a site", "https://example.org/there", "noopener noreferrer nofollow"]]);
      await group.getByText("my cats").click();
      await eventually("the link opened its page", () => new URL(page.url()).pathname === "/c/general");

      // What the page would do with a row that slipped past the forum.
      await page.route(/\/api\/sidebar-links$/, (route) => route.fulfill({ json: { community: [], mine: [
        { id: 1, label: "fine", href: "/rules" }, { id: 2, label: "elsewhere", href: "//example.org/x" }, { id: 3, label: "plain", href: "http://example.org/" },
        { id: 4, label: "", href: "/tags" }, { id: 0, label: "no id", href: "/tags" },
      ] } }));
      await (await openMenu(me)).waitFor();
      assert.deepEqual(await drawn(), [["fine", "/rules", ""]]);
      await me.expectClean("links in the menu");
      const none = await openMenu(other);
      await other.page.locator(".nav-menu-panel:visible a").first().waitFor();
      assert.equal(await none.count(), 0, "nobody else has them");
    });
  } finally {
    await other.close();
  }
});
