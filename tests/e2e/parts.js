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

// Splits the browser check over several machines (`pnpm e2e --part 2/5`).
// Every spec lands in exactly one part: tests/e2e-parts.test.js.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));

// Seconds for the files far from the usual, from a full run on 2026-12-29.
// Only for sharing the work out evenly; a wrong number just makes a part slower.
const USUAL_SECONDS = 40;
const SECONDS = {
  "admin-bans.e2e.js": 181,
  "admin-media.e2e.js": 180,
  "owner-settings.e2e.js": 141,
  "extras-admin-post-tools.e2e.js": 136,
  "extras-owner-words.e2e.js": 125,
  "admin-desk.e2e.js": 123,
  "solo-owner-settings.e2e.js": 108,
  "admin-cases.e2e.js": 105,
  "ownership-recovery.e2e.js": 96,
  "owner-safety.e2e.js": 95,
  "extras-owner-links.e2e.js": 82,
  "extras-admin-staff-tools.e2e.js": 73,
  "extras-posts-edits.e2e.js": 73,
  "ownership.e2e.js": 70,
  "solo-admin-gates.e2e.js": 69,
  "member-posts-follow.e2e.js": 68,
  "admin-thread-tools.e2e.js": 67,
  "extras-posts-mine.e2e.js": 67,
  "extras-account-extras.e2e.js": 61,
  "member-account-block.e2e.js": 61,
  "visitor-forms.e2e.js": 61,
  "member-account-password.e2e.js": 60,
  "owner-refused.e2e.js": 60,
  "member-posts-limits.e2e.js": 59,
  "extras-owner-watched-words.e2e.js": 58,
  "solo-deep-owner-forum.e2e.js": 58,
  "member-posts-alerts.e2e.js": 55,
  "member-posts-react.e2e.js": 55,
  "extras-posts-answers.e2e.js": 54,
  "member-account-wall.e2e.js": 53,
  "member-posts-rules.e2e.js": 53,
  "member-account-notices.e2e.js": 51,
  "member-account-share.e2e.js": 51,
  "solo-deep-app-site.e2e.js": 43,
  "solo-owner-look.e2e.js": 35,
  "deep-app-robots.e2e.js": 34,
  "deep-app-screens.e2e.js": 33,
  "extras-deep-app-small.e2e.js": 30,
  "deep-app-fun.e2e.js": 26,
  "deep-app-sending.e2e.js": 23,
  "deep-owner-desk.e2e.js": 25,
  "extras-deep-owner-words.e2e.js": 20,
  "solo-deep-owner-filter.e2e.js": 12,
  "deep-owner-gallery.e2e.js": 9,
  "imported-closely.e2e.js": 35,
  "deep-page1-thread.e2e.js": 75,
  "deep-page1-phone.e2e.js": 55,
  "deep-page1-writing.e2e.js": 50,
  "deep-page1-cards.e2e.js": 25,
  "deep-server2-posts.e2e.js": 30,
  "deep-server2-people.e2e.js": 25,
  "deep-server2-staff.e2e.js": 23,
  "deep-page1-text.e2e.js": 18,
  "deep-server2-robots.e2e.js": 12,
  "extras-deep-server2-modules.e2e.js": 12,
  "deep-page1-modules.e2e.js": 10,
  "deep-server1-pictures.e2e.js": 45,
  "deep-server1-live.e2e.js": 42,
  "deep-server1-account.e2e.js": 41,
  "extras-deep-server1-people.e2e.js": 35,
  "extras-deep-server1-posts.e2e.js": 33,
  "deep-server1-robots.e2e.js": 29,
  "solo-deep-server1-site.e2e.js": 27,
  "deep-server1-staff.e2e.js": 25,
  "extras-deep-server1-modules.e2e.js": 25,
  "solo-deep-server1-import.e2e.js": 6,
  "deep-page2-members-people.e2e.js": 29,
  "deep-page2-desk-cases.e2e.js": 21,
  "deep-page2-desk-lists.e2e.js": 20,
  "deep-page2-fun-offline.e2e.js": 19,
  "deep-page2-members-door.e2e.js": 18,
  "deep-page2-members-self.e2e.js": 25,
  "deep-page2-members-safety.e2e.js": 16,
  "deep-page2-desk-import.e2e.js": 13,
  "deep-page2-desk-look.e2e.js": 11,
  "deep-page2-keys-and-phones.e2e.js": 6,
  "solo-deep-mixed-rules.e2e.js": 31,
  "solo-visitor-gates.e2e.js": 31,
  "deep-mixed-browser.e2e.js": 28,
  "deep-mixed-doors.e2e.js": 26,
  "deep-mixed-desk.e2e.js": 20,
  "extras-visitor-pages.e2e.js": 28,
  "solo-account-old.e2e.js": 27,
  "extras-owner-refused.e2e.js": 26,
  "member-account-colours.e2e.js": 26,
  "solo-owner-approval.e2e.js": 25,
  "member-account-passkeys.e2e.js": 24,
  "member-posts-polls.e2e.js": 24,
  "visitor-limits.e2e.js": 24,
  "member-account-appearance.e2e.js": 23,
  "member-posts-folders.e2e.js": 22,
  "member-account-emoji.e2e.js": 20,
  "member-account-phone.e2e.js": 16,
  "member-posts-offline.e2e.js": 16,
  "solo-account-hide.e2e.js": 15,
  "solo-signup-cap.e2e.js": 15,
  "visitor-missing.e2e.js": 14,
  "posts.e2e.js": 7,
  "extras-smoke.e2e.js": 5,
  "signup-state.e2e.js": 3,
  "local-only.e2e.js": 8,
};
const WALK_SECONDS = 16;
// The walks need a second forum; starting it takes this long.
const SECOND_FORUM_SECONDS = 25;

