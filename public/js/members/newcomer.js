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

// The cards on the front page for somebody new: a welcome on day one, one small
// nudge on some of the days after, and the tips card for everybody once. At most
// one a day. What was put away is kept in this browser only.
import { el, jumpTo } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { profileHref } from "../core/people.js";
import { moduleOn } from "../core/site.js";
import { emit } from "../core/bus.js";
import { device } from "../core/storage.js";

const KEY = "forum-newcomer-dismissed";
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_DAYS = 9;
// New tips get a new name, so everybody sees that card once more.
const TIPS = "tips-2026-11-21";
const OFF = "onboarding-off";

// Which account days a card is for (`until` is no longer in), and when it fits.
// Something the server didn't say never counts as a yes.
const CARDS = Object.freeze([
  { id: "welcome", from: 0, until: 1, fits: () => true },
  { id: "onboard-recovery", from: 1, until: 2, fits: ({ needsRecoveryEmail }) => needsRecoveryEmail === true },
  { id: "onboard-say-hi", from: 1, until: 3, fits: ({ postCount }) => postCount === 0 },
  { id: "onboard-profile", from: 3, until: 5, fits: ({ profileDefault }) => profileDefault === true },
  { id: "onboard-stuck", from: 5, until: 8, fits: ({ postCount }) => postCount === 0 },
  { id: "onboard-things", from: 8, until: FIRST_DAYS, fits: (_facts, on) => on("polls") || on("chat") },
]);

// ---- what's put away ------------------------------------------------------------------

const keyFor = (userId) => `${KEY}:u${userId}`;

