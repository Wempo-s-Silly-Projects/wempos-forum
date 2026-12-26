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

// The fun extras. Nothing here is needed for reading or writing, so each part
// is only fetched when the page has something for it to do.
import { on } from "../core/bus.js";
import { isTyping } from "../core/dom.js";
import { moduleOn, moduleOptedIn } from "../core/site.js";
import { device } from "../core/storage.js";
import { BADGE_SEEN, isOn, mayMove } from "./switches.js";

const CHIME = Object.freeze([0.4, 0, 880, 0.01, 0.05, 0.2, 0, 1.5, 0, 0, 220, 0.06]);
const CHIME_GAP_MS = 4000;
const SECRET = Object.freeze(["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"]);
const MOVING = ".profile-next-badge, .personal-intro h1";
const SATURDAY = 6;

// Extras: when one doesn't load, the page is fine without it.
const quietly = (work) => work.catch(() => null);

/** Takes each key; true when the last ones were the secret. */
export function secretReader() {
  let typed = [];
  return (key) => {
    typed = [...typed, key.length === 1 ? key.toLowerCase() : key].slice(-SECRET.length);
    const right = SECRET.every((wanted, index) => typed[index] === wanted);
    if (right) typed = [];
    return right;
  };
}

/** Answers true for a count that went up. The first one is what was there already. */
export function riseWatcher() {
  let before = null;
  return (count) => {
    const rose = before !== null && count > before;
    before = count;
    return rose;
  };
}

function watchUnread() {
  const rose = riseWatcher();
  let last = -Infinity;
  on("unread", (source, count) => {
    if (source !== "notifications" || !rose(count) || !isOn("sounds") || Date.now() - last < CHIME_GAP_MS) return;
    last = Date.now();
    quietly(import("/js/vendor/zzfx.js").then(({ zzfx }) => zzfx(...CHIME)));
  });
}

function watchKeys() {
  const isSecret = secretReader();
  let opening = false;
  document.addEventListener("keydown", async ({ key, target }) => {
    if (typeof key !== "string" || isTyping(target) || !isSecret(key)) return;
    if (opening || !mayMove("easterEggs") || document.querySelector(".fun-toy")) return;
    opening = true;
    await quietly(import("./toy.js").then(({ openToy }) => openToy()));
    opening = false;
  });
}

let fools = null;
// Loaded on a Saturday; from then on it also ends what it started.
async function checkSaturday() {
  const due = document.querySelector('meta[name="saturday-fools"]')?.content === "on" && moduleOn("fun");
  if (!due || (!fools && new Date().getDay() !== SATURDAY)) return;
  fools ??= await quietly(import("./fools.js"));
  fools?.checkFools();
}

const PLACES = Object.freeze({
  "fun-switches": async (box) => moduleOn("fun") && box.append((await import("./settings.js")).switchPanel()),
  tutorial: async (box) => moduleOptedIn("discourse-narrative-bot") && (await import("./settings.js")).addTutorial(box),
  "tour-button": async (box) => box.append((await import("./tour.js")).tourButton()),
  "sketch-button": async (box, takeFile) => isOn("sketch") && box.append((await import("./sketch.js")).sketchButton(takeFile)),
});

export default {
  modules: [],
  onStart() {
    on("place", (name, box, extra) => { if (Object.hasOwn(PLACES, name)) quietly(PLACES[name](box, extra)); });
    watchUnread();
    watchKeys();
    checkSaturday();
    document.addEventListener("visibilitychange", checkSaturday);
    addEventListener("focus", checkSaturday);
  },
  onSignOut: () => device.removeAll(BADGE_SEEN),
  afterPage(page) {
    fools?.afterPage(page);
    const wanted = page.querySelector(MOVING) && (isOn("confetti") || isOn("motion") || mayMove("heroType"));
    if (wanted) quietly(import("./effects.js").then(({ runEffects }) => runEffects(page)));
  },
};
