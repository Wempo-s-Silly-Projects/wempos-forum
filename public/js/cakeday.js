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

// Cakeday (Discourse-parity C9, Discourse's discourse-cakeday plugin): a 🎂
// next to a member's name on the anniversary of the day they joined. Module
// "discourse-cakeday", off by default (optIn: nothing paints unless the page
// shell names it). Posts get a server boolean (author.cakeday), so the join
// time itself still never leaves the server there; the profile page already
// shows the join date, so it checks client-side with the same UTC rule.
// Birthdays are not part of this: the forum doesn't store a date of birth.
import { siteModuleOptedIn } from "./site-modules.js";

export const CAKEDAY_MODULE = "discourse-cakeday";

const monthDay = (date      )                   => [date.getUTCMonth(), date.getUTCDate()];
const isLeapYear = (year        )          => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// True on the UTC anniversary of joinedAt, from the first anniversary on.
// A 29 February join is celebrated on 1 March in other years (as Discourse does).
export function isCakeday(joinedAt                                           , now       = new Date())          {
  const joined = new Date(joinedAt ?? "");
  if (!Number.isFinite(joined.getTime())) return false;
  if (now.getUTCFullYear() <= joined.getUTCFullYear()) return false;
  const [jm, jd] = monthDay(joined);
  const [nm, nd] = monthDay(now);
  if (jm === nm && jd === nd) return true;
  return jm === 1 && jd === 29 && nm === 2 && nd === 1 && !isLeapYear(now.getUTCFullYear());
}

export function cakedayOn(doc = globalThis.document) {
  return siteModuleOptedIn(CAKEDAY_MODULE, doc);
}

// The 🎂 chip. textContent only; the label is translated.
export function createCakedayBadge(doc          , translate                         )                  {
  const badge = doc.createElement("span");
  badge.className = "role-badge role-badge-cake";
  badge.textContent = "\u{1F382}";
  badge.setAttribute("title", translate("cakeday.title"));
  badge.setAttribute("aria-label", translate("cakeday.title"));
  return badge;
}
