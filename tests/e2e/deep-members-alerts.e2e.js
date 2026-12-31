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

// The alerts page, closely: what stacks up, what counts as unread, which day a
// thing belongs to, how many are kept, and that alerts are nobody else's.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say, seenBy, userId } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { allFine, DAY, does, HOUR, nowSeconds, reads, turnedDown } from "./deep-members-kit.js";
import { alertRow, freshMember, postAs, replyAs } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const unread = async (person) => (await reads(person, "/api/session")).unreadNotifications;
const alerts = async (person) => (await reads(person, "/api/me/notifications")).notifications;

test("replies to one post stack up, stay unread until all are read, and nobody else can read them away", async () => {
  const { person, username } = await freshMember("stack");
  await person.run("alerts-stack", async () => {
    const page = person.page;
    const me = await userId(person, username);
    const post = await postAs(person, `talk to me ${username}`);
    const replies = [];
    await seenBy("member_a", "alerts-replier", async (other) => {
      for (const word of ["first", "second", "third"]) replies.push(await replyAs(other, post, `${word} answer ${username}`));
    });
    // The same post also has an alert that isn't about a new reply.
    await changeRows(["INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) VALUES (?, ?, ?, ?, 'solved:answer')",
      me, post, replies[0], nowSeconds()]);
    assert.equal(await unread(person), 4);
    const newest = (await alerts(person)).find(({ replyId }) => replyId === replies[2]);

    const stranger = await freshMember("nosy");
    await stranger.person.run("alerts-nosy", async () => {
      await does(stranger.person, "POST", `/api/me/notifications/${newest.id}/read`);
      await does(stranger.person, "POST", `/api/me/notifications/read-thread/${post}`);
      await does(stranger.person, "POST", "/api/me/notifications/read-all");
      assert.deepEqual(await alerts(stranger.person), [], "a new member has somebody else's alerts");
    });
    assert.equal(await unread(person), 4, "somebody else marked my alerts read");

    await does(person, "POST", `/api/me/notifications/${newest.id}/read`);
    assert.equal(await unread(person), 3, "one read alert still counts");
    await person.goto("/notifications");
    const stack = page.locator(".notification-item.notification-group");
    await stack.waitFor();
    assert.equal(await stack.count(), 1, "one post, one stack");
    assert.ok((await stack.innerText()).includes(say("bell.threadGroupPreview.other", { count: "3", preview: `third answer ${username}` })), await stack.innerText());
    assert.match(await stack.getAttribute("class"), /notification-unread/, "two unread replies hide behind a read one");
    assert.equal(await alertRow(person, say("solved.notification")).count(), 1);
    await page.locator(".notifications-unread-only input").check();
    assert.ok(await stack.isVisible(), "the stack is gone from the unread ones");

    await person.write("POST", new RegExp(`/read-thread/${post}$`), () => stack.click());
    await page.waitForURL(new RegExp(`/posts/${post}`));
    await allFine(person, "opening a stack of replies");
    const after = await alerts(person);
    assert.deepEqual(after.filter(({ read }) => !read).map(({ label }) => label), ["solved:answer"], "opening the replies reads exactly the replies");
    assert.equal(await unread(person), 1);
    await person.goto("/notifications");
    assert.doesNotMatch(await stack.getAttribute("class"), /notification-unread/);
    await person.write("POST", /\/read-all$/, () => page.getByRole("button", { name: say("bell.markAllRead") }).click());
    await page.locator(".notification-unread").first().waitFor({ state: "detached" });
    assert.equal(await unread(person), 0);
    await page.reload();
    await stack.waitFor();
    assert.equal(await page.locator(".notification-unread").count(), 0, "unread again after a reload");
    await allFine(person, "reading everything");
  });
});

test("alerts sit under their day, and the unread switch leaves only days with something unread", async () => {
  const { person, username } = await freshMember("days");
  await person.run("alerts-days", async () => {
    const page = person.page;
    const me = await userId(person, username);
    const midnight = Math.floor(Date.now() / 1000 / DAY) * DAY;
    // Seen at noon, whatever time it is here.
    await page.clock.setFixedTime(new Date((midnight + 12 * HOUR) * 1000));
    const rows = [["old", midnight - 5 * DAY, false], ["just earlier", midnight - DAY - 60, true], ["early yesterday", midnight - DAY + 60, true],
      ["late yesterday", midnight - 60, true], ["this morning", midnight + 60, false]];
    await changeRows(...rows.map(([label, at, read]) =>
      ["INSERT INTO notifications (user_id, created_at, read_at, label) VALUES (?, ?, ?, ?)", me, at, read ? at : null, label]));
    await person.goto("/notifications");
    const list = page.locator(".notifications-panel :is(.notification-day, .notification-item):visible");
    await alertRow(person, "this morning").waitFor();
    const seen = async () => (await list.allInnerTexts()).map((line) => line.split("\n").join(" "));
    const lines = await seen();
    const at = (words) => lines.findIndex((line) => line.includes(words));
    const order = [at(say("bell.dayToday")), at("this morning"), lines.indexOf(say("bell.dayYesterday")), at("late yesterday"),
      at("early yesterday"), lines.indexOf(say("bell.dayEarlier")), at("just earlier"), at("old")];
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 7], JSON.stringify(lines));

    const box = page.locator(".notifications-unread-only input");
    await box.check();
    assert.equal(await list.count(), 4, `only the unread ones and their days: ${JSON.stringify(await seen())}`);
    assert.ok(await alertRow(person, "this morning").isVisible() && await alertRow(person, "old").isVisible(), "an unread alert is hidden");
    assert.equal(await page.locator('.notification-day[data-day="yesterday"]').isVisible(), false, "a day with nothing under it");
    assert.equal(await page.locator(".notifications-unread-empty").isVisible(), false);
    await box.uncheck();
    assert.equal(await list.count(), 8);

    await changeRows(["UPDATE notifications SET read_at = created_at WHERE user_id = ?", me]);
    await page.reload();
    await box.check();
    await page.locator(".notifications-unread-empty", { hasText: say("bell.noUnread") }).waitFor();
    assert.equal(await list.count(), 0);
    await allFine(person, "the unread switch");
  });
});

test("the newest 50 alerts are kept, and only real kinds can be muted", async () => {
  const { person, username } = await freshMember("many");
  await person.run("alerts-many", async () => {
    const me = await userId(person, username);
    await changeRows(["WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 53) " +
      "INSERT INTO notifications (user_id, created_at, label) SELECT ?, ?, 'tip number ' || i FROM n", me, nowSeconds()]);
    const kept = await alerts(person);
    assert.equal(kept.length, 50);
    assert.deepEqual([kept[0].label, kept.at(-1).label], ["tip number 53", "tip number 4"]);
    const post = await postAs(person, `one more ${username}`);
    await seenBy("member_a", "alerts-one-more", async (other) => { await replyAs(other, post, "one more reply"); });
    const [{ rows: [{ n }] }] = await changeRows(["SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?", me]);
    assert.equal(n, 50, "older alerts are cleared away when a new one comes");
    assert.equal((await alerts(person))[0].targetPostId, post);

    await does(person, "PUT", "/api/me/notification-prefs", { muted: ["mention", "reply", "reply"] });
    await turnedDown(person, "muting a kind there isn't", "PUT", "/api/me/notification-prefs", { muted: ["reply", "everything"] }, 400, "that kind of notification can't be muted.");
    assert.deepEqual((await reads(person, "/api/me/notification-prefs")).muted, ["reply", "mention"], "a refused list changed something");
    await allFine(person, "muting kinds");
  });
});
