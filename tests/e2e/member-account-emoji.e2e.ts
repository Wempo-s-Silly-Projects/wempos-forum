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

// Community emoji: a member sends one in, only an admin can put it live, and
// a waiting one can be taken back.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy } from "./account-kit.ts";
import { closeBrowser, type Person } from "./browser.ts";
import { freshMember, PICTURE, refused, saves } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const liveNames = async (person: Person): Promise<string[]> => {
  // The list may be a few minutes old in a browser's cache; ask past it.
  const answer = await callAs(person, "GET", `/api/emoji?fresh=${Date.now()}`);
  assert.equal(answer.status, 200);
  return (answer.data as { emoji: { name: string }[] }).emoji.map((row) => row.name);
};

test("a member sends an emoji in, an admin approves it, and another is withdrawn", async () => {
  const { person, username } = await freshMember("emo");
  await person.run("community-emoji", async () => {
    const page = person.page;
    const panel = page.locator(".community-emoji-panel");
    const tag = username.slice(-10);
    const names = { live: `e2e_a_${tag}`, gone: `e2e_b_${tag}` };
    const send = async (name: string): Promise<number> => {
      await panel.locator(".community-emoji-name").fill(name);
      await panel.locator(".community-emoji-file").setInputFiles(PICTURE);
      const made = await saves(person, `sending :${name}:`, "POST", /^\/api\/emoji$/, () => panel.locator("form button[type=submit]").click());
      await panel.getByText(say("communityEmoji.sentForReview")).waitFor();
      return Number((made.json() as { id: number }).id);
    };
    await openSettings(person, "fun");
    const liveId = await send(names.live);
    await send(names.gone);
    await openSettings(person, "fun");
    const row = (name: string) => panel.locator(".community-emoji-item", { hasText: name });
    for (const name of Object.values(names)) await row(name).filter({ hasText: say("communityEmoji.pending") }).waitFor();
    assert.ok(!(await liveNames(person)).includes(names.live), "an emoji nobody approved is live");
    await seenBy("member_a", "community-emoji-others", async (other) => {
      await refused(other, "a member approving an emoji", "POST", `/api/admin/emoji/${liveId}/approve`, {}, 403);
      await refused(other, "withdrawing somebody else's emoji", "DELETE", `/api/emoji/${liveId}`, {}, 404);
    });

    await saves(person, "withdrawing an emoji", "DELETE", /^\/api\/emoji\/\d+$/, () =>
      row(names.gone).getByRole("button", { name: say("communityEmoji.withdraw") }).click());
    await row(names.gone).waitFor({ state: "detached" });
    await seenBy("admin_c", "community-emoji-approve", async (admin) => {
      const done = await callAs(admin, "POST", `/api/admin/emoji/${liveId}/approve`);
      assert.equal(done.status, 200, JSON.stringify(done));
    });
    await openSettings(person, "fun");
    await row(names.live).filter({ hasText: say("communityEmoji.approved") }).waitFor();
    assert.equal(await row(names.gone).count(), 0, "the withdrawn emoji is back");
    const live = await liveNames(person);
    assert.ok(live.includes(names.live) && !live.includes(names.gone), `live emoji: ${live.join(", ")}`);
    await person.expectClean("the member's own emoji list");
  });
});
