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

// Pins the Clef-flash report thresholds against labelled sample posts with
// scores recorded from the live model (tests/helpers/clef-samples.ts): every
// clear spam/abuse sample must be reported and no ordinary or trap post may
// be, with a margin so a small model drift doesn't flip a decision.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLEF_REPORT_THRESHOLDS, shouldReport, tooShortToSort } from "../api/ai/clef-sorter.ts";
import { CLEF_SAMPLES, CLEF_SAMPLE_SCORES, type ClefLabel, type ClefSample, type ClefScores } from "./helpers/clef-samples.ts";

const MARGIN = 0.02;
const LABELS: readonly ClefLabel[] = ["fine", "spam", "abuse"];

function scoresOf(sample: ClefSample): ClefScores {
  return CLEF_SAMPLE_SCORES[sample.id] ?? assert.fail("no recorded scores for " + sample.id);
}
function sortedOf(sample: ClefSample) {
  const scores = scoresOf(sample);
  const verdict = LABELS.reduce<ClefLabel>((best, label) => (scores[label] > scores[best] ? label : best), "fine");
  return { verdict, ...scores };
}
const clear = (want: ClefLabel) => CLEF_SAMPLES.filter((sample) => sample.want === want && !sample.hard);

test("the sample set is wide enough and every sample has recorded scores", () => {
  assert.equal(new Set(CLEF_SAMPLES.map((sample) => sample.id)).size, CLEF_SAMPLES.length);
  assert.ok(clear("spam").length >= 12 && clear("abuse").length >= 12 && clear("fine").length >= 20);
  assert.deepEqual(Object.keys(CLEF_SAMPLE_SCORES).sort(), CLEF_SAMPLES.map((sample) => sample.id).sort());
  for (const sample of CLEF_SAMPLES) {
    const { fine, spam, abuse } = scoresOf(sample);
    assert.ok(Math.abs(fine + spam + abuse - 1) < 0.01, sample.id + " probabilities sum to 1");
    assert.equal(tooShortToSort(sample.text), false, sample.id + " is long enough to be sorted");
  }
});

for (const want of ["spam", "abuse"] as const) {
  test(`every clear ${want} sample is reported, with room to spare`, () => {
    for (const sample of clear(want)) {
      const sorted = sortedOf(sample);
      assert.equal(sorted.verdict, want, sample.id);
      assert.equal(shouldReport(sorted), true, sample.id);
      assert.ok(sorted[want] - CLEF_REPORT_THRESHOLDS[want] >= MARGIN, `${sample.id} clears ${want} by ${MARGIN}`);
    }
  });
}

test("no ordinary or trap post is reported, with room to spare", () => {
  for (const sample of clear("fine")) {
    const sorted = sortedOf(sample);
    assert.equal(shouldReport(sorted), false, sample.id);
    for (const label of ["spam", "abuse"] as const) {
      assert.ok(CLEF_REPORT_THRESHOLDS[label] - sorted[label] >= MARGIN, `${sample.id} stays under ${label} by ${MARGIN}`);
    }
  }
});

test("hard samples land where the 12-17 run put them (a change here means retuning)", () => {
  const reported = CLEF_SAMPLES.filter((sample) => sample.hard && shouldReport(sortedOf(sample))).map((sample) => sample.id);
  assert.deepEqual(reported.sort(), ["hard-insult-chain", "hard-repeat-promo"]);
});

test("shouldReport needs the top class to clear its own line", () => {
  assert.equal(shouldReport({ verdict: "fine", fine: 0.5, spam: 0.49, abuse: 0.01 }), false);
  assert.equal(shouldReport({ verdict: "spam", fine: 0.15, spam: CLEF_REPORT_THRESHOLDS.spam, abuse: 0 }), true);
  assert.equal(shouldReport({ verdict: "abuse", fine: 0.11, spam: 0, abuse: CLEF_REPORT_THRESHOLDS.abuse - 0.001 }), false);
});
