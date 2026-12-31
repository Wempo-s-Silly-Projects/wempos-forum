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

// What stands above the posts on the website's front page: the hello, and one
// card a day for somebody new (public/js/members/newcomer.js).
const DAY_MS = 86_400_000;
const FIRST_DAYS = 9;
// New tips get a new name, so everybody sees that card once more.
export const TIPS = "tips-2026-11-21";
const OFF = "onboarding-off";

// Which account days a card is for (`until` is no longer in), and when it fits.
// Something the forum didn't say never counts as a yes.
const CARDS = Object.freeze([
  { id: "welcome", from: 0, until: 1, fits: () => true },
  { id: "onboard-recovery", from: 1, until: 2, fits: ({ needsRecoveryEmail }) => needsRecoveryEmail === true },
  { id: "onboard-say-hi", from: 1, until: 3, fits: ({ postCount }) => postCount === 0 },
  { id: "onboard-profile", from: 3, until: 5, fits: ({ profileDefault }) => profileDefault === true },
  { id: "onboard-stuck", from: 5, until: 8, fits: ({ postCount }) => postCount === 0 },
  { id: "onboard-things", from: 8, until: FIRST_DAYS, fits: (_facts, hasPolls) => hasPolls },
]);

const dayOf = (joinedAt, at) => Math.floor((at - Date.parse(joinedAt ?? "")) / DAY_MS);

/** The one card to show now, or null. away: { card id: when it was put away }. */
export function nextCard({ joinedAt, onboarding }, away, now = Date.now(), hasPolls = true) {
  const tips = TIPS in away ? null : TIPS;
  const day = dayOf(joinedAt, now);
  if (Number.isNaN(day) || day >= FIRST_DAYS) return tips;
  // This clock may run a little behind the forum's.
  const today = Math.max(0, day);
  if (Object.entries(away).some(([id, at]) => id !== OFF && dayOf(joinedAt, at) === today)) return null;
  const card = !(OFF in away) && CARDS.find(({ id, from, until, fits }) => today >= from && today < until && !(id in away) && fits(onboarding ?? {}, hasPolls));
  return card ? card.id : tips;
}

export const cardsOn = (away) => !(OFF in away);
export function turnCards(away, isOn, now = Date.now()) {
  const rest = Object.fromEntries(Object.entries(away).filter(([id]) => id !== OFF));
  return isOn ? rest : { ...rest, [OFF]: now };
}

/** The front page's hello. */
export const helloLines = ({ say }, siteName) => [
  say("feed.introTitle", "{siteName}: have fun and meet new people!", { siteName }),
  say("intro.welcome", "welcome to my Forum! anyone is welcome. anyways bye, and i hope you enjoy:3"),
  [["Online", "always online"], ["Themes", "custom profile themes"], ["Flairs", "flairs"], ["Banners", "banners"], ["More", "and more!"]].map(([name, english]) => say(`intro.interest${name}`, english)).join(" · "),
];

/** A card as lines, its title first. Where the website has a link, this has the command. */
export function cardLines(id, { username, onboarding, invitedBy }, { say }) {
  const text = (key, english, vars) => say(`newcomer.${key}`, english, vars);
  const start = Number(onboarding?.startHereId);
  const cards = {
    welcome: () => [
      text("onboardWelcomeTitle", "welcome! pull up a chair :3"),
      ...(invitedBy ? [`${invitedBy} invited you.`] : []),
      text("welcomeBody", "so glad you're here! this is a small, friendly spot. here are a few easy ways to jump in:"),
      Number.isSafeInteger(start) && start > 0 ? `- ${text("onboardStartHere", "start here: the welcome post")} (post ${start})` : `- ${text("linkGeneral", "say hi in general chatter :3")} (board general)`,
      `- ${text("linkShowcase", "peek at what people are making in show & tell")} (board showcase)`,
      `- ${text("linkRules", "skim the house rules (they're short!)")} (rules)`,
      `- ${text("tourStart", "take a quick tour")} (tour)`,
      text("sayHi", "psst: a quick hello is the easiest way to make friends here. nobody bites :3"),
    ],
    "onboard-recovery": () => [text("onboardRecoveryTitle", "want to add a recovery email?"), text("onboardRecoveryBody", "it'll help you get back into your account if you forget your password. totally optional."), "- email set you@example.com"],
    "onboard-say-hi": () => [text("onboardSayHiTitle", "say hi?"), text("onboardSayHiBody", "a quick hello is the easiest way in. tell everyone what you're playing or building!"), "- post new --board general"],
    "onboard-profile": () => [text("onboardProfileTitle", "make your profile yours"), text("onboardProfileBody", "add an avatar, a colour or a flair so people can spot you in the replies."), `- member ${username}`, "- help me edit"],
    "onboard-stuck": () => [text("onboardStuckTitle", "stuck on a build?"), text("onboardStuckBody", "ask away! someone's usually around to lend a hand :3"), "- post new --board help"],
    "onboard-things": () => [text("onboardThingsTitle", "things you might like"), `- ${text("onboardThingsPolls", "vote in the forum's polls")} (board polls)`],
    [TIPS]: () => [
      text("tipsTitle", "tricks to try"), text("tipsBody", "a few handy things that just landed:"),
      `- ${text("tipSpoilers", "hide spoilers by wrapping text in double bars: ||like this||")}`,
      "- leave the text out and your own editor opens, so a long post is easy",
      `- ${text("tipPostKeys", "on a post, press J and K to hop between replies")} (browse)`,
    ],
  };
  return cards[id]();
}

/** The quick tour's three stops. */
export const TOUR = Object.freeze([
  "you: `me` shows your account, `notifications` what's new for you, and `help settings` has the rest.",
  "finding things: `search tea` looks through posts and members. `emoji find heart` finds an emoji.",
  "looks: your terminal's own colours are used. NO_COLOR=1 turns them off, and `language` picks another language.",
]);
