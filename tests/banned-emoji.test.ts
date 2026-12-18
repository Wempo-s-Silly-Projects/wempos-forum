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

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWordFilter, maskBannedEmoji } from "../api/filter.ts";
import { EMOJI_GROUPS, EMOJI_VERSION } from "#client/emoji-data.js";

test("🖕 is masked in every skin tone, even with no word list", () => {
  assert.equal(maskBannedEmoji("hi 🖕"), "hi #");
  assert.equal(maskBannedEmoji("🖕🏻🖕🏿 ok"), "## ok");
  assert.equal(maskBannedEmoji("\u{1F595}\uFE0F"), "#");
  assert.equal(applyWordFilter("nope 🖕🏽", ""), "nope #");
  assert.equal(applyWordFilter("nope 🖕", undefined), "nope #");
  assert.equal(applyWordFilter("thumbs 👍 stay", ""), "thumbs 👍 stay");
});

test("🖕 is left out of the picker data, which is Emoji 18.0", () => {
  assert.equal(EMOJI_VERSION, "18.0");
  const all = Object.values(EMOJI_GROUPS).join("|");
  assert.ok(!all.includes("\u{1F595}"));
  for (const added of ["🫝~pickle", "🛙~lighthouse", "🪋~meteor", "🫪~distorted_face"]) assert.ok(all.includes(added), added);
});
