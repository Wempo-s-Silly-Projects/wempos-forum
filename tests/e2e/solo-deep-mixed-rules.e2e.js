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

// Two rules for the whole forum, from the side nobody looks at: hidden
// profiles for a member who gets a directory of their own (they're apart from
// somebody), and reports that have to be claimed by whoever decides.
// They run alone.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { asks, bells, isTold, newMember, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs } from "./kit.js";
import { withSettings } from "./visitor-kit.js";

after(closeBrowser);

test("a hidden profile stays out of the directory of a member who blocked somebody, too", async () => {
  const start = unique("dm").slice(0, 9);
  const people = [];
  for (const letter of ["a", "b", "c", "d"]) people.push(await newMember(`${start}${letter}`));
  const [viewer, hider, blocked, open] = people;
  await withPeople("hidden-and-apart", people.map(({ person }) => person), () => withSettings({ allow_users_to_hide_profile: true }, async () => {
    await asks(hider.person, "PUT", "/api/me/hide-profile", { hidden: true });
    await asks(viewer.person, "POST", `/api/users/${blocked.id}/block`);
    const listed = async ({ person }) => (await asks(person, "GET", `/api/user-directory?name=${start}&order=joined`)).members.map(({ username }) => username).sort();
    const names = (...some) => some.map(({ username }) => username).sort();
    assert.deepEqual(await listed(viewer), names(viewer, open));
    assert.deepEqual(await listed(hider), names(viewer, hider, blocked, open), "you see yourself");
    assert.deepEqual(await listed(open), names(viewer, blocked, open));
  }));
});

test("when reports must be claimed, only the one who claimed it decides", async () => {
  const [author, reporter, admin, owner] = [await newMember("claimed"), await newMember("reporter"), await openAdmin(), await openOwner()];
  await withPeople("claimed-by-another", [owner, admin, author.person, reporter.person], () => withSettings({ reviewable_claiming: "required" }, async () => {
    const post = await postAs(author.person, unique("reported"));
    const reason = unique("look at this");
    await asks(reporter.person, "POST", `/api/posts/${post}/reports`, { reason }, 201);
    const mine = async () => (await asks(admin, "GET", "/api/admin/reports")).reports.find((report) => report.reason === reason);
    const { id } = await mine();
    const [claim, resolve] = [`/api/admin/reports/${id}/claim`, `/api/admin/reports/${id}/resolve`];
    await isTold(admin, 409, "claim this report first", "POST", resolve, { action: "dismiss" });
    await asks(owner, "POST", claim);
    await isTold(admin, 409, "claim this report first", "POST", resolve, { action: "dismiss" });
    assert.equal((await mine()).claiming, "required");
    await asks(owner, "DELETE", claim);
    await asks(admin, "POST", claim);
    await asks(admin, "POST", resolve, { action: "dismiss" });
    assert.equal(await mine(), undefined, "a decided report is still waiting");
    await isTold(owner, 404, "couldn't find that open report", "POST", resolve, { action: "dismiss" });
  }));
});

test("switching something off that starts on, or setting a number to nothing, is kept and does what it says", async () => {
  const [owner, writer] = [await openOwner(), await newMember("suggests")];
  await withPeople("off-and-zero", [owner, writer.person], async () => {
    const [post] = [await postAs(writer.person, unique("read more")), await postAs(writer.person, unique("another one"))];
    const suggested = async () => (await asks(writer.person, "GET", `/api/posts/${post}/suggested`)).posts.length;
    const joins = async () => {
      const { person, id } = await newMember("greeted");
      await person.close();
      return id;
    };
    const saved = async () => {
      const { settings } = await asks(owner, "GET", "/api/admin/settings");
      return ["send_welcome_message", "suggested_topics"].map((key) => settings.find((entry) => entry.key === key)).map(({ value, changed }) => [value, changed]);
    };
    assert.deepEqual(await saved(), [[true, false], [5, false]]);
    assert.ok(await suggested() > 0);
    const greeted = await joins();
    await eventually("a new member isn't welcomed", async () => await bells(greeted, "welcome:%") === 1);
    await withSettings({ send_welcome_message: false, suggested_topics: 0 }, async () => {
      assert.deepEqual(await saved(), [[false, true], [0, true]]);
      assert.equal(await suggested(), 0, "none means none");
      assert.equal(await bells(await joins(), "welcome:%"), 0, "the welcome is off");
    });
    assert.deepEqual(await saved(), [[true, false], [5, false]], "back to how it started");
  });
});