/** Whether a spec is a walk: those import visitor.js and run on a forum of their own (scripts/e2e.js). */
export const isWalk = (spec) => readFileSync(join(HERE, basename(spec)), "utf8").includes('from "./visitor.js"');

const walks = new Map();
const isKnownWalk = (spec) => {
  if (!walks.has(spec)) walks.set(spec, isWalk(spec));
  return walks.get(spec);
};
const secondsFor = (spec) => SECONDS[basename(spec)] ?? (isKnownWalk(spec) ? WALK_SECONDS : USUAL_SECONDS);

// How long a part takes: the plain files run four at a time, then the extras-*
// ones do, then the solo-* ones go one by one (scripts/e2e.js). Four at a time
// is never faster than the slowest file.
const AT_ONCE = 4;
export function secondsOf(specs) {
  const phase = (prefix) => specs.filter((spec) => basename(spec).startsWith(prefix)).map(secondsFor);
  const total = (seconds) => seconds.reduce((sum, next) => sum + next, 0);
  const [extras, solo] = [phase("extras-"), phase("solo-")];
  const walk = specs.filter(isKnownWalk).map(secondsFor);
  const plain = specs.filter((spec) => !/^(?:extras|solo)-/.test(basename(spec)) && !isKnownWalk(spec)).map(secondsFor);
  const shared = (seconds) => Math.max(0, ...seconds, total(seconds) / AT_ONCE);
  const walking = walk.length > 0 ? SECOND_FORUM_SECONDS + total(walk) : 0;
  return shared(plain) + shared(extras) + total(solo) + walking + total([...plain, ...extras]) / 1000; // the last bit settles ties
}

/** The specs of one part ("2/5"): the slowest go first, each to the part that stays quickest with it. */
export function partOf(specs, part) {
  const [, index = 0, count = 0] = (/^(\d+)\/(\d+)$/.exec(part) ?? []).map(Number);
  if (index < 1 || index > count) throw new Error(`--part takes something like 2/5, not "${part}"`);
  const parts = Array.from({ length: count }, () => []);
  for (const spec of [...specs].sort((a, b) => secondsFor(b) - secondsFor(a) || a.localeCompare(b, "en"))) {
    const costs = parts.map((mine) => secondsOf([...mine, spec]));
    parts[costs.indexOf(Math.min(...costs))]?.push(spec);
  }
  const mine = parts[index - 1] ?? [];
  if (mine.length === 0) throw new Error(`part ${part} has no specs: use fewer parts`);
  return mine.sort();
}
