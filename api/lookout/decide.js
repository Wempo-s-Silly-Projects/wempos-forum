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

// When Lookout tells staff about a post. Pure, so the tests can pin it.

// Starting lines, to be retuned on admins' real decisions (every score is
// stored). A rule alone reports only when it's near-certain (a valid card
// number, an explicit threat); weaker hits only send the post to the judge.
// The screen only decides who gets judged.
// Hiding (as WemposClaude, the automod) takes a much surer judge than reporting.
export const LINES = Object.freeze({ ruleReport: 0.85, ruleEscalate: 0.5, screenEscalate: 0.3, judgeReport: 0.6, judgeHide: 0.9 });

// Personal info by their numbers alone, whatever the judge thinks.
const HARD_NUMBERS = Object.freeze(["payment-card", "iban", "us-ssn"]);
const KIND_WORDS = Object.freeze({ spam: "spam", abuse: "abuse", threat: "threat", personal_info: "personal info" });
const MAX_REASON = 480;
const RULES_SHOWN = 3;

const percent = (value) => Math.round(value * 100) + "%";

const judgeSays = (judge, top) => Boolean(judge) && judge.top === top && judge.probabilities[top] >= LINES.judgeReport;

/** { kind, score, why } of the strongest reason to report, or null. */
export function decide({ judge, rules }) {
  const saidFine = judgeSays(judge, "ok");
  const byRule = rules
    .filter(({ rule, score }) => score >= LINES.ruleReport && (!saidFine || HARD_NUMBERS.includes(rule)))
    .map(({ kind, rule, score }) => ({ kind, score, why: "rule " + rule }));
  const sure = judge && judge.top !== "ok" && judgeSays(judge, judge.top);
  const byJudge = sure ? [{ kind: judge.top, score: judge.probabilities[judge.top], why: "AI judge " + percent(judge.probabilities[judge.top]) }] : [];
  return [...byJudge, ...byRule].reduce((best, next) => (best && best.score >= next.score ? best : next), null);
}

/**
 * Sure enough to hide the post until an admin looks? Of the rules only the hard
 * numbers may, because the others can't tell a joke, and not when the judge
 * calls the post fine: an order number can look like a card.
 */
export const isSureEnoughToHide = ({ judge, rules }) => judge?.top !== "ok" && (
  Boolean(judge) && judge.probabilities[judge.top] >= LINES.judgeHide ||
  rules.some(({ rule, score }) => HARD_NUMBERS.includes(rule) && score >= LINES.ruleReport)
);

/** Worth the dearer model: the screen or a rule finds it risky. */
export const needsJudge = ({ rules, screen }) =>
  (screen !== null && screen >= LINES.screenEscalate) || rules.some(({ score }) => score >= LINES.ruleEscalate);

/** What staff read in the queue. The evidence in it is already masked. */
export function reportReason(verdict, decision, at, { asWemposClaude = false, hides = false } = {}) {
  const minutes = Math.max(0, Math.round((at - verdict.postedAt) / 60));
  const rules = verdict.rules.filter(({ score }) => score >= LINES.ruleEscalate).slice(0, RULES_SHOWN)
    .map(({ rule, evidence }) => `${rule} (${evidence})`).join("; ");
  const reason = [
    `${asWemposClaude ? "WemposClaude" : "Lookout"}: ${KIND_WORDS[decision.kind]} ${percent(decision.score)} via ${decision.why}`,
    rules && "rules: " + rules,
    verdict.screen !== null && "screen " + percent(verdict.screen),
    "language " + verdict.lang,
    `read ${minutes} min after posting`,
    verdict.raid && "raid mode (shortened AI input)",
    hides ? "hidden until an admin decides" : "report only, an admin decides",
  ].filter(Boolean).join(" · ");
  return reason.length > MAX_REASON ? reason.slice(0, MAX_REASON - 3) + "..." : reason;
}
