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

// Settings and feature switches every visitor notices, one at a time: the
// owner changes it on the settings page, somebody else sees the effect, and
// it goes back. Alone, because the whole forum changes while it runs.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { devices } from "playwright";
import { BASE_URL, closeBrowser, Person } from "./browser.js";
import { postAs, unique } from "./kit.js";
import { cleanUp, clearSettings, openDesk, ownerAtDesk, pressAndSee, resetSetting, saveSetting, switchPanel, trySignUp } from "./owner-kit.js";
import { callAs } from "./people.js";

after(closeBrowser);

const phone = (name) => {
  const { userAgent, viewport, screen, deviceScaleFactor, isMobile, hasTouch } = devices[name];
  return { userAgent, viewport, screen, deviceScaleFactor, isMobile, hasTouch };
};
const REGISTER = /^\/api\/auth\/register$/;

test("a notice for everybody, a bigger default text size and a longer shortest name all reach a visitor", async () => {
  const owner = await ownerAtDesk("owner-everybody");
  const visitor = await Person.open("visitor-everybody");
  const notice = unique("we're moving house tonight");
  const html = visitor.page.locator("html");
  try {
    await owner.run("owner-settings-everybody", async () => {
      await visitor.goto("/rules");
      assert.equal(await visitor.page.locator(".global-notice").count(), 0);
      assert.equal(await html.getAttribute("data-text-size"), null);
      await saveSetting(owner, "global_notice", notice);
      await saveSetting(owner, "default_text_size", "larger");
      await saveSetting(owner, "min_username_length", 10);
      await visitor.goto("/rules");
      await visitor.page.locator(".global-notice", { hasText: notice }).waitFor();
      assert.equal(await html.getAttribute("data-text-size"), "large");
      await visitor.goto("/register");
      assert.equal(await visitor.page.getAttribute("#signup-username", "minlength"), "10");
      visitor.allow({ method: "POST", path: REGISTER, status: 400 });
      const short = await callAs(visitor, "POST", "/api/auth/register", { username: unique("a").slice(0, 8), password: "long-enough-password-1" });
      assert.equal(short.status, 400, "the server holds the same line");
      await visitor.expectClean("a visitor on the changed forum");

      await resetSetting(owner, "global_notice", "");
      await resetSetting(owner, "default_text_size", "normal");
      await resetSetting(owner, "min_username_length", 3);
      await visitor.goto("/rules");
      assert.equal(await visitor.page.locator(".global-notice").count(), 0, "the notice is gone");
      assert.equal(await html.getAttribute("data-text-size"), null, "the text is back to normal");
      await visitor.expectClean("a visitor after the reset");
    });
  } finally {
    await visitor.close();
    await owner.close();
    await clearSettings("global_notice", "default_text_size", "min_username_length");
  }
});

test("a phone hears about the app once there's a link for it, until it closes the banner", async () => {
  const owner = await ownerAtDesk("owner-app-banner");
  const [computer, android, iphone] = [
    await Person.open("computer-app-banner"),
    await Person.open("android-app-banner", undefined, phone("Pixel 7")),
    await Person.open("iphone-app-banner", undefined, phone("iPhone 15")),
  ];
  const banner = ({ page }) => page.locator(".app-banner");
  try {
    await owner.run("owner-settings-app-banner", async () => {
      await android.goto("/rules");
      assert.equal(await banner(android).count(), 0, "no link, no banner");
      await saveSetting(owner, "android_app_url", "https://example.com/forum.apk");
      await android.goto("/rules");
      assert.equal(await banner(android).getByRole("link", { name: "get the app" }).getAttribute("href"), "https://example.com/forum.apk");
      for (const other of [computer, iphone]) {
        await other.goto("/rules");
        assert.equal(await banner(other).count(), 0, "there's no app for this one");
      }
      await banner(android).getByRole("button", { name: "dismiss" }).click();
      await banner(android).waitFor({ state: "detached" });
      await android.goto("/rules");
      assert.equal(await banner(android).count(), 0, "closed is closed");
      for (const person of [computer, android, iphone]) await person.expectClean("a visitor and the app banner");
    });
  } finally {
    for (const person of [computer, android, iphone, owner]) await person.close();
    await clearSettings("android_app_url");
  }
});

