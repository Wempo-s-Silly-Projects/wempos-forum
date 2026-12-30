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

// Settings behind optional features, closely: how many keys, whose keys, what
// a private answer says about itself, and the menu links that are left.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { allFine, does, reads, turnedDown } from "./deep-members-kit.js";
import { freshMember, saves } from "./kit.js";

after(closeBrowser);

// The way a script calls: no cookies, only the key.
const withKey = (person, path, token) => person.page.evaluate(async ({ path, token }) => {
  const answer = await fetch(path, { credentials: "omit", headers: { authorization: `Bearer ${token}` } });
  await answer.arrayBuffer(); // see statusAt in kit.js
  return answer.status;
}, { path, token });

test("five keys fit, each does only what it may, says when it was used, and is only its owner's to delete", async () => {
  const { person } = await freshMember("fivekeys");
  const other = await freshMember("nokeys");
  await person.run("five-keys", async () => {
    try {
      const make = (name, scopes = ["whoami"]) => does(person, "POST", "/api/api-keys", { name, scopes }, 201);
      const first = await make("key 1");
      for (let i = 2; i <= 5; i += 1) await make(`key ${i}`, ["unread"]);
      await turnedDown(person, "a sixth key", "POST", "/api/api-keys", { name: "key 6", scopes: ["whoami"] }, 409, "you already have 5 keys. delete one first.");
      const listed = async () => (await reads(person, "/api/api-keys")).keys;
      assert.deepEqual((await listed()).map(({ name, lastUsedAt }) => [name, lastUsedAt]), [5, 4, 3, 2, 1].map((i) => [`key ${i}`, null]));

      person.allow({ method: "GET", path: /^\/api\/key\/unread$/, status: 403 });
      assert.equal(await withKey(person, "/api/key/unread", first.token), 403, "a key does what it wasn't made for");
      assert.equal(await withKey(person, "/api/key/whoami", first.token), 200);
      const used = (await listed()).filter(({ lastUsedAt }) => lastUsedAt);
      assert.deepEqual(used.map(({ name }) => name), ["key 1"], "the list doesn't say which key was used");
      assert.ok(Math.abs(Date.parse(used[0].lastUsedAt) - Date.now()) < 120_000);

      await turnedDown(other.person, "deleting somebody else's key", "DELETE", `/api/api-keys/${first.id}`, {}, 404, "couldn't find that key.");
      assert.equal(await withKey(person, "/api/key/whoami", first.token), 200, "somebody else deleted my key");
      await does(person, "DELETE", `/api/api-keys/${first.id}`);
      await make("key 6");
      assert.equal((await listed()).length, 5);
      await turnedDown(person, "a key for nothing", "POST", "/api/api-keys", { name: "none", scopes: ["everything"] }, 400);
      await allFine(person, "five keys");
    } finally {
      await other.person.close();
    }
  });
});

test("a private question says so, and a dropdown takes only its own answers", async () => {
  const { person, username } = await freshMember("asked");
  const tag = username.slice(-6);
  const labels = { secret: `sock size ${tag}`, pick: `pet ${tag}` };
  const ids = {};
  await seenBy("owner", "questions-setup", async (owner) => {
    for (const [name, field] of [["secret", { kind: "text", showOnProfile: false }], ["pick", { kind: "dropdown", options: ["cat", "dog"] }]]) {
      ids[name] = (await does(owner, "POST", "/api/admin/user-fields", { label: labels[name], ...field }, 201)).id;
    }
  });
  try {
    await person.run("questions", async () => {
      await openSettings(person, "profile");
      const field = (label) => person.page.locator(".about-me-field", { hasText: label });
      await field(labels.secret).waitFor();
      assert.equal(await field(labels.secret).locator("small").innerText(), say("userFields.private"));
      assert.equal(await field(labels.pick).locator("small").count(), 0, "a shared answer is called private");
      await turnedDown(person, "an answer that isn't on the list", "PUT", "/api/me/user-fields", { values: { [ids.pick]: "horse" } }, 400, "doesn't take that answer.");
      await does(person, "PUT", "/api/me/user-fields", { values: { [ids.pick]: "dog" } });
      assert.equal((await reads(person, "/api/me/user-fields")).values[ids.pick], "dog");
      await allFine(person, "answering questions");
    });
  } finally {
    await seenBy("owner", "questions-cleanup", async (owner) => {
      for (const id of Object.values(ids)) await does(owner, "DELETE", `/api/admin/user-fields/${id}`);
    });
  }
});

test("removing one of your menu links leaves the other", async () => {
  const { person } = await freshMember("links");
  await person.run("two-links", async () => {
    const panel = person.page.locator(".menu-links-panel");
    for (const label of ["corner one", "corner two"]) await does(person, "POST", "/api/sidebar-links", { scope: "mine", label, href: "/bookmarks" }, 201);
    await openSettings(person, "appearance");
    const labels = panel.locator(".menu-links-label");
    await labels.first().waitFor();
    assert.deepEqual(await labels.allInnerTexts(), ["corner one", "corner two"]);
    await saves(person, "removing a menu link", "DELETE", /^\/api\/sidebar-links\/\d+$/, () =>
      panel.getByRole("button", { name: say("sidebarLinks.removeNamed", { label: "corner one" }) }).click());
    await panel.locator(".menu-links-count", { hasText: say("sidebarLinks.count", { count: "1", max: "10" }) }).waitFor();
    assert.deepEqual(await labels.allInnerTexts(), ["corner two"]);
    await allFine(person, "one link left");
  });
});
