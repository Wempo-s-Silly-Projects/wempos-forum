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

// A poll under a post: the bars, and the buttons to vote and to run it.
import { el } from "../core/dom.js";
import { currentLocale, t, tn } from "../core/i18n.js";
import { icon } from "../core/icons.js";

const UNITS = [["day", 86_400], ["hour", 3600], ["minute", 60]];
const DEADLINES = [["", "None"], ["3600", "Hour"], ["86400", "Day"], ["604800", "Week"], ["2592000", "Month"]];

/** "in 3 hours", or "" when there's no end or it's over. */
export function closesIn(closesAt, { now = Date.now(), locale = currentLocale() } = {}) {
  const left = (Date.parse(closesAt ?? "") - now) / 1000;
  if (!(left > 0)) return "";
  const [unit, seconds] = UNITS.find(([, size]) => left >= size) ?? UNITS.at(-1);
  return new Intl.RelativeTimeFormat(locale, { numeric: "always" }).format(Math.max(1, Math.round(left / seconds)), unit);
}

function row(option, poll, total, viewer) {
  const count = Number(option.count) || 0;
  const share = `${total > 0 ? Math.round((count / total) * 100) : 0}%`;
  const mine = poll.viewerOption === option.id;
  const fill = el("span", { class: "poll-bar-fill" });
  fill.style.width = share;
  return el("div", { class: viewer && mine ? "poll-row poll-row-yours" : "poll-row" },
    viewer && !poll.closed && el("button", {
      type: "button", class: "button button-quiet poll-vote", data: { action: "poll-vote", optionId: option.id },
      "aria-pressed": String(mine), "aria-label": t("polls.voteFor", { label: option.label }),
    }, icon("poll")),
    el("span", { class: "poll-label", text: option.label }),
    el("span", { class: "poll-bar" }, fill),
    el("span", { class: "poll-count", text: count }),
    el("span", { class: "poll-percent", text: share }),
    viewer && mine && el("span", { class: "poll-yours", text: t("polls.yourVote") }));
}

const button = (action, name, label, data) => el("button", { type: "button", class: `button ${name}`, data: { action, ...data }, text: label });
const small = (name, text) => el("p", { class: `${name} muted`, text });

const manage = (poll) => [
  button("poll-close", "button-secondary poll-manage", t(poll.closed ? "polls.reopen" : "polls.close"), { closed: String(!poll.closed), icon: poll.closed ? "lock-open" : "lock" }),
  !poll.closed && el("div", { class: "poll-deadline" },
    el("select", { class: "poll-deadline-select", "aria-label": t("polls.deadlineLabel") },
      DEADLINES.map(([value, name]) => el("option", { value, text: t(`polls.deadline${name}`) }))),
    button("poll-deadline", "button-quiet poll-deadline-save", t("polls.deadlineSave"), { icon: "save" })),
];

export function pollBlock(poll, viewer) {
  if (!poll?.options?.length) return null;
  const total = Math.max(0, Number(poll.totalVotes) || 0);
  const time = closesIn(poll.closesAt);
  return el("div", { class: "post-poll" },
    el("p", { class: "poll-question", text: poll.question }),
    poll.options.map((option) => row(option, poll, total, viewer)),
    el("p", { class: "poll-total", text: tn("polls.total", total) }),
    poll.closed ? small("poll-closed", t("polls.closed")) : time && small("poll-closes", t("polls.closesIn", { time })),
    viewer && !poll.closed && (poll.viewerOption ?? null) !== null && [
      small("poll-hint", t("polls.changeHint")),
      button("poll-unvote", "button-quiet poll-unvote", t("polls.unvote"), { icon: "x" }),
    ],
    viewer && poll.canManage && manage(poll));
}
