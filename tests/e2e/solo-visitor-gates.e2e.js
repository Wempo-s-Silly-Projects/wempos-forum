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

// A forum that is closed to visitors: signing in first, and needing an invite
// code to join. Both change the forum for everyone, so they run alone.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser, Person } from "./browser.js";
import { card, freshMember, postAs, unique } from "./kit.js";
import { callAs } from "./people.js";
import { expectRefusal, expectSignedInAs, expectSignedOut, fillSignUp, submitSignUp, withSettings } from "./visitor-kit.js";

after(closeBrowser);

// Reads the page makes by itself and the closed forum turns down: the test
// right below fails on every one of them, so the other one looks past them.
// It doesn't use goto() and settle() either: one refused read is never
// finished by the page, which keeps it "busy" for good.
async function onlyQuietRefusals(person, step) {
  const rest = person.problems.filter((problem) => !/^GET \/api\/\S+ answered 403$/.test(problem));
  person.problems.length = 0;
  assert.deepEqual([...rest, await person.errorLine()], [""], `${person.name}, ${step}`);
}

test("the sign-in page of a closed forum asks for nothing a visitor can't have", async () => {
  await withSettings({ login_required: true }, async () => {
    const visitor = await Person.open("visitor-closed-door");
    await visitor.run("closed-door", async () => {
      await visitor.goto("/signin");
      await visitor.page.locator("#signin-username").waitFor();
      await visitor.expectClean("the sign-in page of a closed forum");
      await visitor.page.locator('main a[href="/register"]').click();
      await visitor.page.locator("#signup-username").waitFor();
      await visitor.expectClean("the sign-up page of a closed forum");
    });
  });
});

test("with sign-in required a visitor sees the door and nothing behind it", async () => {
  const secret = unique("behind_the_door");
  const { person: writer } = await freshMember("writer");
  const postId = await postAs(writer, secret);
  await writer.close();
  await withSettings({ login_required: true }, async () => {
    const visitor = await Person.open("visitor-gate");
    await visitor.run("sign-in-required", async () => {
      const { page } = visitor;
      for (const path of ["/", `/posts/${postId}`, "/leaderboard", "/users"]) {
        await page.goto(BASE_URL + path, { waitUntil: "domcontentloaded" });
        await page.waitForURL(/\/signin/);
        await page.locator("#signin-username").waitFor();
        assert.equal(await page.getByText(secret).count(), 0, `${path} shows no post`);
        await onlyQuietRefusals(visitor, `${path} leads to the sign-in page`);
      }
      for (const path of ["/api/posts", `/api/posts/${postId}`, "/api/leaderboard", "/api/user-directory"]) {
        assert.equal((await callAs(visitor, "GET", path)).status, 403, `${path} for a visitor`);
      }
      const shell = await page.evaluate(`fetch("/posts/${postId}").then((answer) => answer.text())`);
      assert.ok(shell.includes("<html") && !shell.includes(secret), "the page itself doesn't give the post away");
      await page.goto(`${BASE_URL}/terms`, { waitUntil: "domcontentloaded" });
      await page.locator("main h2", { hasText: "terms of service" }).waitFor();
      await onlyQuietRefusals(visitor, "the terms stay readable");
      await page.goto(`${BASE_URL}/register`, { waitUntil: "domcontentloaded" });
      const username = unique("inside");
      await fillSignUp(visitor, { username });
      assert.equal((await submitSignUp(visitor)).status, 201, "joining a closed forum");
      await expectSignedInAs(visitor, username);
      await onlyQuietRefusals(visitor, "joining a closed forum");
      await visitor.goto(`/posts/${postId}`);
      await card(visitor, postId).getByText(secret).waitFor();
      await visitor.expectClean("the forum once signed in");
    });
  });
  const visitor = await Person.open("visitor-open-again");
  await visitor.run("open-again", async () => {
    await visitor.goto(`/posts/${postId}`);
    await card(visitor, postId).getByText(secret).waitFor();
    await visitor.expectClean("the forum open to visitors again");
  });
});

