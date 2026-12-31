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

// Bugs the staff's desk once had, so they can't come back: what a hidden post
// still answered, holds nobody may let go of, a banned admin who still could
// ban, and where the keyboard is after a row of a list is gone.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { focusIsOn } from "./deep-page1-kit.js";
import { draw, isRefused, lastSent, onAPlayedPage, textsOf } from "./deep-page2-kit.js";
import { takesDown } from "./deep-past-kit.js";
import { DAY, asks, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs, replyAs } from "./kit.js";
import { turnOnTwoSteps } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const UNHIDE = "/api/admin/posts/unhide";

test("a hidden post takes no reports, a hidden reply no longer lifts its post, and some holds stay whatever is ticked", async () => {
  const [author, reporter, admin, owner] = [await newMember("pasthidden"), await newMember("pastreporter"), await openAdmin(), await openOwner()];
  await withPeople("past-holds", [author.person, reporter.person, admin, owner], async () => {
    const post = (words) => postAs(author.person, unique(words));
    const [hidden, root, taken, clocked, decided] = [await post("nobody sees this"), await post("quiet topic"), await post("a case took it"), await post("the clock took it"), await post("the owner removed it for good")];
    for (const id of [hidden, clocked, decided]) await takesDown(admin, reporter.person, id);
    await isTold(reporter.person, 404, "", "POST", `/api/posts/${hidden}/reports`, { reason: "i can't even see it" });
    assert.equal((await look("SELECT id FROM reports WHERE post_id = ?", hidden)).length, 1, "only the one it was hidden for");

    const reply = await replyAs(author.person, root, unique("a loud reply"));
    await changeRows(["UPDATE posts SET created_at = ? WHERE id = ?", now() - DAY, root]);
    await takesDown(admin, reporter.person, reply);
    const [{ quiet }] = await look("SELECT last_activity_at < ? AS quiet FROM posts WHERE id = ?", now() - DAY / 2, root);
    assert.equal(Number(quiet), 1, "the post still sits where the hidden reply put it");

    // A case's hold goes with the case, and the removal clock's with its request.
    await asks(admin, "POST", "/api/admin/cases", {
      username: author.username, outcome: "removal", removeContent: true, infractions: [{ reason: "spam", severity: "light", contentKind: "post", contentId: taken }],
    }, 201);
    await changeRows(["UPDATE mod_holds SET released_at = ? WHERE target_id IN (?, ?)", now(), clocked, decided],
      ["INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) VALUES ('post', ?, 'staff', ?, ?)", decided, -decided, now()],
      ["INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) VALUES ('post', ?, 'automod', ?, ?)", clocked, -1000 - clocked, now()]);
    for (const held of [taken, clocked, decided]) {
      for (const person of [admin, owner]) {
        const [{ holds: [hold] }] = (await asks(person, "POST", UNHIDE, { ids: [held] }, 409)).stillHeld;
        assert.equal(hold.mayRelease, false, `${person.name} is offered a ${hold.holderKind} hold`);
        await asks(person, "POST", UNHIDE, { ids: [held], release: [hold.id], reason: "please" }, 409);
      }
      await asks(reporter.person, "GET", `/api/posts/${held}`, undefined, 404);
    }
  });
});

test("the desk's own addresses say no to the wrong method and to posts that aren't there", async () => {
  const [admin, owner] = [await openAdmin(), await openOwner()];
  await withPeople("past-no", [admin, owner], async () => {
    await isTold(admin, 405, "that doesn't work here.", "PATCH", "/api/admin/move-board", {});
    const { id } = await asks(admin, "POST", "/api/take-it-down", {
      locations: "/posts/1", actingFor: "self", goodFaith: true, signature: "Sam Signer", contact: "someone@example.com",
    }, 201);
    await isTold(owner, 404, "couldn't find post 999999999.", "POST", `/api/admin/take-it-down/${id}/remove`, { postIds: [999_999_999] });
    await asks(owner, "POST", `/api/admin/take-it-down/${id}/decline`);
  });
});

