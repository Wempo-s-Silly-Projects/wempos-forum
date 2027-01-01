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

// What the forum does by itself once a minute: Lookout reads what's new and
// tells staff without repeating anybody's details, and a reminder that's due
// rings. One at a time, because the timer works through the whole forum.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { asks, bells, look, newMember, now, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const MOST_MINUTES = 40;
const MINUTE = `${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`;
const tick = async () => assert.equal((await firstAnswer(MINUTE)).status, 200);

/** Lets Lookout read all that was posted before this check: it takes a few dozen a minute, the oldest first. */
async function lookoutCatchesUp() {
  for (let minute = 0; minute < MOST_MINUTES; minute += 1) {
    await tick();
    const [{ behind }] = await look("SELECT COUNT(*) AS behind FROM posts WHERE id > (SELECT CAST(value AS INTEGER) FROM site_settings WHERE key = 'lookout.cursor')");
    if (behind === 0) return;
  }
  assert.fail(`Lookout still wasn't through with the older posts after ${MOST_MINUTES} minutes`);
}

/** Runs a check with one optional module on, and puts it back. */
async function withModule(owner, id, body) {
  const { modules } = await asks(owner, "GET", "/api/admin/modules");
  const before = modules.find((module) => module.id === id).enabled;
  await asks(owner, "PUT", "/api/admin/modules", { id, enabled: true });
  try {
    await body();
  } finally {
    await asks(owner, "PUT", "/api/admin/modules", { id, enabled: before });
  }
}

test("Lookout tells staff what kind of details a post has, with the details themselves blanked out", async () => {
  const [owner, member] = [await openOwner(), await newMember("careless")];
  await withPeople("pick-lookout", [owner, member.person], () => withModule(owner, "lookout", async () => {
    await lookoutCatchesUp();
    // Made-up numbers: the usual example IBAN, a test card and an address kept for examples.
    const [bank, card, fine] = await putPosts([
      { by: member.id, body: `${unique("pay")} me at DE89 3704 0044 0532 0130 00, the ip is 203.0.113.45` },
      { by: member.id, body: `${unique("card")} 4111 1111 1111 1111 and some words` },
      { by: member.id, body: unique("nothing to see here") },
    ]);
    await tick();
    const verdicts = await look("SELECT post_id, reported, rules FROM lookout_verdicts WHERE post_id IN (?, ?, ?) ORDER BY post_id", bank, card, fine);
    assert.deepEqual(verdicts.map(({ post_id: post, reported }) => [post, reported]), [[bank, 1], [card, 1], [fine, 0]]);
    assert.deepEqual(verdicts.map(({ rules }) => JSON.parse(rules).map(({ k, r, e }) => [k, r, e])), [
      [["personal_info", "iban", "DE***3000"], ["personal_info", "ipv4", "203.0.x.x"]], [["personal_info", "payment-card", "****1111"]], [],
    ]);
    const { actions } = await asks(owner, "GET", "/api/admin/automod");
    const reasons = [bank, card].map((post) => actions.find(({ type, targetId }) => type === "post" && targetId === post)?.reason ?? "");
    assert.match(reasons[0], /personal info 90% via rule iban .*iban \(DE\*\*\*3000\); ipv4 \(203\.0\.x\.x\)/);
    assert.match(reasons[1], /payment-card \(\*{4}1111\)/);
    // A card isn't a phone number too, and a bank number with a wrong check isn't one.
    const more = await putPosts([
      { by: member.id, body: `${unique("call")} call 3782 822463 10005 maybe` },
      { by: member.id, body: `${unique("typo")} DE88 3704 0044 0532 0130 00` },
    ]);
    await tick();
    const kinds = await look("SELECT rules FROM lookout_verdicts WHERE post_id IN (?, ?) ORDER BY post_id", ...more);
    assert.deepEqual(kinds.map(({ rules }) => JSON.parse(rules).map(({ r }) => r)), [["payment-card"], []]);
    assert.deepEqual(await look("SELECT COUNT(*) AS times FROM automod_actions WHERE target_type = 'post' AND target_id = ?", bank), [{ times: 1 }], "told once");
  }));
});

test("a reminder rings once when it's due, not before, and not for a post that isn't saved any more", async () => {
  const [owner, member] = [await openOwner(), await newMember("reminded")];
  await withPeople("pick-reminder", [owner, member.person], () => withModule(owner, "bookmark-reminders", async () => {
    const { person, id } = member;
    const [due, later, dropped] = await putPosts([{ by: id, body: unique("due") }, { by: id, body: unique("later") }, { by: id, body: unique("dropped") }]);
    for (const post of [due, later, dropped]) {
      await asks(person, "PUT", `/api/posts/${post}/bookmark`);
      await asks(person, "PUT", `/api/bookmark-reminders?post=${post}`, { at: now() + 3600 });
    }
    await changeRows(["UPDATE bookmark_reminders SET remind_at = ? WHERE user_id = ? AND post_id IN (?, ?)", now() - 5, id, due, dropped]);
    await asks(person, "DELETE", `/api/posts/${dropped}/bookmark`);
    await tick();
    await eventually("the reminder rings", async () => await bells(id, "bookmark:reminder") > 0);
    await tick();
    const rung = await look("SELECT reply_id FROM notifications WHERE user_id = ? AND label = 'bookmark:reminder'", id);
    assert.deepEqual(rung, [{ reply_id: due }]);
    assert.deepEqual(Object.keys((await asks(person, "GET", `/api/bookmark-reminders?posts=${due},${later}`)).reminders), [String(later)]);
  }));
});

test("how often a post was opened adds up from one minute to the next, without the author's own looks", async () => {
  const [author, reader] = [await newMember("watched"), await newMember("watcher")];
  await withPeople("pick-views", [author.person, reader.person], async () => {
    const [post] = await putPosts([{ by: author.id, body: unique("how many looks") }]);
    const opens = async (times) => {
      for (let time = 0; time < times; time += 1) await asks(reader.person, "GET", `/api/posts/${post}`);
      await asks(author.person, "GET", `/api/posts/${post}`);
      await tick();
    };
    const views = (count) => eventually(`${count} looks`, async () => (await look("SELECT view_count AS views FROM posts WHERE id = ?", post))[0].views === count);
    await opens(2);
    await views(2);
    await opens(1);
    await views(3);
  });
});
