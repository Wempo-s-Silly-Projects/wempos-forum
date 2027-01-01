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

// Around the desk and the forum's edges: GIFs that are turned down, how big a
// waiting picture is, who the member search found, a post two rules hold, a
// missing file, backup codes the way people type them, and a newer build.
/* global document */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { openAdminDesk } from "./admin-kit.js";
import { authenticatorCode, say, trySignIn, whoAmI } from "./account-kit.js";
import { ADMIN_URL, BASE_URL, PASSWORD, Person, closeBrowser } from "./browser.js";
import { onAPage } from "./deep-page1-kit.js";
import { addGif } from "./deep-read-kit.js";
import { outside } from "./deep-server2-kit.js";
import { asks, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs, saves, uniquePicture } from "./kit.js";
import { turnOnTwoSteps } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("turning down a GIF: only one that waits, and never one that's in the library already", async () => {
  const [member, admin] = [await newMember("gifturn"), await openAdmin()];
  await withPeople("more-gif-reject", [member.person, admin], async () => {
    await isTold(admin, 404, "", "POST", `/api/admin/gifs/${randomUUID()}/reject`, {});
    const id = await addGif(member.person, { ...uniquePicture("dance.gif"), mimeType: "image/gif" });
    const status = async () => (await look("SELECT status FROM gifs WHERE id = ?", id))[0]?.status;
    await changeRows(["UPDATE gifs SET status = 'approved' WHERE id = ?", id]);
    await isTold(admin, 404, "", "POST", `/api/admin/gifs/${id}/reject`, {});
    assert.equal(await status(), "approved", "an approved GIF went away");
    await changeRows(["UPDATE gifs SET status = 'pending' WHERE id = ?", id]);
    await asks(admin, "POST", `/api/admin/gifs/${id}/reject`, {});
    assert.equal(await status(), undefined);
  });
});

test("the desk says how big a waiting picture is, and what somebody it found is", async () => {
  const [author, admin] = [await newMember("bigpic"), await openAdminDesk("/admin")];
  await withPeople("more-desk", [author.person, admin], async () => {
    const post = await postAs(author.person, unique("with a big picture"));
    const id = randomUUID();
    await changeRows(
      ["INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'one', 'pending', ?)", id, post, author.id, now(), id],
      ["INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'pending', 0, zeroblob(5000))", id],
    );
    const mine = (await asks(admin, "GET", "/api/admin/attachments")).attachments.find((one) => one.id === id);
    assert.deepEqual([mine.sizeBytes, mine.chunkCount, mine.postId, mine.uploader], [5000, 1, post, author.username]);
    await changeRows(["DELETE FROM attachments WHERE id = ?", id]);

    const { page } = admin;
    await page.goto(new URL("/admin/bans", page.url()).href);
    const found = async (name) => {
      await page.fill("#member-search-q", name);
      await saves(admin, "searching", "GET", /^\/api\/admin\/users\/search/, () => page.click('form[data-form="admin-member-search"] button[type="submit"]'));
      return page.locator(".member-search-row", { has: page.getByText(name, { exact: true }) }).locator(".role-badge");
    };
    await (await found("admin_c")).waitFor();
    assert.equal(await (await found(author.username)).count(), 0, "a member without a role");
  });
});

test("a post that two people took down stays down when one of them takes it back, and it says so", async () => {
  const [member, admin, owner] = [await newMember("twoholds"), await openAdmin(), await openOwner()];
  await withPeople("more-holds", [member.person, admin, owner], async () => {
    const post = await postAs(member.person, unique("held twice"));
    const { case: made } = await asks(admin, "POST", "/api/admin/cases", {
      username: member.username, outcome: "removal", removeContent: true, infractions: [{ reason: "spam", severity: "light", contentKind: "post", contentId: post }],
    }, 201);
    await changeRows(["INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) VALUES ('post', ?, 'staff', 1, ?)", post, now()]);
    const { skipped } = await asks(owner, "POST", `/api/admin/cases/${made.id}/overturn`, { reason: "one of two" });
    assert.match(JSON.stringify(skipped), /held_by_other/);
    assert.equal((await look("SELECT visibility FROM posts WHERE id = ?", post))[0].visibility, "hidden");
  });
});