test("an admin who gets banned can't ban anybody any more", async () => {
  const [staff, target] = [await newMember("pastadmin"), await newMember("pasttarget")];
  await withPeople("past-banned-admin", [staff.person, target.person], async () => {
    await turnOnTwoSteps(staff.person);
    await changeRows(["UPDATE users SET role = 'moderator' WHERE id = ?", staff.id]);
    try {
      const ban = ["POST", `/api/admin/users/${target.id}/bans`, { reason: "for a test", expiresAt: now() + DAY }];
      await changeRows(["INSERT INTO bans (user_id, reason, created_at, created_by, expires_at) VALUES (?, 'for a test', ?, ?, ?)", staff.id, now(), target.id, now() + DAY]);
      await asks(staff.person, ...ban, 403);
      assert.deepEqual(await look("SELECT id FROM bans WHERE user_id = ?", target.id), []);
      // Nor write anything the whole forum reads.
      const { rules } = await asks(staff.person, "GET", "/api/rules");
      for (const [method, path, body] of [["POST", "/api/rules", { rules }], ["PUT", "/api/admin/filter", {}], ["POST", "/api/admin/filter/entries", {}], ["POST", "/api/admin/branding", []]]) {
        await isTold(staff.person, 403, "", method, path, body);
      }
      await changeRows(["UPDATE bans SET revoked_at = ? WHERE user_id = ?", now(), staff.id]);
      await asks(staff.person, ...ban, 201);
    } finally {
      await changeRows(["UPDATE users SET role = 'member' WHERE id = ?", staff.id]);
    }
  });
});

test("lists on the desk keep the keyboard, and a post only a case holds says which case", async () => {
  let words = [{ action: "block", word: "one" }, { action: "block", word: "two" }];
  let holds = [];
  let mayAnswer = Promise.resolve();
  await onAPlayedPage("past-desk-parts", async ({ method, path }) => {
    if (path.startsWith("/api/admin/watched-words")) {
      if (method !== "GET") await mayAnswer;
      return { words };
    }
    return path === "/api/admin/posts/unhide" ? [409, { error: "still held", stillHeld: holds }] : undefined;
  }, async (page, asked) => {
    await draw(page, "desk/word-lists", "watchedWords", { words });
    const list = page.locator(".watched-words-list");
    const remove = list.getByRole("button", { name: say("watchedWords.remove") });
    let answer;
    const slowly = async () => {
      mayAnswer = new Promise((done) => { answer = done; });
      await remove.first().focus();
      await page.keyboard.press("Enter");
      await eventually("the pressed button lets go of the keyboard", () => page.evaluate(() => document.activeElement === document.body));
    };
    await slowly();
    words = [words[1]];
    answer();
    await eventually("the row is gone", async () => await remove.count() === 1);
    await eventually("the keyboard is still in the list", () => focusIsOn(list));
    // Somebody who went on to type isn't pulled back.
    await slowly();
    const field = page.locator(".watched-words-form [name=word]");
    await field.focus();
    words = [];
    answer();
    await list.getByText(say("watchedWords.none")).waitFor();
    assert.equal(await focusIsOn(field), true, "the list took the keyboard back");

    const log = [{ action: "hide", stillHidden: true, targetId: 70, target: { username: "odd_one" }, reason: "word list", createdAt: "2026-04-05T06:07:08Z" }];
    const held = async (these) => {
      holds = [{ postId: 70, holds: these }];
      await draw(page, "desk/reports", "automod", { actions: log });
      await page.locator("[data-action=post-restore]").click();
      await isRefused(page, "still held");
    };
    const release = page.locator(".release-holds");
    await held([{ id: 9, holderKind: "case", mayRelease: false }]);
    await release.locator("p").first().waitFor();
    assert.deepEqual(await textsOf(release.locator("p")), [say("desk.holds.caseHold", { id: 9 })], "why nothing can be ticked");
    assert.equal(await release.locator("input, button").count(), 0);
    // Only what this person may let go of has a box.
    await held([{ id: 3, holderKind: "staff", mayRelease: true }, { id: 5, holderKind: "owner", mayRelease: false }]);
    await release.locator("input[type=checkbox]").first().waitFor();
    assert.equal(await release.locator("input[type=checkbox]").count(), 1);
    assert.equal(await release.getByLabel(say("desk.holds.hold", { kind: "staff", id: 3 })).count(), 1);
    assert.equal(lastSent(asked)[0], `POST ${UNHIDE}`);
  });
});
