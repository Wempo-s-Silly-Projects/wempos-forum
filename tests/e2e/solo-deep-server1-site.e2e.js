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

// Switches for the whole forum, put back after each check: the post on top of
// every page, the forum's name, the word list, the lock on the door and the
// count of visits.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { asks, isTold, look, newMember, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

test("the banner goes up and comes down again", async () => {
  const [admin, member] = [await openAdmin(), await newMember("ubanner")];
  await withPeople("deep-server1-banner", [admin, member.person], async () => {
    const word = unique("banner");
    const [post] = await putPosts([{ by: member.id, body: `${word} read this` }]);
    const shown = async () => (await asks(member.person, "GET", "/api/banner")).banner;
    try {
      await asks(admin, "PUT", "/api/admin/banner", { postId: post });
      assert.deepEqual(await shown(), { postId: post, author: member.username, excerpt: `${word} read this` });
    } finally {
      await asks(admin, "DELETE", "/api/admin/banner");
    }
    assert.equal(await shown(), null, "taken down is gone");
  });
});

test("the forum's name is one line, and the word list wants something to add and has an end", async () => {
  const owner = await openOwner();
  await withPeople("deep-server1-texts", [owner], async () => {
    const { saved } = await asks(owner, "GET", "/api/branding");
    const { words } = await asks(owner, "GET", "/api/admin/filter");
    try {
      await isTold(owner, 400, "single line", "POST", "/api/admin/branding", { ...saved, name: "two\nlines" });
      await isTold(owner, 400, "at least one entry", "POST", "/api/admin/filter/entries", { entries: " \n , " });
      await isTold(owner, 413, "256 KiB", "PUT", "/api/admin/filter", { words: "x".repeat(256 * 1024 + 1) });
      assert.deepEqual((await asks(owner, "GET", "/api/branding")).saved, saved);
      assert.equal((await asks(owner, "GET", "/api/admin/filter")).words, words);
    } finally {
      await asks(owner, "POST", "/api/admin/branding", saved);
      if ((await asks(owner, "GET", "/api/admin/filter")).words !== words) await asks(owner, "PUT", "/api/admin/filter", { words });
    }
  });
});

test("during maintenance a signed-in admin is out too, but may still ask who they are, or no legal page would draw", async () => {
  const [owner, admin] = [await openOwner(), await openAdmin()];
  await withPeople("deep-server1-maintenance", [owner, admin], async () => {
    await owner.goto("/about");
    const ask = async (person, path) => (await firstAnswer(`${BASE_URL}${path}`, { person })).status;
    const who = (person) => ask(person, "/api/session");
    assert.equal(await who(admin), 200);
    try {
      await asks(owner, "PUT", "/api/admin/maintenance", { enabled: true });
      assert.deepEqual([await who(admin), await who(owner), await who(null)], [200, 200, 200]);
      assert.deepEqual([await ask(admin, "/api/posts"), await ask(owner, "/api/posts"), await ask(null, "/api/posts")], [503, 200, 503], "only the owner gets in");
    } finally {
      await asks(owner, "PUT", "/api/admin/maintenance", { enabled: false });
    }
    assert.equal(await who(admin), 200);
  });
});

test("visits: where people came from is counted, but never from the forum itself, nor for who asked not to be", async () => {
  const [owner, admin] = [await openOwner(), await openAdmin()];
  await withPeople("deep-server1-visits", [owner, admin], async () => {
    await owner.goto("/about");
    const { modules } = await asks(owner, "GET", "/api/admin/modules");
    const before = modules.find(({ id }) => id === "analytics").enabled;
    const host = (name) => `${unique(name).replaceAll("_", "-").toLowerCase()}.example`;
    const [counted, secret, robot] = [host("counted"), host("secret"), host("robot")];
    try {
      await asks(owner, "PUT", "/api/admin/modules", { id: "analytics", enabled: true });
      const agent = { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0" };
      const visit = async (referer, more = {}) => {
        assert.equal((await firstAnswer(`${BASE_URL}/rules`, { headers: { ...agent, referer, ...more } })).status, 200);
      };
      await visit(`https://${secret}/`, { dnt: "1" });
      await visit(`https://${robot}/`, { "user-agent": "somebot/1.0" });
      await visit(`${BASE_URL}/tags`);
      await visit(`https://${counted}/some/page?who=me`);
      await visit(`https://${counted}/other`);
      // The numbers are saved about once a minute; the timer does it by hand.
      await firstAnswer(`${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
      const own = new URL(BASE_URL).hostname;
      await eventually("the visits are saved", async () => (await look("SELECT 1 FROM referrer_counts WHERE referrer_host = ?", counted)).length > 0);
      const saved = await look("SELECT referrer_host, views FROM referrer_counts WHERE referrer_host IN (?, ?, ?, ?)", counted, secret, robot, own);
      assert.deepEqual(saved, [{ referrer_host: counted, views: 2 }]);
    } finally {
      await asks(owner, "PUT", "/api/admin/modules", { id: "analytics", enabled: before });
    }
  });
});
