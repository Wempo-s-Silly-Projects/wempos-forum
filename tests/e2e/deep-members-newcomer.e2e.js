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

// The welcome cards a new member gets, day by day: one a day, never one they
// put away, none once they're switched off, and nothing left after signing out.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, userId } from "./account-kit.js";
import { BASE_URL, closeBrowser } from "./browser.js";
import { allFine, DAY, does, HOUR, nowSeconds, reads } from "./deep-members-kit.js";
import { eventually, freshMember, postAs } from "./kit.js";
import { changeRows } from "./rows.js";
import { signOut } from "./visitor-kit.js";

after(closeBrowser);

const TIPS = "tips-2026-11-21";

// What the front page shows this member, and how to make days go by.
async function newcomer(person, username) {
  const page = person.page;
  const me = await userId(person, username);
  const card = page.locator(".newcomer-card");
  const key = `forum-newcomer-dismissed:u${me}`;
  const shows = async (id, title) => {
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(`.newcomer-card[data-card="${id}"] .newcomer-title`, { hasText: say(title) }).waitFor();
    assert.equal(await card.count(), 1, "one card at a time");
  };
  const nothing = async (why) => {
    await person.goto("/");
    await page.locator(".newcomer-slot, #post-create-new-body").first().waitFor({ state: "attached" });
    assert.equal(await card.count(), 0, why);
  };
  // Makes the account this many days old; whatever was put away was put away then.
  const older = async (days) => {
    await changeRows(["UPDATE users SET created_at = ? WHERE id = ?", nowSeconds() - days * DAY - HOUR, me]);
  };
  const putAwayOn = (cards) => page.evaluate(([name, map]) => { localStorage.setItem(name, JSON.stringify(map)); }, [key, cards]);
  const daysAgo = (days) => Date.now() - days * DAY * 1000;
  return { me, card, key, done: page.locator(".newcomer-done"), shows, nothing, older, putAwayOn, daysAgo };
}

test("a new member's cards come one a day, and stay away once put away", async () => {
  const { person, username } = await freshMember("newbie");
  await person.run("newcomer-cards", async () => {
    const page = person.page;
    const { key, done, shows, nothing, older, putAwayOn, daysAgo } = await newcomer(person, username);
    await shows("welcome", "newcomer.onboardWelcomeTitle");
    const hint = say("newcomer.onboardOffHint", { settings: say("common.settings"), notifications: say("settingsGroups.notifications") });
    assert.equal(await page.locator(".newcomer-off-hint").innerText(), hint);
    await page.getByRole("button", { name: say("newcomer.hideWelcome") }).click();
    await done.waitFor();
    assert.equal(await done.innerText(), say("newcomer.allSet"), "a second card came on the same day");
    await nothing("a card that was put away came back");

    await older(1);
    await putAwayOn({ welcome: daysAgo(1) });
    await shows("onboard-say-hi", "newcomer.onboardSayHiTitle");
    assert.equal(await page.locator(".newcomer-off-hint").count(), 0, "how to switch them off is said once");
    await page.locator(".newcomer-dismiss").click();
    await done.waitFor();
    const away = await page.evaluate((name) => Object.keys(JSON.parse(localStorage.getItem(name))), key);
    assert.deepEqual(away.sort(), ["onboard-say-hi", "welcome"], "what was put away before is forgotten");

    await older(3);
    await putAwayOn({ welcome: daysAgo(3), "onboard-say-hi": daysAgo(2) });
    await shows("onboard-profile", "newcomer.onboardProfileTitle");
    await does(person, "PATCH", "/api/me", { profileAccent: "#4d8fc4" });
    assert.equal((await reads(person, "/api/session")).user.onboarding.profileDefault, false, "a coloured profile still counts as untouched");
    await shows(TIPS, "newcomer.tipsTitle");
    await allFine(person, "a new member's first days");
  });
});

test("welcome cards can be switched off and on, stop after nine days, and leave nothing behind after signing out", async () => {
  const { person, username } = await freshMember("newbie");
  await person.run("newcomer-switch", async () => {
    const page = person.page;
    const { card, key, done, shows, nothing, older } = await newcomer(person, username);
    await older(5);
    await shows("onboard-stuck", "newcomer.onboardStuckTitle");
    await openSettings(person, "notifications");
    const box = page.locator(".onboarding-panel input");
    await box.uncheck();
    await shows(TIPS, "newcomer.tipsTitle");
    await openSettings(person, "notifications");
    assert.equal(await box.isChecked(), false, "the switch forgot");
    await box.check();
    await shows("onboard-stuck", "newcomer.onboardStuckTitle");
    await postAs(person, `not stuck anymore ${username}`);
    await shows(TIPS, "newcomer.tipsTitle");

    await older(8);
    await shows("onboard-things", "newcomer.onboardThingsTitle");
    assert.equal(await card.locator('a[href="/c/polls"]').count(), 1);

    await older(9);
    await shows(TIPS, "newcomer.tipsTitle");
    await page.getByRole("button", { name: say("newcomer.hideTips") }).click();
    await done.waitFor();
    await nothing("the tips came back");
    await allFine(person, "the last welcome cards");

    await signOut(person);
    await eventually("signing out leaves what was put away behind", () => page.evaluate((name) => localStorage.getItem(name) === null, key));
    await allFine(person, "signing out");
  });
});
