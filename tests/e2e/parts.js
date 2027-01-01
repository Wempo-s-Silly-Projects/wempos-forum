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

// Seconds per file: the middle of six runs on GitHub on 2026-12-31, with the
// forum a file starts for itself. A new file counts as usual until the next look.
// Only for sharing the work out evenly; a wrong number just makes a part slower.
const USUAL_SECONDS = 40;
const SECONDS = {
  "admin-desk.e2e.js": 115,
  "admin-media.e2e.js": 110,
  "admin-bans.e2e.js": 106,
  "solo-owner-settings.e2e.js": 93,
  "extras-owner-words.e2e.js": 89,
  "admin-cases.e2e.js": 88,
  "extras-admin-post-tools.e2e.js": 87,
  "ready-pages.e2e.js": 85,
  "ready-search.e2e.js": 110,
  "deep-page1-thread.e2e.js": 73,
  "owner-settings.e2e.js": 70,
  "read.e2e.js": 69,
  "ownership.e2e.js": 64,
  "deep-page1-phone.e2e.js": 60,
  "deep-past-first-day.e2e.js": 60,
  "deep-page1-writing.e2e.js": 59,
  "deep-members-profile.e2e.js": 58,
  "offline.e2e.js": 58,
  "extras-deep-app-small.e2e.js": 55,
  "extras-owner-links.e2e.js": 55,
  "extras-deep-staff-rules.e2e.js": 54,
  "removal-desk.e2e.js": 53,
  "solo-admin-gates.e2e.js": 53,
  "start-up.e2e.js": 53,
  "deep-app-writing.e2e.js": 52,
  "deep-server1-pictures.e2e.js": 52,
  "deep-staff-automod.e2e.js": 52,
  "extras-admin-staff-tools.e2e.js": 52,
  "extras-deep-more-server.e2e.js": 52,
  "extras-posts-edits.e2e.js": 52,
  "ownership-recovery.e2e.js": 52,
  "deep-app-showing.e2e.js": 51,
  "extras-posts-mine.e2e.js": 51,
  "push.e2e.js": 51,
  "removal-desk-off.e2e.js": 51,
  "deep-members-signin.e2e.js": 50,
  "deep-more-doors.e2e.js": 50,
  "deep-read-posting.e2e.js": 50,
  "extras-deep-server1-posts.e2e.js": 50,
  "staff-desk.e2e.js": 50,
  "solo-deep-owner-forum.e2e.js": 65,
  "deep-mixed-writing.e2e.js": 48,
  "member-account-block.e2e.js": 48,
  "deep-past-account.e2e.js": 47,
  "admin-thread-tools.e2e.js": 46,
  "extras-polytoria-worlds.e2e.js": 46,
  "member-posts-follow.e2e.js": 45,
  "deep-past-reading.e2e.js": 44,
  "deep-pick-rules.e2e.js": 44,
  "extras-deep-mixed-rules.e2e.js": 44,
  "solo-deep-app-site.e2e.js": 44,
  "deep-app-moving.e2e.js": 43,
  "deep-server1-account.e2e.js": 43,
  "extras-account-extras.e2e.js": 43,
  "extras-deep-server1-people.e2e.js": 42,
  "deep-mixed-browser.e2e.js": 41,
  "extras-fediverse.e2e.js": 41,
  "extras-owner-watched-words.e2e.js": 41,
  "member-posts-limits.e2e.js": 41,
  "deep-app-robots.e2e.js": 40,
  "deep-members-people.e2e.js": 40,
  "deep-page1-lists.e2e.js": 40,
  "deep-past-page.e2e.js": 40,
  "deep-read-page.e2e.js": 40,
  "member-account-password.e2e.js": 39,
  "owner-refused.e2e.js": 39,
  "deep-app-screens.e2e.js": 38,
  "extras-deep-staff-tools.e2e.js": 38,
  "member-posts-react.e2e.js": 38,
  "owner-safety.e2e.js": 38,
  "deep-server1-live.e2e.js": 37,
  "extras-deep-members-cards.e2e.js": 37,
  "extras-deep-read-lists.e2e.js": 37,
  "extras-deep-server1-modules.e2e.js": 37,
  "deep-members-own.e2e.js": 36,
  "deep-mixed-doors.e2e.js": 36,
  "deep-read-thread.e2e.js": 36,
  "extras-deep-owner-words.e2e.js": 36,
  "extras-deep-read-mine.e2e.js": 36,
  "deep-more-page.e2e.js": 35,
  "deep-read-saved.e2e.js": 35,
  "member-posts-alerts.e2e.js": 35,
  "deep-server2-posts.e2e.js": 34,
  "deep-staff-bans.e2e.js": 34,
  "solo-deep-more-forum.e2e.js": 34,
  "member-account-notices.e2e.js": 33,
  "deep-more-desk.e2e.js": 32,
  "deep-pick-page.e2e.js": 32,
  "extras-deep-pick-rules.e2e.js": 32,
  "member-posts-rules.e2e.js": 32,
  "deep-app-fun.e2e.js": 31,
  "deep-page2-members-people.e2e.js": 31,
  "deep-staff-reports.e2e.js": 31,
  "member-account-wall.e2e.js": 31,
  "deep-app-sending.e2e.js": 30,
  "deep-members-alerts.e2e.js": 30,
  "member-posts-compose.e2e.js": 30,
  "owner-roles.e2e.js": 30,
  "deep-members-newcomer.e2e.js": 29,
  "deep-mixed-desk.e2e.js": 29,
  "deep-owner-desk.e2e.js": 29,
  "deep-server1-staff.e2e.js": 29,
  "extras-posts-answers.e2e.js": 29,
  "live-members.e2e.js": 29,
  "member-account-share.e2e.js": 29,
  "member-account-twofactor.e2e.js": 29,
  "visitor-forms.e2e.js": 29,
  "deep-server1-robots.e2e.js": 28,
  "visitor-links.e2e.js": 28,
  "deep-staff-cases.e2e.js": 27,
  "member-account-settings.e2e.js": 27,
  "solo-deep-server1-site.e2e.js": 27,
  "visitor-doors.e2e.js": 27,
  "deep-members-wall.e2e.js": 26,
  "deep-staff-people.e2e.js": 26,
  "extras-deep-more-page.e2e.js": 26,
  "solo-owner-look.e2e.js": 26,
  "visitor-pages.e2e.js": 26,
  "deep-page1-shell.e2e.js": 25,
  "deep-staff-threads.e2e.js": 25,
  "extras-deep-members-settings.e2e.js": 25,
  "member-account-profile.e2e.js": 25,
  "member-posts-tags.e2e.js": 25,
  "deep-read-feed.e2e.js": 24,
  "deep-server2-staff.e2e.js": 24,
  "extras-posts-staff.e2e.js": 24,
  "members.e2e.js": 24,
  "owner-desk-pages.e2e.js": 24,
  "deep-page1-cards.e2e.js": 23,
  "deep-page2-desk-cases.e2e.js": 23,
  "deep-page2-desk-lists.e2e.js": 23,
  "deep-page2-fun-offline.e2e.js": 23,
  "deep-page2-members-door.e2e.js": 23,
  "deep-past-desk.e2e.js": 23,
  "member-posts-attach.e2e.js": 23,
  "painted.e2e.js": 23,
  "solo-deep-past-limits.e2e.js": 23,
  "deep-members-joining.e2e.js": 22,
  "deep-page2-members-self.e2e.js": 22,
  "member-account-look.e2e.js": 22,
  "owner-filter.e2e.js": 22,
  "solo-account-old.e2e.js": 22,
  "solo-owner-approval.e2e.js": 22,
  "deep-page2-members-safety.e2e.js": 21,
  "extras-deep-past-account.e2e.js": 21,
  "member-account-delete.e2e.js": 21,
  "solo-visitor-gates.e2e.js": 21,
  "extras-deep-read-answers.e2e.js": 20,
  "extras-owner-refused.e2e.js": 20,
  "extras-visitor-pages.e2e.js": 20,
  "member-account-people.e2e.js": 20,
  "solo-deep-more-settings.e2e.js": 20,
  "write.e2e.js": 20,
  "deep-staff-numbers.e2e.js": 19,
  "member-account-passkeys.e2e.js": 19,
  "deep-page1-text.e2e.js": 18,
  "deep-read-search.e2e.js": 18,
  "solo-deep-mixed-rules.e2e.js": 18,
  "member-account-colours.e2e.js": 17,
  "deep-server2-people.e2e.js": 16,
  "extras-deep-past-reading.e2e.js": 16,
  "extras-posts-shared.e2e.js": 16,
  "solo-deep-read-limits.e2e.js": 16,
  "deep-more-look.e2e.js": 15,
  "deep-pick-removal.e2e.js": 15,
  "extras-deep-past-desk.e2e.js": 14,
  "member-account-appearance.e2e.js": 14,
  "member-posts-folders.e2e.js": 14,
  "visitor-missing.e2e.js": 14,
  "visitor-signup.e2e.js": 14,
  "deep-page2-desk-import.e2e.js": 13,
  "deep-page2-desk-look.e2e.js": 13,
  "deep-staff-safety.e2e.js": 13,
  "member-account-emoji.e2e.js": 13,
  "member-posts-polls.e2e.js": 13,
  "polytoria.e2e.js": 13,
  "solo-deep-members-rules.e2e.js": 13,
  "solo-deep-server1-import.e2e.js": 13,
  "deep-owner-gallery.e2e.js": 12,
  "solo-account-hide.e2e.js": 12,
  "visitor-limits.e2e.js": 12,
  "deep-read-robots.e2e.js": 11,
  "extras-deep-server2-modules.e2e.js": 11,
  "import.e2e.js": 11,
  "member-account-phone.e2e.js": 11,
  "member-posts-offline.e2e.js": 11,
  "solo-signup-cap.e2e.js": 11,
  "deep-page1-modules.e2e.js": 10,
  "deep-server2-robots.e2e.js": 10,
  "solo-deep-owner-filter.e2e.js": 10,
  "text.e2e.js": 9,
  "deep-more-import.e2e.js": 8,
  "deep-pick-import.e2e.js": 8,
  "extras-deep-more-modules.e2e.js": 8,
  "extras-deep-pick-fediverse.e2e.js": 8,
  "imported-closely.e2e.js": 8,
  "shell.e2e.js": 8,
  "deep-pick-look.e2e.js": 7,
  "local-only.e2e.js": 7,
  "solo-deep-pick-settings.e2e.js": 7,
  "solo-deep-pick-timer.e2e.js": 7,
  "solo-deep-staff-network.e2e.js": 7,
  "deep-past-build.e2e.js": 6,
  "posts.e2e.js": 6,
  "solo-deep-pick-import.e2e.js": 6,
  "deep-past-import.e2e.js": 5,
  "identity.e2e.js": 5,
  "deep-page2-keys-and-phones.e2e.js": 4,
  "extras-smoke.e2e.js": 4,
  "deep-more-discourse.e2e.js": 3,
  "signup-state.e2e.js": 2,
  "live.e2e.js": 1,
  "tour-and-fun.e2e.js": 1,
};
const WALK_SECONDS = 16;
// The walks need a second forum; starting it takes this long.
const SECOND_FORUM_SECONDS = 48;

