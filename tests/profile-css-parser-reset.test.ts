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

// css-tree 3.2.1 keeps its token buffers between parse() calls and only
// clears one of them. A stale token left by an earlier stylesheet can make a
// later sheet with a stray closing bracket send skipUntilBalanced() round in
// circles forever, which would hang the Worker. scopeProfileCss primes the
// parser with a throwaway sheet before each real parse; these pairs hung
// before that. Each pair runs in a child process with a timeout, so a
// regression fails this test instead of freezing the whole suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const moduleUrl = new URL("../api/profile-css.ts", import.meta.url).href;

// [earlier stylesheet, later stylesheet with a stray closing bracket]
const HANGING_PAIRS: Array<[string, string]> = [
  ["color:red,url(a))[{,{] f({", "()b]{;"],
  [":1px, (1px,b]]f(1pxurl(a)a", "[]) )url(a)("],
  ["f(a1px(1px}),()f(url(a)url(a)}", "{a}),("],
];

function scopeInChild(sheets: string[]): { finished: boolean; output: unknown } {
  const script =
    `import { scopeProfileCss } from ${JSON.stringify(moduleUrl)};\n` +
    `const out = JSON.parse(process.argv[1]).map((s) => scopeProfileCss(s));\n` +
    `process.stdout.write(JSON.stringify(out));`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script, JSON.stringify(sheets)], {
    timeout: 10_000,
    encoding: "utf8",
  });
  if (run.signal || run.status !== 0) return { finished: false, output: run.stderr };
  return { finished: true, output: JSON.parse(run.stdout) };
}

for (const [first, second] of HANGING_PAIRS) {
  test(`scopeProfileCss finishes on back-to-back sheets ${JSON.stringify([first, second])}`, () => {
    const result = scopeInChild([first, second]);
    assert.equal(result.finished, true, "parser hung or crashed: " + String(result.output));
  });
}

test("priming doesn't change the result: a sheet scopes the same after any earlier sheet", () => {
  const sheet = ".a { color: red } @media (min-width: 1px) { .b { margin: 0 1px } }";
  const fresh = scopeInChild([sheet]);
  const afterOthers = scopeInChild([...HANGING_PAIRS.flat(), sheet]);
  assert.equal(fresh.finished && afterOthers.finished, true);
  const freshOut = (fresh.output as string[])[0] ?? "";
  assert.ok(freshOut.length > 0);
  assert.equal((afterOthers.output as string[]).at(-1), freshOut);
});
