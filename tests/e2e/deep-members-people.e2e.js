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

// Members and each other: following, blocking from either side, who shows as
// online, and who may count as the one that invited you.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy, userId } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { allFine, DAY, does, nowSeconds, reads, turnedDown } from "./deep-members-kit.js";
import { freshMember, saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

// Signs up several members, runs the body, and closes them all.
async function together(prefixes, body) {
  const people = [];
  try {
    for (const prefix of prefixes) {
      const made = await freshMember(prefix);
      people.push({ ...made, id: await userId(made.person, made.username) });
    }
    await people[0].person.run(prefixes.join("-"), async () => { await body(...people); });
  } finally {
    for (const { person } of people) await person.close();
  }
}

test("the newest one you follow comes first, and a block ends following both ways", () => together(["fan", "star", "rock"], async (me, star, rock) => {
  const page = me.person.page;
  const follow = (who, whom, method = "POST") => does(who.person, method, `/api/users/${whom.username}/follow`);
  const following = async (who) => (await reads(who.person, "/api/me/following")).following.map(({ username }) => username);
  await follow(me, star);
  await follow(me, rock);
  await follow(star, me);
  await changeRows(["UPDATE user_follows SET created_at = created_at - 60 WHERE follower_id = ? AND followee_id = ?", me.id, star.id]);
  assert.deepEqual(await following(me), [rock.username, star.username]);
  await openSettings(me.person, "people");
  await page.locator(".following-row").first().waitFor();
  assert.deepEqual(await page.locator(".following-name").allInnerTexts(), [`@${rock.username}`, `@${star.username}`]);

  // The star blocks me: neither follows the other anymore, also not after unblocking.
  await does(star.person, "POST", `/api/users/${me.id}/block`);
  await turnedDown(me.person, "following somebody who blocked me", "POST", `/api/users/${star.username}/follow`, {}, 404, "couldn't find that member.");
  await turnedDown(star.person, "following somebody I blocked", "POST", `/api/users/${me.username}/follow`, {}, 404, "couldn't find that member.");
  await openSettings(me.person, "people");
  const blocked = page.locator(".blocked-row", { hasText: star.username });
  await blocked.getByText(say("blocks.blockedByThem")).waitFor();
  assert.equal(await blocked.locator("button").count(), 0, "a button to lift somebody else's block");
  assert.equal(await page.locator(".following-row").count(), 1);
  assert.deepEqual(await does(me.person, "DELETE", `/api/users/${star.id}/block`), { blocked: true }, "I lifted somebody else's block");
  assert.deepEqual((await reads(star.person, "/api/me/blocks")).blocks.map(({ username, ownDirection }) => [username, ownDirection]), [[me.username, true]]);
  await does(star.person, "DELETE", `/api/users/${me.id}/block`);
  assert.deepEqual([await following(me), await following(star)], [[rock.username], []], "following again by itself after a block");
  await turnedDown(me.person, "following yourself", "POST", `/api/users/${me.username}/follow`, {}, 400, "you can't follow yourself, silly.");
  await allFine(me.person, "following and blocks");
}));

test("somebody shows as online for five minutes, but not to members apart", () => together(["seen", "looker"], async (seen, looker) => {
  await openSettings(seen.person, "people");
  const page = seen.person.page;
  const toggle = (invisible) => page.locator(`.presence-invisible-toggle[data-invisible="${invisible}"]`);
  await toggle(0).and(page.locator('[aria-pressed="true"]')).waitFor();
  assert.equal(await toggle(1).getAttribute("aria-pressed"), "false");
  await saves(seen.person, "going invisible", "POST", /^\/api\/presence$/, () => toggle(1).click());
  await toggle(1).and(page.locator('[aria-pressed="true"]')).waitFor();
  assert.equal(await toggle(0).getAttribute("aria-pressed"), "false");
  await openSettings(seen.person, "people");
  await toggle(1).and(page.locator('[aria-pressed="true"]')).waitFor();
  await saves(seen.person, "showing up again", "POST", /^\/api\/presence$/, () => toggle(0).click());

  // The forum remembers for 30 seconds who had a page open, so the clock is
  // checked with somebody who never had one.
  // Visitors share one list for two minutes. A change made right in the
  // database has to end it, like the forum does when somebody goes invisible.
  const quiet = `quiet_${seen.id}`;
  const newList = ["UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1"];
  await changeRows(
    ["INSERT INTO users (username, username_key, password_salt, password_hash, created_at) SELECT ?, ?, password_salt, password_hash, created_at FROM users WHERE id = ?", quiet, quiet, seen.id],
    ["INSERT INTO presence (user_id, last_seen, invisible) SELECT id, ?, 0 FROM users WHERE username = ?", nowSeconds() - 240, quiet],
    newList,
  );
  const id = await userId(looker.person, quiet);
  const online = async (who) => (await reads(who, "/api/presence")).online.some((member) => member.id === id);
  const presence = (secondsAgo, invisible) => changeRows(["UPDATE presence SET last_seen = ?, invisible = ? WHERE user_id = ?", nowSeconds() - secondsAgo, invisible, id], newList);
  assert.equal(await online(looker.person), true, "somebody seen four minutes ago isn't online");
  await does(looker.person, "POST", `/api/users/${id}/block`);
  assert.equal(await online(looker.person), false, "a member apart shows as online");
  await seenBy("member_a", "presence-other", async (other) => { assert.equal(await online(other), true); });
  await does(looker.person, "DELETE", `/api/users/${id}/block`);
  await presence(240, 1);
  assert.equal(await online(looker.person), false, "somebody invisible shows as online");
  await presence(400, 0);
  assert.equal(await online(looker.person), false, "somebody seen almost seven minutes ago is still online");
  await allFine(looker.person, "who's online");
}));

test("only an older member who isn't apart can have invited you, and only in your first week", () => together(["invited", "inviter"], async (me, friend) => {
  const joined = (who, daysAgo) => changeRows(["UPDATE users SET created_at = ? WHERE id = ?", nowSeconds() - daysAgo * DAY, who.id]);
  const claim = async (ref) => (await does(me.person, "POST", "/api/me/invite", { ref })).inviter;
  await joined(friend, 30);
  await joined(me, 8);
  assert.equal(await claim(friend.username), null, "claimed after the first week");
  await joined(me, 6);
  await does(friend.person, "POST", `/api/users/${me.id}/block`);
  assert.equal(await claim(friend.username), null, "invited by somebody apart");
  await does(friend.person, "DELETE", `/api/users/${me.id}/block`);
  await joined(friend, 5);
  assert.equal(await claim(friend.username), null, "invited by somebody who joined later");
  assert.equal(await claim(me.username), null, "invited by yourself");
  await turnedDown(me.person, "a name that can't be one", "POST", "/api/me/invite", { ref: "no such name!" }, 400, "that invite link doesn't work.");
  assert.deepEqual((await reads(friend.person, "/api/me/notifications")).notifications, []);

  await joined(friend, 30);
  assert.equal(await claim(friend.username.toUpperCase()), friend.username);
  assert.equal(await claim(friend.username), null, "invited twice");
  assert.equal((await reads(me.person, "/api/session")).user.invitedBy, friend.username);
  assert.deepEqual((await reads(friend.person, "/api/me/notifications")).notifications.map(({ label }) => label),
    [`Your friend ${me.username} joined using your invite link`]);
  await joined(me, 0);
  await me.person.goto("/");
  await me.person.page.locator(".newcomer-invited", { hasText: say("invite.invitedBy", { name: friend.username }) }).waitFor();
  await allFine(me.person, "being invited");
}));
