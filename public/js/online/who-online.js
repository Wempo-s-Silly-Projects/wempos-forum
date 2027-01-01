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

// The card in the corner that says who's here. Asking for it also tells the
// forum that this member is. Members who hide are left out by the server.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { i18nReady, t } from "../core/i18n.js";
import { liveConnected, liveSettled } from "../core/live.js";
import { profileHref } from "../core/people.js";
import { startPoll } from "../core/poll.js";
import { isQuiet } from "../core/ready.js";
import { isStaff } from "../core/state.js";

const EVERY_MS = 60_000;
const NAMES_MAX = 12;

let card = null;
let viewer;
let poll = null;

/** Admins, then members, at most `max` names together. `more`: how many didn't fit. */
export function rosterGroups(online, max = NAMES_MAX) {
  const people = online.filter((member) => typeof member?.username === "string" && member.username);
  const [staff, members] = [people.filter(isStaff), people.filter((member) => !isStaff(member))];
  return {
    groups: [{ key: "staff", people: staff, shown: staff.slice(0, max) }, { key: "members", people: members, shown: members.slice(0, Math.max(0, max - staff.length)) }]
      .filter((group) => group.people.length),
    more: Math.max(0, people.length - max),
  };
}

const LABELS = Object.freeze({ staff: "online.staff", members: "online.members" });

const groupBox = ({ key, people, shown }) => el("div", { class: "who-online-group", data: { group: key } },
  el("p", { class: "who-online-group-heading", text: t(LABELS[key], { count: people.length }) }),
  shown.map(({ username }) => el("a", { class: "who-online-name", href: profileHref(username), "data-app-link": true, text: username })));

export function showRoster(online) {
  const { groups, more } = rosterGroups(online);
  card ??= document.body.appendChild(el("aside", { class: "who-online" }));
  card.replaceChildren(
    el("h2", { class: "who-online-heading", "aria-label": t("online.headingWithCount", { count: online.length }) },
      t("online.heading"), el("span", { class: "who-online-count", "aria-hidden": "true", text: online.length })),
    el("p", { class: "who-online-note", text: t("online.note") }),
    el("div", { class: "who-online-list" }, groups.map(groupBox), more > 0 && el("span", { class: "who-online-more", text: t("online.more", { count: more }) })));
  card.hidden = false;
}

const readRoster = async () => {
  const { online } = await api("/api/presence");
  return Array.isArray(online) ? online : [];
};

// "I'm here" answers with the roster. When that fails, reading alone may still work.
const checkIn = async () => {
  const answer = await api("/api/presence", { method: "POST", body: { roster: true } }).catch(() => null);
  return Array.isArray(answer?.online) ? answer.online : readRoster();
};

/** Starts asking for this viewer, or starts over when it's somebody else. latest(): what the live connection said. */
export async function watchRoster(user, latest) {
  const now = user ? `member:${user.id}` : "guest";
  // A guest on ready pages asks nothing, so there's no card.
  if (now === viewer || (!user && isQuiet())) return;
  viewer = now;
  poll?.stop();
  poll = null;
  await i18nReady();
  await liveSettled();
  if (viewer !== now) return;
  if (liveConnected() && latest()) showRoster(latest());
  poll = startPoll({
    key: `presence:${now}`,
    every: EVERY_MS,
    load: user ? checkIn : readRoster,
    apply({ ok, value }) {
      if (ok) showRoster(value);
      else if (card) card.hidden = true;
    },
    paused: liveConnected,
  });
}
