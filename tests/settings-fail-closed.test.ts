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

// Security audit primitive: a failed site_settings read must not switch
// login_required / invite_only off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getSetting } from "../api/core/site-settings.ts";

// Only the one call getSetting makes is faked, so the shape is cast.
const brokenEnv = {
  FORUM_DB: { prepare() { return { all: async () => { throw new Error("D1 is having a moment"); } }; } },
} as unknown as Parameters<typeof getSetting>[0];

test("a failed settings read keeps the access switches closed", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal(await getSetting(brokenEnv, "login_required"), true);
    assert.equal(await getSetting(brokenEnv, "invite_only"), true);
  } finally {
    console.error = quiet;
  }
});

test("no database at all still means plain defaults", async () => {
  assert.equal(await getSetting({}, "login_required"), false);
  assert.equal(await getSetting({}, "invite_only"), false);
});
