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

// How many new accounts one network may make in a day. It runs alone: the
// count is for everyone who signs up from this machine.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { turnedDown } from "./deep-members-kit.js";
import { unique } from "./kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";
import { expectRefusal, fillSignUp, submitSignUp, withSettings } from "./visitor-kit.js";

after(closeBrowser);

const OLD_COUNT = "signup_ip.2020-01-01.somebody";
const forgetCounts = () => changeRows(["DELETE FROM site_settings WHERE key LIKE 'signup_ip.%'"]);

async function asVisitor(step, body) {
  const visitor = await Person.open(`visitor-${step}`);
  await visitor.run(step, async () => {
    await visitor.goto("/register");
    await body(visitor);
  });
}

async function joins(step) {
  const username = unique("capped");
  await asVisitor(step, async (visitor) => {
    await fillSignUp(visitor, { username, password: PASSWORD });
    assert.equal((await submitSignUp(visitor)).status, 201, `${step} was turned away`);
  });
  return username;
}

test("a network makes as many accounts a day as the owner allows, and a failed one doesn't count", async () => {
  await forgetCounts();
  await changeRows(["INSERT INTO site_settings (key, value, updated_at) VALUES (?, '9', 1)", OLD_COUNT]);
  try {
    await withSettings({ max_new_accounts_per_registration_ip: 2 }, async () => {
      const first = await joins("first-of-two");
      await asVisitor("name-taken", async (visitor) => {
        const again = { username: first, password: PASSWORD, region: "", age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true } };
        await turnedDown(visitor, "a name that is taken", "POST", "/api/auth/register", again, 409);
      });
      await joins("second-of-two");
      await asVisitor("one-too-many", async (visitor) => {
        await fillSignUp(visitor, { username: unique("capped"), password: PASSWORD });
        visitor.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 429 });
        await expectRefusal(visitor, await submitSignUp(visitor), 429, /too many new accounts from your network today/, "the third account");
        assert.equal((await callAs(visitor, "GET", "/api/session")).data.user, null, "the third one is signed in anyway");
      });
      const [{ rows }] = await changeRows(["SELECT key, value FROM site_settings WHERE key LIKE 'signup_ip.%'"]);
      assert.deepEqual(rows.map(({ value }) => value), ["2"], "only today's count is kept");
      assert.match(rows[0].key, /^signup_ip\.\d{4}-\d\d-\d\d\.[\w-]{20,}$/, "the network is kept as a hash");
    });
    await joins("cap-off-again");
  } finally {
    await forgetCounts();
  }
});
