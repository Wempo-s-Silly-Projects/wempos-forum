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

// WemposClaude as the automod, for real: a post it's sure about is hidden, its
// author is told a bot did it, and an admin puts it back for good. There is no
// AI on this machine; a card number (a bank's made-up test one) needs none.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { deskGo, openDesk, say, seeNotification, seeStatus } from "./admin-kit.js";
import { BASE_URL, closeBrowser } from "./browser.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { asks, look, newMember, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs, saves } from "./kit.js";

after(closeBrowser);

const UNHIDE = /^\/api\/admin\/posts\/unhide$/;
const minuteJobs = () => firstAnswer(`${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
const visibilityOf = async (id) => (await look("SELECT visibility FROM posts WHERE id = ?", id))[0].visibility;

test("a post WemposClaude hides says why to admins and its author, and stays up once an admin puts it back", async () => {
  const [owner, admin, author] = [await openOwner(), await openAdmin(), await newMember("automod")];
  await withPeople("wemposclaude-automod", [owner, admin, author.person], async () => {
    await owner.goto("/about");
    const { modules } = await asks(owner, "GET", "/api/admin/modules");
    const wanted = ["lookout", "wemposclaude-automod"].map((id) => modules.find((entry) => entry.id === id));
    try {
      for (const { id } of wanted) await asks(owner, "PUT", "/api/admin/modules", { id, enabled: true });
      const fine = await postAs(author.person, unique("a perfectly fine post about frogs"));
      const body = `${unique("card")} 4111 1111 1111 1111 is my card`;
      const id = await postAs(author.person, body);
      await author.person.goto("/");
      // It reads 40 posts a minute, and other checks may have left more than that.
      await eventually("the post is hidden", async () => {
        await minuteJobs();
        return await visibilityOf(id) === "hidden";
      });
      assert.equal(await visibilityOf(fine), "public");
      await seeNotification(author.person, say("wemposclaudeHide.notification"));

      await openDesk(admin, "admin_c", "/admin/automod");
      const entry = admin.page.locator(".automod-entry", { hasText: author.username });
      await entry.getByText("WemposClaude: ").waitFor();
      assert.match(await entry.innerText(), /hidden until an admin decides/);
      assert.doesNotMatch(await entry.innerText(), /4111/, "the number itself isn't repeated");
      if (process.env.E2E_SHOTS) await admin.page.screenshot({ path: `${process.env.E2E_SHOTS}/automod.png` });

      // WemposClaude's hold is somebody else's, so letting go of it takes a reason.
      admin.allow({ method: "POST", path: UNHIDE, status: 409 });
      await admin.write("POST", UNHIDE, () => entry.locator('[data-action="post-restore"]').click());
      const release = admin.page.locator('form[data-form="release-holds"]');
      await release.locator("input[type=checkbox]").check();
      await release.locator("input[name=reason]").fill("it's a bank's test number");
      if (process.env.E2E_SHOTS) await admin.page.screenshot({ path: `${process.env.E2E_SHOTS}/release.png` });
      await saves(admin, "letting go of WemposClaude's hold", "POST", UNHIDE, () => release.locator('button[type="submit"]').click());
      await seeStatus(admin, "admin.msg.restored.one", { count: 1 });
      assert.equal(await visibilityOf(id), "public");

      await minuteJobs();
      await deskGo(admin, "/admin/automod");
      assert.equal(await visibilityOf(id), "public", "it doesn't hide what an admin let stand");
    } finally {
      for (const { id, enabled } of wanted.toReversed()) await asks(owner, "PUT", "/api/admin/modules", { id, enabled });
    }
  });
});