function putAway(userId) {
  try {
    const kept = JSON.parse(device.get(keyFor(userId)) ?? "{}");
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}

const keep = (userId, map) => {
  device.set(keyFor(userId), JSON.stringify(map));
  return map;
};

export const cardsOn = (userId) => !(OFF in putAway(userId));

export function turnCards(userId, wanted) {
  const rest = Object.entries(putAway(userId)).filter(([id]) => id !== OFF);
  keep(userId, { ...Object.fromEntries(rest), ...(wanted ? {} : { [OFF]: Date.now() }) });
}

export const forgetNewcomer = () => device.removeAll(`${KEY}:`);

// ---- which card -----------------------------------------------------------------------

const dayOf = (joinedAt, at) => Math.floor((at - Date.parse(joinedAt ?? "")) / DAY_MS);

/** The one card to show now, or null. away: { card id: when it was put away }. */
export function nextCard({ joinedAt, onboarding }, away, now = Date.now(), on = moduleOn) {
  const tips = TIPS in away ? null : TIPS;
  const day = dayOf(joinedAt, now);
  if (Number.isNaN(day) || day >= FIRST_DAYS) return tips;
  // This clock may run a little behind the server's.
  const today = Math.max(0, day);
  if (Object.entries(away).some(([id, at]) => id !== OFF && dayOf(joinedAt, at) === today)) return null;
  const card = !(OFF in away) && CARDS.find(({ id, from, until, fits }) => today >= from && today < until && !(id in away) && fits(onboarding ?? {}, on));
  return card ? card.id : tips;
}

// ---- drawing it -------------------------------------------------------------------------

const copy = (text) => el("p", { class: "newcomer-copy", text });
const linkItem = (href, text) => el("li", {}, el("a", { class: "newcomer-link", href, "data-app-link": "", text }));
const links = (...items) => el("ul", { class: "newcomer-links" }, items.map(([href, text]) => linkItem(href, text)));

function welcome({ onboarding, invitedBy }) {
  const start = Number(onboarding?.startHereId);
  const tour = el("div", { class: "newcomer-tour-place" });
  emit("place", "tour-button", tour);
  return {
    title: "newcomer.onboardWelcomeTitle",
    hide: "newcomer.hideWelcome",
    body: [
      invitedBy && el("p", { class: "newcomer-invited", text: t("invite.invitedBy", { name: invitedBy }) }),
      copy(t("newcomer.welcomeBody")),
      links(Number.isSafeInteger(start) && start > 0 ? [`/posts/${start}`, t("newcomer.onboardStartHere")] : ["/c/general", t("newcomer.linkGeneral")],
        ["/c/showcase", t("newcomer.linkShowcase")], ["/rules", t("newcomer.linkRules")]),
      tour,
      el("p", { class: "newcomer-nudge", text: t("newcomer.sayHi") }),
    ],
  };
}

const nudge = (name, href, text) => ({ title: `newcomer.${name}Title`, hide: "newcomer.hideOnboard", body: [copy(t(`newcomer.${name}Body`)), links([href, text])] });

const things = () => ({
  title: "newcomer.onboardThingsTitle",
  hide: "newcomer.hideOnboard",
  body: [el("ul", { class: "newcomer-tips" },
    moduleOn("polls") && linkItem("/c/polls", t("newcomer.onboardThingsPolls")),
    moduleOn("chat") && el("li", {}, el("button", {
      type: "button", class: "button button-quiet newcomer-chat", text: t("newcomer.onboardThingsChat"),
      on: { click: () => document.querySelector(".chat-widget-launcher")?.click() },
    })))],
});

const tips = () => ({
  title: "newcomer.tipsTitle",
  hide: "newcomer.hideTips",
  body: [copy(t("newcomer.tipsBody")), el("ul", { class: "newcomer-tips" },
    ["tipSpoilers", "tipShortcut", "tipPostKeys", "tipPinnedChats"].map((tip) => el("li", { text: t(`newcomer.${tip}`) })))],
});

const CONTENT = Object.freeze({
  welcome,
  "onboard-recovery": () => nudge("onboardRecovery", "/?settings=security", t("newcomer.onboardRecoveryLink")),
  "onboard-say-hi": () => nudge("onboardSayHi", "/c/general", t("newcomer.linkGeneral")),
  "onboard-profile": ({ username }) => nudge("onboardProfile", profileHref(username), t("newcomer.onboardProfileLink")),
  "onboard-stuck": () => nudge("onboardStuck", "/c/help", t("boards.helpLabel")),
  "onboard-things": things,
  [TIPS]: tips,
});

function drawCard(id, user, away, hide) {
  const { title, hide: hideLabel, body } = CONTENT[id](user);
  // The first card of somebody's first days says where to turn them off.
  const first = id !== TIPS && !CARDS.some((card) => card.id in away);
  return el("section", { class: "newcomer-card", data: { card: id }, "aria-labelledby": `newcomer-title-${id}` },
    el("h2", { class: "newcomer-title", id: `newcomer-title-${id}`, tabindex: -1, text: t(title) }),
    body,
    first && el("p", { class: "newcomer-off-hint muted", text: t("newcomer.onboardOffHint", { settings: t("common.settings"), notifications: t("settingsGroups.notifications") }) }),
    el("button", { type: "button", class: "button button-secondary newcomer-dismiss", "aria-label": t(hideLabel), text: t("newcomer.gotIt"), on: { click: () => hide(id) } }));
}

/** Puts today's card in its place, and the next one when that's put away. */
export function fillNewcomer(slot, user) {
  const show = (id, away) => slot.replaceChildren(drawCard(id, user, away, hide));
  const hide = (id) => {
    const away = keep(user.id, { ...putAway(user.id), [id]: Date.now() });
    const next = nextCard(user, away);
    if (next) {
      show(next, away);
      jumpTo(slot.querySelector(".newcomer-title"), "nearest");
      return;
    }
    const done = el("p", { class: "newcomer-done", role: "status", text: t("newcomer.allSet") });
    slot.replaceChildren(done);
    jumpTo(done, "nearest");
  };
  const away = putAway(user.id);
  const first = nextCard(user, away);
  if (first) show(first, away);
}
