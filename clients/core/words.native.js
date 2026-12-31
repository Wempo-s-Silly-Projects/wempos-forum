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

// Times and durations in the apps against the website's own code, in every language and in
// time zones where the date changes at odd moments.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { WORDS_FILE, madeWords } from "./words.js";

const NOW = Date.UTC(2026, 11, 30, 23, 59, 30);
const MINUTE = 60_000;
const AGES = [-400 * 1440 - 61, -21 * 1440 - 22 * 60 - 2, -2 * 1440, -60, -5, -31 * 1440, -1500, -90, -89, -30, 0, 0.5, 1, 2, 5, 59, 60, 119, 1439, 1440, 2880, 5 * 1440, 7 * 1440 - 1, 7 * 1440];
const TIMES = [
  ...AGES.map((minutes) => [NOW - minutes * MINUTE, NOW]),
  // Every hour of the day and, over the years, every month and a few leap days.
  ...Array.from({ length: 400 }, (_, step) => [NOW - (8 + step * 9) * 1440 * MINUTE - step * 61 * MINUTE, NOW]),
];

test("the committed words are up to date (node clients/core/words.js)", () => assert.equal(readFileSync(WORDS_FILE, "utf8"), madeWords()));

for (const zone of ["America/New_York", "Asia/Kathmandu"]) {
  test(`times are the website's (${zone})`, async () => {
    const env = { ...process.env, TZ: zone };
    const run = spawnSync("cargo", ["run", "--quiet", "--package", "wempos-forum-core", "--example", "read_words"], {
      cwd: join(import.meta.dirname, ".."), input: JSON.stringify(TIMES), encoding: "utf8", maxBuffer: 1 << 28, env,
    });
    assert.equal(run.status, 0, run.stderr);
    const said = JSON.parse(run.stdout);
    process.env.TZ = zone;
    const { timeAgo, fullTime, durationText } = await import(`../../public/js/core/time.js?${zone}`); // Its own copy: it remembers the zone.
    const { closesIn } = await import("../../public/js/read/poll-block.js");
    for (const [code, lines] of Object.entries(said)) {
      const locale = Intl.DateTimeFormat.supportedLocalesOf(code).length ? code : "en";
      lines.forEach((line, index) => {
        const [then, now] = TIMES[index];
        const at = new Date(then).toISOString();
        // No poll runs longer than a month, but a ban can.
        const closes = then - now > 31 * 1440 * MINUTE ? line[2] : closesIn(at, { now, locale });
        assert.deepEqual(line, [timeAgo(at, { now, locale }), fullTime(at, locale), closes, durationText(then - now, locale)], `${code} ${at}`);
      });
    }
  });
}