test("a file that isn't there is said in a few plain words, not with a whole page; the desk's address leads to the forum with its search", async () => {
  const { status, text } = await outside("/.well-known/nothing-here");
  assert.deepEqual([status, text], [404, "not found\n"]);
  const guest = await Person.open("more-elsewhere");
  const forum = new URL(BASE_URL);
  await guest.run("more-elsewhere", async () => {
    await guest.page.goto(`${ADMIN_URL}/search?q=${unique("fish")}#top`);
    await guest.page.waitForURL((url) => url.host === forum.host && url.pathname === "/search" && url.searchParams.get("q")?.startsWith("fish") && url.hash === "#top");
    // A link inside the page does the same the other way round.
    await guest.goto("/about");
    await guest.page.evaluate(async () => { (await import("/js/core/router.js")).navigate("/admin/reports?view=profiles"); });
    await guest.page.waitForURL(`${ADMIN_URL}/admin/reports?view=profiles`);
  });
  await guest.close();
});

test("a backup code opens the account however it's typed: with a dash, spaces or small letters", async () => {
  const { person, username } = await newMember("dashcode");
  const phone = await Person.open("more-codes");
  await withPeople("more-codes", [person, phone], async () => {
    const secret = await turnOnTwoSteps(person);
    const { codes } = await asks(person, "POST", "/api/me/totp/backups/generate", { currentPassword: PASSWORD, code: authenticatorCode(secret) });
    const plain = codes[0].replaceAll("-", "").toUpperCase();
    const { page } = phone;
    // Another cookie comes along first, like the ones other programs on this address leave.
    const another = { name: "a_first_one", value: "hello", url: BASE_URL };
    for (const [code, how] of [[plain, (all) => `${all.slice(0, 5)}-${all.slice(5)}`], [codes[1].replaceAll("-", ""), (all) => ` ${all.slice(0, 5).toLowerCase()} ${all.slice(5).toLowerCase()} `]]) {
      await phone.context.clearCookies();
      await phone.context.addCookies([another]);
      await phone.goto("/signin");
      await trySignIn(phone, username, PASSWORD);
      const box = page.locator("[name=code]").first();
      await box.waitFor();
      await box.evaluate((input) => { input.removeAttribute("maxlength"); input.removeAttribute("pattern"); });
      await box.fill(how(code));
      await saves(phone, "the code step", "POST", /^\/api\/auth\/totp$/, () => page.locator("form:has([name=code]) button[type=submit]").first().click());
      assert.equal(await whoAmI(phone), username);
    }
  });
});

test("somebody online hears of a newer build at once, and only once", () => onAPage("more-build", async (page, person) => {
  let forum;
  await page.routeWebSocket(/\/api\/live$/, (socket) => {
    forum = socket;
    socket.send(JSON.stringify({ t: "hello", gap: false }));
  });
  await page.addInitScript(() => { Math.random = () => 0; });
  await person.goto("/about");
  await eventually("the page is on the live line", () => forum);
  const banner = page.locator(".stale-build-banner");
  assert.equal(await banner.count(), 0);
  for (const build of ["999.0@abc", "999.1@abd"]) forum.send(JSON.stringify({ t: "build", build }));
  await banner.first().waitFor();
  assert.equal(await banner.count(), 1);
  assert.match(await banner.innerText(), new RegExp(say("app.reload").slice(0, 4), "i"));
}));

test("a GIF that can't be loaded shows its words, and one that can is still", () => onAPage("more-still", async (page, person) => {
  person.allow({ method: "GET", path: /^\/api\/gifs\/none$/, status: 404 });
  const [broken] = await page.evaluate(async () => {
    const { freeze } = await import("/js/core/still-gif.js");
    const img = document.createElement("img");
    img.alt = "a dancing frog";
    document.querySelector("main").replaceChildren(img);
    const failed = new Promise((resolve) => { img.addEventListener("error", () => setTimeout(resolve)); });
    img.src = "/api/gifs/none";
    freeze(img);
    const hidden = img.className;
    await failed;
    return [[hidden, img.className]];
  });
  assert.notEqual(broken[0], "", "hidden while it loads");
  assert.equal(broken[1], "", "its words stay hidden");
}));
