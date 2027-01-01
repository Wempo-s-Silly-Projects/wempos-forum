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

// What a profile tells whom: counts, badges, the newest posts, a status that
// runs out, how long the small texts may be, and what only staff or the
// member themselves get to see.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy, userId } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { allFine, DAY, does, HOUR, nowSeconds, reads, turnedDown } from "./deep-members-kit.js";
import { freshMember, postAs, replyAs, saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("counts, badge and newest posts: hidden ones only count for the member and staff", async () => {
  const { person, username } = await freshMember("counted");
  await person.run("profile-counts", async () => {
    const page = person.page;
    const me = await userId(person, username);
    const posts = [];
    for (let i = 1; i <= 7; i += 1) posts.push(await postAs(person, `thread ${i} of ${username}`));
    const replies = [];
    for (let i = 1; i <= 12; i += 1) replies.push(await replyAs(person, posts[0], `reply ${i}`));
    await person.goto(`/users/${username}`);
    const badge = page.locator(".profile-badge");
    await badge.waitFor();
    assert.equal(await badge.innerText(), say("profile.badgeNew"), "19 posts and replies aren't 20");
    await replyAs(person, posts[0], "reply 13");
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id IN (?, ?)", posts[6], replies[0]]);
    await person.goto(`/users/${username}`);
    await badge.filter({ hasText: say("profile.badgeStandard") }).waitFor();
    assert.equal(await page.locator(".profile-next-badge-bar").getAttribute("value"), "20");
    assert.equal(await page.locator(".profile-post-counts").innerText(), "7 posts · 13 replies");
    const recent = page.locator(".recent-thread");
    await recent.first().waitFor();
    assert.deepEqual((await recent.locator(".recent-thread-link").allInnerTexts()).map((text) => text.trim()),
      [6, 5, 4, 3, 2].map((i) => `thread ${i} of ${username}`), "the five newest that show, newest first");
    await turnedDown(person, "pinning a reply", "PUT", "/api/me/profile-pin", { postId: replies[1] }, 400, "only a post you wrote can be pinned.");
    await turnedDown(person, "pinning a hidden post", "PUT", "/api/me/profile-pin", { postId: posts[6] }, 400, "only a public post can be pinned.");
    await does(person, "PUT", "/api/me/profile-pin", { postId: posts[5] });
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", posts[5]]);

    await seenBy("member_a", "profile-counts-other", async (other) => {
      const seen = await reads(other, `/api/users/${username}`);
      assert.deepEqual([seen.postsCount, seen.repliesCount], [5, 12], "somebody else can count the hidden ones");
      assert.equal(seen.pinnedThread, null, "a hidden post still shows as the pinned one");
      await other.goto(`/users/${username}`);
      await other.page.locator(".profile-badge", { hasText: say("profile.badgeNew") }).waitFor();
      assert.equal(await other.page.locator(".profile-next-badge").count(), 0, "somebody else's way to the next badge");
      assert.equal(await other.page.getByText(`thread 6 of ${username}`).count(), 0);
      await allFine(other, "counting somebody's posts");
    });
    await seenBy("admin_c", "profile-counts-staff", async (admin) => {
      const seen = await reads(admin, `/api/users/${username}`);
      assert.deepEqual([seen.postsCount, seen.repliesCount], [7, 13]);
      assert.equal((await reads(admin, `/api/users/${me}/threads`)).threads.length, 5);
    });
    await allFine(person, "the own profile");
  });
});

test("a status runs out when it should and is gone for everybody then", async () => {
  const { person, username } = await freshMember("status");
  await person.run("profile-status", async () => {
    const page = person.page;
    const me = await userId(person, username);
    const set = async (body) => {
      const before = nowSeconds();
      const { status } = await does(person, "PUT", "/api/me/status", { emoji: "", ...body });
      return { until: status.expiresAt === null ? null : Date.parse(status.expiresAt) / 1000, before, after: nowSeconds() };
    };
    for (const [expiry, seconds] of [["1h", HOUR], ["4h", 4 * HOUR], ["week", 7 * DAY]]) {
      const { until, before, after: later } = await set({ text: "busy", expiry });
      assert.ok(until >= before + seconds && until <= later + seconds, `${expiry} lasts ${until - before} seconds`);
    }
    // "today" ends at the member's own midnight: 5 hours behind and 9 ahead of UTC.
    for (const tzOffset of [300, -540, 0]) {
      const { until, before, after: later } = await set({ text: "busy", expiry: "today", tzOffset });
      const midnightAfter = (at) => (Math.floor((at - tzOffset * 60) / DAY) + 1) * DAY + tzOffset * 60;
      assert.ok([midnightAfter(before), midnightAfter(later)].includes(until), `today ends at ${until}, ${tzOffset} minutes from UTC`);
    }
    const longest = `${"z".repeat(59)}!`;
    assert.equal((await set({ text: longest, expiry: "never" })).until, null);
    await turnedDown(person, "a status of 61", "PUT", "/api/me/status", { text: `${longest}!`, emoji: "", expiry: "never" }, 400, "a status can be up to 60 characters on one line.");
    await set({ text: longest, expiry: "1h" });
    await seenBy(null, "profile-status-seen", async (visitor) => {
      await visitor.goto(`/users/${username}`);
      await visitor.page.locator(".profile-status-text", { hasText: longest }).waitFor();
      await changeRows(["UPDATE user_status SET expires_at = ? WHERE user_id = ?", nowSeconds() - 5, me]);
      await visitor.goto(`/users/${username}`);
      await visitor.page.locator(".profile-badge").waitFor();
      assert.equal(await visitor.page.locator(".profile-status").count(), 0, "a status that ran out still shows");
      await allFine(visitor, "a status that ran out");
    });
    assert.equal((await reads(person, `/api/users/${username}`)).status, null);
    await person.goto(`/users/${username}`);
    await page.locator(".profile-badge").waitFor();
    assert.equal(await page.locator(".profile-status").count(), 0);
    await allFine(person, "the own profile without a status");
  });
});

test("flair, banner and pronouns fit exactly up to their limit, and a cashtag works with its $", async () => {
  const { person, username } = await freshMember("limits");
  await person.run("profile-limits", async () => {
    const page = person.page;
    // Links on a brand-new account's profile don't open yet.
    await changeRows(["UPDATE users SET created_at = ? WHERE id = ?", nowSeconds() - 60 * DAY, await userId(person, username)]);
    const flair = "f".repeat(32);
    const banner = "b".repeat(80);
    const pronouns = `${"she/her ".repeat(3)}`.slice(0, 23) + "x";
    await does(person, "PATCH", "/api/me", { flair, bannerText: banner });
    await does(person, "PUT", "/api/me/pronouns", { pronouns });
    await turnedDown(person, "a flair of 33", "PATCH", "/api/me", { flair: `${flair}f` }, 400, "flairs can be 32 characters max.");
    await turnedDown(person, "a banner of 81", "PATCH", "/api/me", { bannerText: `${banner}b` }, 400, "banner text can be 80 characters max.");
    await turnedDown(person, "pronouns of 25", "PUT", "/api/me/pronouns", { pronouns: `${pronouns}x` }, 400, "up to 24 characters.");

    await openSettings(person, "profile");
    const cashtag = page.locator("#profile-social-cashapp");
    await cashtag.waitFor({ state: "attached" });
    await cashtag.evaluate((field) => { for (const box of [field.closest("details")]) if (box) box.open = true; });
    await cashtag.fill("$wempotest");
    await saves(person, "saving a cashtag", "PATCH", /^\/api\/me$/, () => page.locator('form:has(#profile-social-cashapp) button[type=submit]').click());
    await person.goto(`/users/${username}`);
    await page.locator(".profile-flair", { hasText: flair }).waitFor();
    assert.equal(await page.locator(".profile-banner-text").innerText(), banner);
    assert.equal(await page.locator(".profile-pronouns").innerText(), pronouns);
    const link = page.locator(".social-handle");
    assert.equal(await link.innerText(), "wempotest");
    assert.equal(await link.getAttribute("href"), "https://cash.app/$wempotest");
    await allFine(person, "a profile filled to the brim");
  });
});

test("staff see why somebody is banned and others don't, and nobody gets the CSS somebody is still writing", async () => {
  const { person, username } = await freshMember("told");
  const apart = await freshMember("apart");
  await person.run("profile-secrets", async () => {
    try {
      const me = await userId(person, username);
      const draft = ".profile-bio { color: teal; }";
      await changeRows(["UPDATE users SET approved_css = '.profile-bio { color: navy; }', pending_css = ?, pending_css_version = '0', css_status = 'none' WHERE id = ?", draft, me]);
      assert.equal((await reads(person, `/api/users/${username}`)).customCssRaw, draft);
      const sheet = (who) => who.page.evaluate(async (path) => {
        const answer = await fetch(path, { cache: "no-store" });
        return { status: answer.status, text: await answer.text() };
      }, `/api/users/${me}/profile.css`);
      const seen = await reads(apart.person, `/api/users/${username}`);
      assert.ok(seen.customCss.includes("navy") && !JSON.stringify(seen).includes("teal"), "somebody else reads the draft");
      assert.ok(!("customCssRaw" in seen));
      const styled = await sheet(apart.person);
      assert.ok(styled.status === 200 && styled.text.includes("navy"), JSON.stringify(styled));
      await does(person, "POST", `/api/users/${await userId(apart.person, apart.username)}/block`);
      apart.person.allow({ method: "GET", path: /\/profile\.css$/, status: 404 });
      assert.equal((await sheet(apart.person)).status, 404, "a blocked member still gets the style");
      await allFine(apart.person, "asking for a style");

      const reason = `kept posting adverts ${username}`;
      await seenBy("admin_c", "profile-ban-staff", async (admin) => {
        await does(admin, "POST", `/api/admin/users/${me}/bans`, { reason }, 201);
        await admin.goto(`/users/${username}`);
        await admin.page.locator(".profile-banned-banner", { hasText: say("profile.banReason", { reason }) }).waitFor();
        await allFine(admin, "a banned member's profile");
      });
      await seenBy("member_a", "profile-ban-other", async (other) => {
        const told = await reads(other, `/api/users/${username}`);
        assert.equal(told.banned, true);
        assert.ok(!JSON.stringify(told).includes(reason), "somebody else is told why");
        // A banned member's wall is hidden from everyone but staff and the member
        // (owner decision 2026-12-31), so a non-staff viewer's wall fetch 403s.
        other.allow({ method: "GET", path: /\/wall$/, status: 403, maybe: true });
        await other.goto(`/users/${username}`);
        await other.page.locator(".profile-banned-banner", { hasText: say("profile.banned") }).waitFor();
        assert.equal(await other.page.getByText(reason).count(), 0);
        await allFine(other, "a banned member's profile");
      });
    } finally {
      await apart.person.close();
    }
  });
});

test("reports about a profile reach staff oldest first, and each is settled once", async () => {
  const { person, username } = await freshMember("reporter");
  const target = await freshMember("reported");
  await target.person.close();
  await person.run("profile-reports", async () => {
    const id = await userId(person, target.username);
    const made = [];
    for (const words of ["first", "second"]) made.push((await does(person, "POST", `/api/users/${id}/reports`, { reason: `${words} ${username}` }, 201)).id);
    await changeRows(["UPDATE profile_reports SET created_at = created_at - 60 WHERE id = ?", made[1]]);
    await turnedDown(person, "reporting yourself", "POST", `/api/users/${await userId(person, username)}/reports`, { reason: "me" }, 400, "you can't report that profile.");
    await turnedDown(person, "a member settling a report", "POST", `/api/admin/profile-reports/${made[0]}/resolve`, {}, 403);
    await seenBy("admin_c", "profile-reports-staff", async (admin) => {
      const open = async () => (await reads(admin, "/api/admin/profile-reports")).profileReports.filter((report) => made.includes(report.id)).map((report) => report.id);
      assert.deepEqual(await open(), [made[1], made[0]], "the one waiting longest comes first");
      await does(admin, "POST", `/api/admin/profile-reports/${made[1]}/resolve`);
      await turnedDown(admin, "settling a report twice", "POST", `/api/admin/profile-reports/${made[1]}/resolve`, {}, 404, "couldn't find that.");
      assert.deepEqual(await open(), [made[0]]);
      await does(admin, "POST", `/api/admin/profile-reports/${made[0]}/resolve`);
      await allFine(admin, "settling reports");
    });
    await allFine(person, "reporting a profile");
  });
});
