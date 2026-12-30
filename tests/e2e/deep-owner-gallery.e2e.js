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

// The picture gallery on the show & tell board: whose pictures are in it, in
// which order, and what a tile says.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { say, seenBy } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { idsOf, putPosts } from "./deep-read-kit.js";
import { asks, inOrder, newMember, now, unique, withPeople } from "./deep-staff-kit.js";
import { freshPicture } from "./owner-kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const GALLERY = "/api/traditions/showcase";

// Setup: a picture on a post, as if it had been sent and looked at already.
async function picture(post, by, status = "approved") {
  const id = randomUUID();
  await changeRows(
    ["INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/gif', 'one', ?, ?)", id, post, by, now(), status, id],
    [`INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, ?, 0, x'${freshPicture().buffer.toString("hex")}')`, id, status],
  );
  return id;
}

test("the gallery has approved pictures from show & tell only, newest first, and never from a blocked, hidden or banned post", async () => {
  const [me, other, banned] = [await newMember("artist"), await newMember("rival"), await newMember("bannedart")];
  await withPeople("the gallery", [me.person, other.person, banned.person], async () => {
    const title = unique("a drawing");
    const show = (by, body, more = {}) => ({ by, body, board: "showcase", ...more });
    const posts = await putPosts([show(me.id, title), show(me.id, "second drawing"), show(me.id, "still waiting"), show(me.id, "hidden drawing", { hidden: true }),
      { by: me.id, body: "a picture elsewhere", board: "help" }, show(banned.id, "from a banned member"), show(me.id, "no picture at all")]);
    const [first, second, waiting, hidden, elsewhere, fromBanned] = posts;
    const cover = await picture(first, me.id);
    for (const post of [second, hidden, elsewhere, fromBanned]) await picture(post, post === fromBanned ? banned.id : me.id);
    await picture(waiting, me.id, "pending");
    await changeRows(["INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'made for a check', ?)", banned.id, now()]);

    // The artist's own view is no different: not even they see their hidden or waiting one here.
    for (const person of [me.person, other.person]) {
      const { items } = await asks(person, "GET", GALLERY);
      assert.deepEqual(idsOf(items).filter((id) => posts.includes(id)), [second, first], `the gallery for ${person.name}`);
      inOrder(idsOf(items), [second, first], "the newest first");
      const tile = items.find(({ id }) => Number(id) === first);
      assert.deepEqual([tile.authorName, tile.body, tile.image], [me.username, title, { id: cover, version: "one", mime: "image/gif" }]);
    }
    const { page } = other.person;
    await other.person.goto("/c/showcase");
    const tile = page.locator(`.gallery-tile[href="/posts/${first}"]`);
    await tile.waitFor();
    assert.equal(await tile.locator(".gallery-caption").innerText(), title);
    assert.equal(await tile.locator(".gallery-author").innerText(), me.username);
    await tile.getByRole("img", { name: say("traditions.galleryAlt", { title }) }).waitFor();
    for (const id of [waiting, hidden, elsewhere, fromBanned]) assert.equal(await page.locator(`.gallery-tile[href="/posts/${id}"]`).count(), 0);
    await tile.click();
    await page.waitForURL((url) => url.pathname === `/posts/${first}`);
    await other.person.settle();
    await other.person.goto("/about");

    // A block works both ways, and only between the two of them.
    await changeRows(["INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", me.id, other.id, now()]);
    assert.equal(idsOf((await asks(other.person, "GET", GALLERY)).items).includes(first), false, "somebody who was blocked still sees them");
    await seenBy("member_b", "gallery-for-others", async (person) => {
      await person.goto("/about");
      assert.ok(idsOf((await asks(person, "GET", GALLERY)).items).includes(first));
    });
  });
});