test("members-only: a visitor only gets the sign-in page and members read on", async () => {
  const owner = await ownerAtDesk("owner-members-only");
  const visitor = await Person.open("visitor-members-only");
  const member = await Person.open("member_a", "member_a");
  try {
    const postId = await postAs(member, unique("for members only"));
    await owner.run("owner-login-required", async () => {
      await saveSetting(owner, "login_required", true);
      // A guest of their own, without expectClean: the page's side reads
      // (banner, emoji, who's online) are refused too, and nothing shows it.
      const guest = await Person.open("guest-members-only");
      try {
        await guest.page.goto(`${BASE_URL}/posts/${postId}`, { waitUntil: "domcontentloaded" });
        await guest.page.waitForURL((url) => url.pathname === "/signin");
        await guest.page.locator("#signin-username").waitFor();
        assert.equal(await guest.page.locator("#error-message").innerText(), "", "no error on the sign-in page");
        const refused = await callAs(guest, "GET", `/api/posts/${postId}`);
        assert.equal(refused.status, 403, `a visitor reading a post: ${JSON.stringify(refused)}`);
      } finally {
        await guest.close();
      }
      await member.goto(`/posts/${postId}`);
      await member.page.getByText("for members only").first().waitFor();
      await member.expectClean("a member on a members-only forum");
      await saveSetting(owner, "login_required", false);
      await visitor.goto(`/posts/${postId}`);
      await visitor.page.getByText("for members only").first().waitFor();
      await visitor.expectClean("a visitor once it's open again");
    });
  } finally {
    for (const person of [visitor, member, owner]) await person.close();
    await clearSettings("login_required");
  }
});

test("members-only: the owner can still sign in to the desk to turn it off", async () => {
  const owner = await ownerAtDesk("owner-lock");
  try {
    await owner.run("owner-lock", async () => {
      await saveSetting(owner, "login_required", true);
      // The same owner in another browser, signed in on the forum only.
      const elsewhere = await Person.open("owner-elsewhere", "owner");
      await elsewhere.run("owner-elsewhere", () => openDesk(elsewhere, "wempo_owner"));
    });
  } finally {
    await clearSettings("login_required");
  }
});

test("a feature switched off is gone from the page and the server, and comes back", async () => {
  const owner = await ownerAtDesk("owner-switches");
  const member = await Person.open("member_a", "member_a");
  const page = member.page;
  try {
    await owner.run("owner-feature-switches", async () => {
      const looks = async (on) => {
        if (!on) member.allow({ method: "GET", path: /^\/api\/user-directory$/, status: 404 });
        assert.equal((await callAs(member, "GET", "/api/user-directory")).status, on ? 200 : 404, "the member list's API");
        if (on) {
          await member.goto("/users");
          await page.locator(".user-directory-search").first().waitFor();
        }
        await member.expectClean(`the forum with the features ${on ? "on" : "off"}`);
      };
      await looks(true);
      await saveSetting(owner, "polls", false);
      await saveSetting(owner, "user-directory", false);
      await looks(false);
      member.allow({ method: "POST", path: /^\/api\/posts\/1\/poll$/, status: 404 });
      assert.equal((await callAs(member, "POST", "/api/posts/1/poll", { options: ["a", "b"] })).status, 404, "the poll API is gone");
      await saveSetting(owner, "polls", true);
      await saveSetting(owner, "user-directory", true);
      await looks(true);
    });
  } finally {
    await member.close();
    await owner.close();
    await cleanUp(async (owner) => {
      for (const id of ["polls", "user-directory"]) await callAs(owner, "PUT", "/api/admin/modules", { id, enabled: true });
    });
  }
});

test("the page of a switched-off feature says page not found", async () => {
  const owner = await ownerAtDesk("owner-page-off");
  const member = await Person.open("member_a", "member_a");
  try {
    await owner.run("owner-page-off", async () => {
      await saveSetting(owner, "user-directory", false);
      await member.goto("/users");
      assert.equal(await member.page.locator("main h1:visible").first().innerText(), "page not found :(", "not \"something went wrong\"");
      await member.expectClean("the page of a switched-off feature");
    });
  } finally {
    await member.close();
    await cleanUp((boss) => callAs(boss, "PUT", "/api/admin/modules", { id: "user-directory", enabled: true }));
  }
});

test("with polls switched off the composer offers no poll", async () => {
  const owner = await ownerAtDesk("owner-polls-off");
  const member = await Person.open("member_a", "member_a");
  const pollButton = member.page.locator('form:has(#post-create-new-body) [data-action="open-poll-dialog"]');
  try {
    await owner.run("owner-polls-off", async () => {
      await member.goto("/");
      await pollButton.waitFor();
      await saveSetting(owner, "polls", false);
      await member.goto("/");
      await member.page.locator("#post-create-new-body").waitFor();
      assert.equal(await pollButton.count(), 0, "a poll made with this button can only fail: the server has polls off");
      await member.expectClean("the composer with polls off");
    });
  } finally {
    await member.close();
    await cleanUp((boss) => callAs(boss, "PUT", "/api/admin/modules", { id: "polls", enabled: true }));
  }
});