test("invite-only with the open door: one group joins without a code, the other is told why not", async () => {
  const owner = await Person.open("owner-open-door", "owner");
  await owner.run("open-door", async () => {
    const letIn = async (change) => {
      const { status, error } = await callAs(owner, "PUT", "/api/admin/experiments/open-signups", change);
      assert.equal(status, 200, JSON.stringify(error));
    };
    await withSettings({ invite_only: true }, async () => {
      try {
        await letIn({ on: true, share: 0, restart: true });
        const closed = await Person.open("visitor-closed-group");
        await closed.run("closed-group", async () => {
          await closed.goto("/register");
          await closed.page.getByText("sign-ups are limited right now").waitFor();
          await closed.page.locator("#signup-invite").waitFor();
          await fillSignUp(closed, { username: unique("shut") });
          await closed.page.fill("#signup-invite", "not-a-real-code-at-all");
          closed.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 403 });
          await expectRefusal(closed, await submitSignUp(closed), 403, /working invite code/, "the closed group with a made-up code");
          await expectSignedOut(closed);
        });
        await letIn({ on: true, share: 100, restart: true });
        const open = await Person.open("visitor-open-group");
        await open.run("open-group", async () => {
          const username = unique("walkin");
          await open.goto("/register");
          await fillSignUp(open, { username });
          assert.equal(await open.page.locator("#signup-invite").count(), 0, "no code asked");
          assert.equal((await submitSignUp(open)).status, 201);
          await expectSignedInAs(open, username);
          await open.expectClean("joining through the open door");
        });
        const late = await Person.open("visitor-door-closed-midway");
        await late.run("door-closed-midway", async () => {
          await late.goto("/register");
          await fillSignUp(late, { username: unique("toolate") });
          await letIn({ on: true, share: 0, restart: true });
          late.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 403 });
          await expectRefusal(late, await submitSignUp(late), 403, /working invite code/, "the door closed while typing");
          await late.page.locator("#signup-invite").waitFor();
          await expectSignedOut(late);
        });
      } finally {
        await letIn({ on: false });
      }
    });
  });
});

test("invite-only: joining takes a working code, and each use counts", async () => {
  const admin = await Person.open("admin-inviting", "admin_c");
  await admin.run("invite-only", async () => {
    await withSettings({ invite_only: true }, async () => {
      const made = await callAs(admin, "POST", "/api/admin/invite-codes", { uses: 1, days: 1 });
      assert.equal(made.status, 201, JSON.stringify(made));
      const { code } = made.data;
      const visitor = await Person.open("visitor-invite-code");
      await visitor.run("invite-code", async () => {
        const { page } = visitor;
        const username = unique("coded");
        const NEEDS_CODE = /^you need a working invite code to join right now\.$/;
        const join = async (name, inviteCode) => {
          await fillSignUp(visitor, { username: name });
          await page.fill("#signup-invite", inviteCode);
          return await submitSignUp(visitor);
        };
        await visitor.goto("/register");
        visitor.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 403 });
        await expectRefusal(visitor, await join(username, "not-a-real-code-at-all"), 403, NEEDS_CODE, "a made-up code");
        // A taken name mustn't eat the code's only use.
        visitor.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 409 });
        await expectRefusal(visitor, await join("member_a", code), 409, /already taken/, "a taken name with a good code");
        await visitor.goto(`/register?invite=${code}`);
        assert.equal(await page.inputValue("#signup-invite"), code, "the link fills the code in");
        assert.equal((await join(username, code)).status, 201, "joining with the code");
        await expectSignedInAs(visitor, username);
        await visitor.expectClean("joining with an invite code");
      });
      const second = await Person.open("visitor-second-use");
      await second.run("invite-code-used-up", async () => {
        await second.goto(`/register?invite=${code}`);
        await fillSignUp(second, { username: unique("late") });
        second.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 403 });
        await expectRefusal(second, await submitSignUp(second), 403, /working invite code/, "a used-up code");
        await expectSignedOut(second);
      });
    });
  });
  const later = await Person.open("visitor-no-code");
  await later.run("no-code-needed", async () => {
    await later.goto("/register");
    await later.page.locator("#signup-username").waitFor();
    assert.equal(await later.page.locator("#signup-invite").count(), 0, "no code asked for any more");
    await later.expectClean("the sign-up form afterwards");
  });
});
