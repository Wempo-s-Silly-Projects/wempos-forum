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

// Bugs the desk's optional tools once had, so they can't come back: wrong
// methods, a full list of whispers, timers in the past and on hidden posts, and
// whose "i accept" counts.
/* global MutationObserver */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { staffControl } from "./admin-kit.js";
import { closeBrowser } from "./browser.js";
import { DAY, HOUR, asks, isTold, newMember, now, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { postAs, replyAs, saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const NO = "that doesn't work here.";

test("moving replies and whispers: a clear no to the wrong method, and fifty whispers are enough", async () => {
  const [author, admin] = [await newMember("pasttools"), await openAdmin()];
  await withPeople("past-whispers", [author.person, admin], async () => {
    const post = await postAs(author.person, unique("whisper here"));
    await isTold(admin, 405, NO, "GET", "/api/admin/move-reply");
    await isTold(admin, 405, NO, "PATCH", "/api/whispers", {});
    const { id } = await asks(admin, "POST", "/api/whispers", { rootId: post, body: "the first one" }, 201);
    await isTold(admin, 405, NO, "PATCH", `/api/whispers/${id}`, {});
    await changeRows([
      "INSERT INTO whispers (root_id, author_id, body, created_at) SELECT ?, author_id, 'one more', created_at FROM whispers, json_each(?) WHERE whispers.id = ?",
      post, JSON.stringify(Array(49).fill(0)), id,
    ]);
    await isTold(admin, 409, "this thread already has 50 whispers.", "POST", "/api/whispers", { rootId: post, body: "one too many" });
    assert.equal((await asks(admin, "GET", `/api/whispers?root=${post}`)).whispers.length, 50);
    await asks(admin, "DELETE", `/api/whispers/${id}`);
    await asks(admin, "POST", "/api/whispers", { rootId: post, body: "room again" }, 201);
  });
});

test("timers: never in the past, quiet about a hidden post, and the field is empty once it says saved", async () => {
  const [author, reader, admin] = [await newMember("pasttimer"), await newMember("pasttimeread"), await openAdmin()];
  await withPeople("past-timers", [author.person, reader.person, admin], async () => {
    const post = await postAs(author.person, unique("closing soon"));
    const reply = await replyAs(author.person, post, unique("no timer on me"));
    const timer = (id, kind = "close") => `/api/admin/post-timers?post=${id}&kind=${kind}`;
    for (const at of [now() - HOUR, now() + 20]) await isTold(admin, 400, "at least a minute from now", "PUT", timer(post), { at });
    await isTold(admin, 400, "within a year", "PUT", timer(post), { at: now() + 400 * DAY });
    await isTold(admin, 400, "not a reply", "PUT", timer(reply), { at: now() + DAY });

    const page = admin.page;
    await admin.goto(`/posts/${post}`);
    const panel = page.locator("details.post-timers").first();
    await panel.waitFor({ state: "attached" });
    if (!(await panel.isVisible())) await staffControl(admin, post, "details.post-timers");
    await panel.locator("summary").click();
    await panel.getByRole("button", { name: say("postTimers.inDay") }).click();
    // What the field holds at the very moment it says so.
    const atSaved = panel.evaluate((node, words) => new Promise((tell) => {
      const status = node.querySelector(".post-timers-status");
      new MutationObserver(() => {
        if (status.textContent === words) tell(node.querySelector("input").value);
      }).observe(status, { childList: true, characterData: true, subtree: true });
    }), say("postTimers.saved"));
    await saves(admin, "setting a timer", "PUT", /^\/api\/admin\/post-timers$/, () => panel.getByRole("button", { name: say("postTimers.save") }).click());
    assert.equal(await atSaved, "", "the time just saved is still in the field");

    const announced = async (person) => (await asks(person, "GET", `/api/post-timers?post=${post}`)).timers.map(({ kind }) => kind);
    assert.deepEqual(await announced(reader.person), ["close"]);
    await asks(admin, "POST", "/api/admin/bulk-hide", { ids: [post] });
    assert.deepEqual(await announced(reader.person), [], "a hidden post says when it closes");
    assert.deepEqual(await announced(admin), ["close"]);
    await asks(admin, "DELETE", timer(post));
  });
});
