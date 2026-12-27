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

// Lookout stage one: cheap, no-AI, no-network rules over a single post. It only
// reports; admins decide what happens. Built to stay well under 1 ms of CPU for
// a 4,000-character post (tests/lookout-detectors.test.ts checks).
import { personalInfo } from "./pii.ts";
import { spam } from "./spam.ts";
import { fold, type Finding, type Post } from "./text.ts";
import { threats } from "./threats.ts";

export type { Finding, FindingKind } from "./text.ts";

export type DetectInput = {
  text: string;
  title?: string;
  authorAgeDays?: number;
  authorPostCount?: number;
  /** Links the caller already counted; the higher of this and our count wins. */
  linkCount?: number;
};

/** Longer posts are only read this far, so one post can't eat the CPU budget. */
const MAX_CHARS = 20_000;
const NEW_ACCOUNT_DAYS = 3;
const NEW_ACCOUNT_POSTS = 2;
const MAX_PER_RULE = 3;

const LINK =
  /(?:https?:\/\/|www\.|(?<![\w.@-])(?:bit\.ly|tinyurl\.com|is\.gd|cutt\.ly|rb\.gy|t\.co|discord\.gg|t\.me|wa\.me|chat\.whatsapp\.com)\/)[^\s<>"'()[\]]{1,500}/gi;
const QUOTED = /^ ?>[^\n]*|"[^"\n]{1,200}"|“[^”\n]{1,200}”|«[^»\n]{1,200}»/gm;

function prepare(input: DetectInput): Post {
  const raw = (input.title ? `${input.title}\n${input.text}` : input.text).slice(0, MAX_CHARS);
  const folded = fold(raw);
  const found = [...raw.matchAll(LINK)];
  const age = input.authorAgeDays;
  const posts = input.authorPostCount;
  return {
    raw,
    folded,
    quotes: [...folded.matchAll(QUOTED)].map((m) => [m.index, m.index + m[0].length] as const),
    links: found.map((m) => m[0]),
    linkSpans: found.map((m) => [m.index, m.index + m[0].length] as const),
    linkCount: Math.max(found.length, input.linkCount ?? 0),
    isNewAuthor: (age !== undefined && age <= NEW_ACCOUNT_DAYS) || (posts !== undefined && posts <= NEW_ACCOUNT_POSTS),
  };
}

/** Highest score first; repeats of the same hit are merged, and each rule is capped. */
function tidy(findings: readonly Finding[]): Finding[] {
  const perRule = new Map<string, number>();
  const seen = new Set<string>();
  return [...findings]
    .sort((a, b) => b.score - a.score)
    .filter((f) => {
      const key = `${f.rule}|${f.evidence}`;
      const count = perRule.get(f.rule) ?? 0;
      if (seen.has(key) || count >= MAX_PER_RULE) return false;
      seen.add(key);
      perRule.set(f.rule, count + 1);
      return true;
    });
}

export function detect(input: DetectInput): Finding[] {
  const post = prepare(input);
  return tidy([...personalInfo(post), ...spam(post), ...threats(post)]);
}
