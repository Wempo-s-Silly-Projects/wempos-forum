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

// A handful of made-up newcomers on the real pages: somebody who never saw the
// forum joins and writes their first post, quickly and in their own language,
// and who may not have an account doesn't get one. scripts/newcomers.js sends
// thousands of them.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { Person, closeBrowser } from "./browser.js";
import { eventually, unique } from "./kit.js";
import { newcomer } from "./newcomers-people.js";
import { visit } from "./newcomers.js";

after(closeBrowser);

// More than the minute we want: this machine may be slow, and loading counts.
const LIMIT_S = 80;
const thisYear = new Date().getUTCFullYear();
const WELCOME = [
  newcomer("english"),
  newcomer("arabic", { language: "ar", device: "small phone" }),
  newcomer("tamil", { language: "ta" }),
  newcomer("keyboard", { device: "desktop", hands: "keyboard" }),
];
const UNWELCOME = [
  newcomer("young", { birth: { year: thisYear - 9, month: 2 }, refused: "too young" }),
  newcomer("closed", { country: "GB", refused: "closed country" }),
];

for (const who of WELCOME) {
  test(`a newcomer joins and posts: ${who.id}`, async () => {
    const { joined, posted, seconds, tries, walls } = await visit(who, { tag: unique("n").slice(-6) });
    assert.deepEqual({ joined, posted, tries }, { joined: true, posted: true, tries: 1 }, walls.join(", "));
    assert.ok(seconds <= LIMIT_S, `${seconds} s: ${walls.join(", ")}`);
  });
}

for (const who of UNWELCOME) {
  test(`no account, and they're told why: ${who.id}`, async () => {
    const { joined, toldWhy, walls } = await visit(who, { tag: unique("n").slice(-6) });
    assert.deepEqual({ joined, toldWhy }, { joined: false, toldWhy: true }, walls.join(", "));
  });
}

test("an old invite link to the sign-in page still ends up at the sign-up form", async () => {
  const guest = await Person.open("old invite link");
  await guest.goto("/signin?invite=ABCDEFGHIJKLMNOPQRST");
  await guest.page.locator("[data-form=signup]").waitFor();
  await eventually("on the new page, code and all", async () => new URL(guest.page.url()).pathname + new URL(guest.page.url()).search === "/register?invite=ABCDEFGHIJKLMNOPQRST");
  await guest.close();
});

test("where a newcomer can't write, they end up where they can", async () => {
  for (const from of ["/c/updates", "/c/no-such-board"]) {
    const { joined, posted, walls } = await visit(newcomer("lost", { from }), { tag: unique("n").slice(-6) });
    assert.deepEqual({ from, joined, posted }, { from, joined: true, posted: true }, walls.join(", "));
  }
});