/** Whether a spec is a walk: those import visitor.js and run on a forum of their own (scripts/e2e.js). */
export const isWalk = (spec) => readFileSync(join(HERE, basename(spec)), "utf8").includes('from "./visitor.js"');

const walks = new Map();
const isKnownWalk = (spec) => {
  if (!walks.has(spec)) walks.set(spec, isWalk(spec));
  return walks.get(spec);
};
const secondsFor = (spec) => SECONDS[basename(spec)] ?? (isKnownWalk(spec) ? WALK_SECONDS : USUAL_SECONDS);

const AT_ONCE = 4;
// Files start in order of name, each on the first of the four that is done.
function sharedSeconds(specs) {
  return Math.max(...[...specs].sort().reduce((busy, spec) => {
    const first = busy.indexOf(Math.min(...busy));
    return busy.map((seconds, at) => (at === first ? seconds + secondsFor(spec) : seconds));
  }, Array(AT_ONCE).fill(0)));
}

// How long a part takes: the plain files run four at a time, then the extras-*
// ones do, then the solo-* ones and the walks go one by one (scripts/e2e.js).
export function secondsOf(specs) {
  const total = (some) => some.reduce((sum, spec) => sum + secondsFor(spec), 0);
  const phase = (prefix) => specs.filter((spec) => basename(spec).startsWith(prefix));
  const walk = specs.filter(isKnownWalk);
  const plain = specs.filter((spec) => !/^(?:extras|solo)-/.test(basename(spec)) && !isKnownWalk(spec));
  const walking = walk.length > 0 ? SECOND_FORUM_SECONDS + total(walk) : 0;
  return sharedSeconds(plain) + sharedSeconds(phase("extras-")) + total(phase("solo-")) + walking + total(specs) / 1000; // the last bit settles ties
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
