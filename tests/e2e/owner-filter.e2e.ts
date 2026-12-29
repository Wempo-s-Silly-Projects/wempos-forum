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

// The word filter desk page: save the whole list, bulk-add entries, and
// prove a member's post is masked for everyone; taking the word out again
// lets it through. Only made-up words, so no other spec's posts change.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { card, freshMember } from "./kit.ts";
import { deskPage, ownerAtDesk, seeStatus } from "./owner-kit.ts";

after(closeBrowser);

const nonsense = (): string => `zq${randomBytes(4).toString("hex")}`;

// Posts from the home page's own box; returns the new post's number.
async function postFromHome(person: Person, body: string): Promise<number> {
  await person.goto("/");
  await person.page.fill("#post-create-new-body", body);
  const made = await person.write("POST", /^\/api\/posts$/, () =>
    person.page.click('form:has(#post-create-new-body) button:has-text("post message")'));
  assert.equal(made.status, 201, `posting: ${made.text}`);
  await person.expectClean("posting");
  return (made.json() as { id: number }).id;
}

test("the owner filters a word: posts with it are masked, and shown again once it's off the list", async () => {
  const { person: member } = await freshMember("filt");
  const reader = await Person.open("member_b", "member_b");
  const owner = await ownerAtDesk("owner-filter");
  const [saved, bulkOne, bulkTwo] = [nonsense(), nonsense(), nonsense()];
  try {
    await owner.run("owner-filter", async () => {
      const page = owner.page;
      const list = page.locator("#filter-list");
      const save = async (words: string): Promise<void> => {
        await list.fill(words);
        const answer = await owner.write("PUT", /^\/api\/admin\/filter$/, () =>
          page.click('form[data-form="filter-save"] button[type=submit]'));
        assert.equal(answer.status, 200, `saving the filter: ${answer.text}`);
        await seeStatus(owner, "da filter list was saved!");
        await owner.expectClean("saving the filter list");
      };
      await deskPage(owner, "filter", "word filter");
      const before = await list.inputValue();
      try {
        await save(`${before}\n${saved}`.trim());

        // Bulk add: two new entries, one the list already has.
        await page.fill("#filter-bulk", `${bulkOne}\n${bulkTwo}, ${saved}`);
        const added = await owner.write("POST", /^\/api\/admin\/filter\/entries$/, () =>
          page.click('form[data-form="filter-bulk-add"] button[type=submit]'));
        assert.equal(added.status, 200, `bulk add: ${added.text}`);
        await seeStatus(owner, "2 entries added · 1 duplicate skipped");
        await deskPage(owner, "filter", "word filter");
        const entries = (await list.inputValue()).split("\n");
        assert.deepEqual(entries.slice(-3), [saved, bulkOne, bulkTwo], "the list after a reload");
        await owner.expectClean("bulk adding to the filter");

        // A member uses two of the words; everyone sees them masked.
        const tag = nonsense();
        const id = await postFromHome(member, `${tag} hello ${saved} and ${bulkTwo} friends`);
        await reader.goto(`/posts/${id}`);
        const seen = await card(reader, id).innerText();
        assert.ok(seen.includes(tag) && seen.includes("friends"), `the rest of the post stays: ${seen}`);
        assert.ok(!seen.includes(saved) && !seen.includes(bulkTwo), `the filtered words are masked: ${seen}`);
        assert.ok(seen.includes("#"), `the mask is shown: ${seen}`);
        await reader.expectClean("reading a filtered post");
      } finally {
        await deskPage(owner, "filter", "word filter");
        await save(before);
      }
      await deskPage(owner, "filter", "word filter");
      assert.equal(await list.inputValue(), before.trimEnd(), "the old list is back");
      await owner.expectClean("putting the old filter list back");

      const id = await postFromHome(member, `after the filter ${saved}`);
      await reader.goto(`/posts/${id}`);
      await card(reader, id).getByText(`after the filter ${saved}`).waitFor();
      await reader.expectClean("reading a post with a word that's off the list");
    });
  } finally {
    await reader.close();
    await member.close();
  }
});
