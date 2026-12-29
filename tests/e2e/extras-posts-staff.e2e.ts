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

// Optional things staff do with posts: policies members accept and published
// pages. Members get no buttons for them and the server refuses them too.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { card, postAs, refused, saves, unique } from "./kit.ts";

after(closeBrowser);

test("an admin makes a policy, a member accepts it, is asked again, and it can be stopped", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const me = await Person.open("member_b", "member_b");
  const postId = await postAs(admin, `${unique("policy")} be nice`);
  const button = (person: Person, words: string) => person.page.locator(".policy-button", { hasText: words });
  const policy = /^\/api\/policy(\/\w+)?$/;
  try {
    await me.run("extras-posts-policy", async () => {
      await me.goto(`/posts/${postId}`);
      await card(me, postId).waitFor();
      assert.equal(await button(me, "make this a policy").count(), 0, "members can't make policies");
      await refused(me, "a member makes a policy", "PUT", "/api/policy", { post: postId }, 403);
      await admin.goto(`/posts/${postId}`);
      await saves(admin, "making a policy", "PUT", policy, () => button(admin, "make this a policy").click());
      await me.goto(`/posts/${postId}`);
      await saves(me, "accepting", "POST", policy, () => button(me, "i accept").click());
      await me.goto(`/posts/${postId}`);
      await me.page.locator(".policy-accepted").waitFor();
      await admin.goto(`/posts/${postId}`);
      await admin.page.locator(".policy-box", { hasText: "accepted so far: 1" }).waitFor();
      await admin.page.locator(".policy-members summary").click();
      await admin.page.locator(".policy-members", { hasText: "member_b" }).waitFor();
      await saves(admin, "asking again", "POST", policy, () => button(admin, "ask everyone again").click());
      await me.goto(`/posts/${postId}`);
      await button(me, "i accept").waitFor();
      await me.page.locator(".policy-box", { hasText: "version 2" }).waitFor();
      await admin.goto(`/posts/${postId}`);
      await button(admin, "stop the policy").click();
      await saves(admin, "stopping", "DELETE", policy, () => button(admin, "sure? press again to stop it").click());
      await me.goto(`/posts/${postId}`);
      await card(me, postId).waitFor();
      assert.equal(await me.page.locator(".policy-box").count(), 0, "no policy left");
      await me.expectClean("after the policy stopped");
    });
  } finally {
    await admin.close();
  }
});

test("an admin publishes a post as a page, visitors read it, and unpublishing takes it down", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const visitor = await Person.open("visitor");
  const member = await Person.open("member_b", "member_b");
  const words = `${unique("page")} read all about it`;
  const postId = await postAs(admin, words);
  const slug = unique("page").replace("_", "-");
  try {
    await admin.run("extras-posts-page", async () => {
      await member.goto(`/posts/${postId}`);
      await card(member, postId).waitFor();
      assert.equal(await member.page.locator(".published-page-save").count(), 0, "members can't publish pages");
      await refused(member, "a member publishes a page", "PUT", `/api/published-pages?post=${postId}`, { slug }, 403);

      await admin.goto(`/posts/${postId}`);
      const box = admin.page.locator(".published-page-controls");
      await box.locator(".published-page-slug").fill("no");
      await box.locator(".published-page-save").click();
      await box.locator(".published-page-status", { hasText: "use 3 to 100 lowercase letters" }).waitFor();
      await box.locator(".published-page-slug").fill(slug);
      await saves(admin, "publishing", "PUT", /^\/api\/published-pages$/, () => box.locator(".published-page-save").click());
      await box.locator(".published-page-status", { hasText: `published at /pub/${slug}.` }).waitFor();
      await visitor.goto(`/pub/${slug}`);
      await visitor.page.locator(".published-page-body", { hasText: words }).waitFor();
      await visitor.expectClean("reading a published page");
      await admin.goto(`/posts/${postId}`);
      await saves(admin, "unpublishing", "DELETE", /^\/api\/published-pages$/, () => box.locator(".published-page-remove").click());
      visitor.allow({ method: "GET", path: /pub/, status: 404 });
      await visitor.goto(`/pub/${slug}`);
      await visitor.page.locator("#main-content").waitFor();
      assert.equal(await visitor.page.locator(".published-page").count(), 0, "the page is gone");
    });
  } finally {
    await visitor.close();
    await member.close();
  }
});