test("invite-only: no code no entry, a code works as often as it says, and a revoked one doesn't", async () => {
  const PATH = /^\/api\/admin\/invite-codes(\/[^/]+)?$/;
  const owner = await ownerAtDesk("owner-invites");
  const people = [];
  const guest = async () => {
    const person = await Person.open(`guest-${people.length}`);
    people.push(person);
    return person;
  };
  try {
    await owner.run("owner-invite-codes", async () => {
      await saveSetting(owner, "invite_only", true);
      const panel = await switchPanel(owner, "invite_only", ".invite-codes");
      const make = panel.getByRole("button", { name: "make a code" });
      const [uses, days] = [panel.getByLabel("uses"), panel.getByLabel("days")];
      await panel.getByText("no live invite codes.").waitFor();
      await uses.fill("1");
      await days.fill("7");
      const fresh = await pressAndSee(owner, "POST", PATH, make, { status: 201, note: panel.locator(".invite-codes-fresh"), text: "here's the code" });
      const daysLeft = (Date.parse(fresh.json().expiresAt) - Date.now()) / 86_400_000;
      assert.ok(daysLeft > 6.9 && daysLeft < 7.1, `a code for 7 days stops after ${daysLeft}`);
      const shown = await panel.locator(".invite-codes-fresh").innerText();
      const link = /link: (\S+)/.exec(shown)?.[1] ?? "";
      await panel.getByText(/^1 uses left/).waitFor();
      await owner.expectClean("making an invite code");

      // Without a code, or with a wrong one: refused, and told why.
      const stranger = await guest();
      stranger.allow({ method: "POST", path: REGISTER, status: 403 });
      const wrong = await trySignUp(stranger, unique("nope"), `/register?invite=${"x".repeat(24)}`);
      assert.equal(wrong.status, 403, `a made-up code: ${wrong.text}`);
      assert.ok((await stranger.errorLine()).length > 0, "the page says why");

      // The owner's own link, as somebody who got it in a message opens it.
      const invited = await guest();
      await invited.page.goto(link, { waitUntil: "domcontentloaded" });
      await invited.settle();
      assert.equal(new URL(invited.page.url()).origin, BASE_URL, `the link lands on the forum: ${link}`);
      const code = new URL(link).searchParams.get("invite") ?? "";
      assert.equal(await invited.page.inputValue("#signup-invite"), code, "the link fills in the code");
      const joined = await trySignUp(invited, unique("invited"), `/register?invite=${code}`);
      assert.equal(joined.status, 201, `signing up with the code: ${joined.text}`);
      await invited.expectClean("signing up with an invite");
      const second = await guest();
      second.allow({ method: "POST", path: REGISTER, status: 403 });
      assert.equal((await trySignUp(second, unique("second"), `/register?invite=${code}`)).status, 403, "a one-use code is used up");

      await switchPanel(owner, "invite_only", ".invite-codes");
      await panel.getByText("no live invite codes.").waitFor();
      await uses.fill("5");
      await pressAndSee(owner, "POST", PATH, make, { status: 201, note: panel.locator(".invite-codes-fresh"), text: "here's the code" });
      const later = new URL(/link: (\S+)/.exec(await panel.locator(".invite-codes-fresh").innerText())?.[1] ?? "").searchParams.get("invite") ?? "";
      await pressAndSee(owner, "DELETE", PATH, panel.getByRole("button", { name: "revoke" }), { status: 200 });
      await panel.getByText("no live invite codes.").waitFor();
      await owner.expectClean("revoking an invite code");
      const third = await guest();
      third.allow({ method: "POST", path: REGISTER, status: 403 });
      assert.equal((await trySignUp(third, unique("third"), `/register?invite=${later}`)).status, 403, "a revoked code is refused");

      await saveSetting(owner, "invite_only", false);
      const free = await guest();
      assert.equal((await trySignUp(free, unique("open"))).status, 201, "anybody can join again");
      await free.expectClean("signing up once it's open again");
    });
  } finally {
    for (const person of people) await person.close();
    await owner.close();
    await clearSettings("invite_only");
  }
});

test("a bad number of uses for an invite code is refused with a clear reason", async () => {
  const owner = await ownerAtDesk("owner-invite-bad");
  try {
    await owner.run("owner-invite-bad", async () => {
      await saveSetting(owner, "invite_only", true);
      const panel = await switchPanel(owner, "invite_only", ".invite-codes");
      await panel.getByLabel("uses").fill("99");
      const make = panel.getByRole("button", { name: "make a code" });
      await pressAndSee(owner, "POST", /^\/api\/admin\/invite-codes$/, make, { status: 400, note: panel, text: "pick uses from 1 to 50." });
      await owner.expectClean("a refused invite code");
    });
  } finally {
    await clearSettings("invite_only");
  }
});
