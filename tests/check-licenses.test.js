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
import { findProblems, isAllowed } from "../scripts/check-licenses.js";

test("Wempo's licence rule: OSI approved or on the FSF's free list, never rejected by the FSF", () => {
  for (const ok of ["MIT", "Apache-2.0", "AGPL-3.0-or-later", "BlueOak-1.0.0", "MIT-0", "0BSD", "CC0-1.0", "CC-BY-4.0"]) {
    assert.equal(isAllowed(ok), true, ok);
  }
  // No approval from either; Artistic-1.0 and NASA-1.3 are OSI approved but the FSF says nonfree.
  for (const bad of ["CC-BY-3.0", "PSF-2.0", "Artistic-1.0", "NASA-1.3", "BUSL-1.1", "Unknown", "", undefined]) {
    assert.equal(isAllowed(bad), false, String(bad));
  }
});

test("a licence that can't be combined with our AGPLv3 is refused, however free it is", () => {
  for (const bad of ["GPL-2.0-only", "LGPL-2.1-only", "CDDL-1.0", "EPL-2.0"]) assert.equal(isAllowed(bad), false, bad);
});

test("OR needs one allowed licence, AND needs all of them", () => {
  assert.equal(isAllowed("(MIT OR CC-BY-3.0)"), true);
  assert.equal(isAllowed("(MIT AND CC-BY-3.0)"), false);
  assert.equal(isAllowed("CC-BY-3.0 OR MIT AND PSF-2.0"), false);
  assert.equal(isAllowed("(CC-BY-3.0 OR MIT) AND ISC"), true);
});

test("an expression that can't be read is refused", () => {
  for (const bad of ["MIT ISC", "(MIT", "MIT OR", "MIT)", "AND MIT", "SEE LICENSE IN LICENSE", "Apache-2.0 WITH Made-up-exception"]) {
    assert.equal(isAllowed(bad), false, bad);
  }
});

test("findProblems names each package that breaks the rule", () => {
  const report = {
    MIT: [{ name: "fine", versions: ["1.0.0"], license: "MIT" }],
    "CC-BY-3.0": [{ name: "nope", versions: ["2.5.0", "2.6.0"], license: "CC-BY-3.0" }],
  };
  assert.deepEqual(findProblems(report), ["nope@2.5.0, 2.6.0: CC-BY-3.0"]);
});

test("a package with no licence at all is a problem", () => {
  // pnpm files these under "Unknown".
  const report = { Unknown: [{ name: "bare", versions: ["1.0.0"], license: "Unknown" }, { name: "barer", versions: ["2.0.0"] }] };
  assert.deepEqual(findProblems(report), ["bare@1.0.0: Unknown", "barer@2.0.0: no licence"]);
});

test("an empty report is an error, not a pass", () => {
  assert.throws(() => findProblems({}), /no packages/);
});
