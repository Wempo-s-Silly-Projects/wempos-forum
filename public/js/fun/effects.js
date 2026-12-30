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

// What moves on a page: confetti for a new badge, a star on the badge line,
// and the welcome line typing itself.
import { el, reducedMotion } from "../core/dom.js";
import { state } from "../core/state.js";
import { device } from "../core/storage.js";
import { vendorScript } from "../core/vendor.js";
import { STAR } from "./star.js";
import { funStyles } from "./styles.js";
import { BADGE_SEEN, isOn, mayMove } from "./switches.js";

// ---- confetti ----------------------------------------------------------------

const BADGES = Object.freeze(["profile.badgeNew", "profile.badgeStandard", "profile.badgeBig", "profile.badgeMega", "profile.badgeFamous"]);
const CONFETTI = Object.freeze({ particleCount: 120, spread: 70, origin: { y: 0.6 }, disableForReducedMotion: true });
const CONFETTI_MS = 4000;

/** A first look at somebody's badge is no news; only a higher one is. */
export const isNewBadge = (now, before) => BADGES.includes(before) && BADGES.indexOf(now) > BADGES.indexOf(before);

async function throwConfetti() {
  const confetti = await vendorScript("confetti", "confetti.browser.js");
  const canvas = el("canvas", { class: "fun-confetti-canvas", "aria-hidden": "true" });
  document.body.append(canvas);
  // The page's rules don't allow the kind of worker it would start.
  const fire = confetti.create(canvas, { resize: true, useWorker: false });
  fire(CONFETTI);
  setTimeout(() => {
    fire.reset();
    canvas.remove();
  }, CONFETTI_MS);
}

async function celebrate(line) {
  const badge = line.dataset.funBadge;
  if (!isOn("confetti") || !state.user || !BADGES.includes(badge)) return;
  const key = BADGE_SEEN + state.user.id;
  const before = device.get(key);
  // Can't remember it: then it would be news on every visit.
  if (device.set(key, badge) && isNewBadge(badge, before) && !reducedMotion()) await throwConfetti();
}

// ---- the badge line ----------------------------------------------------------

const TILT = Object.freeze({ max: 8, speed: 400, scale: 1.03, glare: false, gyroscope: false });

async function decorate(line) {
  if (!isOn("motion")) return;
  const still = reducedMotion();
  const star = el("span", { class: "fun-badge-art", "aria-hidden": "true" });
  line.prepend(star);
  line.classList.add("fun-badge-card");
  try {
    const lottie = await vendorScript("lottie", "lottie_light.min.js");
    const animation = lottie.loadAnimation({ container: star, renderer: "svg", loop: false, autoplay: !still, animationData: structuredClone(STAR) });
    if (still) animation.goToAndStop(STAR.op - 1, true); // on its first frame the star has no size yet
    else if (matchMedia("(pointer: fine)").matches) (await vendorScript("VanillaTilt", "vanilla-tilt.min.js")).init(line, TILT);
  } catch (error) {
    star.remove();
    throw error;
  }
}

// ---- the welcome line --------------------------------------------------------

const LETTER_MS = 45;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * The whole line is there from the start, the untyped part unseen, so no word
 * jumps to another line. Screen readers get it in one piece.
 */
async function typeOut(title) {
  if (!mayMove("heroType")) return;
  const text = title.textContent;
  const letters = [...text];
  const Splitting = await vendorScript("Splitting", "splitting.min.js");
  if (!title.isConnected || title.textContent !== text) return;
  const typed = el("span", { class: "fun-hero-type", "aria-hidden": "true" });
  const rest = el("span", { class: "fun-hero-rest", "aria-hidden": "true", text });
  rest.style.visibility = "hidden";
  title.setAttribute("aria-label", text);
  title.replaceChildren(typed, rest);
  for (let shown = 1; shown <= letters.length; shown += 1) {
    await pause(LETTER_MS);
    if (!title.isConnected) return;
    typed.textContent = letters.slice(0, shown).join("");
    rest.textContent = letters.slice(shown).join("");
  }
  title.replaceChildren(typed);
  Splitting({ target: typed, by: "chars" });
  typed.classList.add("fun-hero-wave");
}

/** One that fails is left out; the others go on. */
export async function runEffects(page) {
  const [badge, title] = [page.querySelector(".profile-next-badge"), page.querySelector(".personal-intro h1")];
  funStyles();
  await Promise.allSettled([badge && celebrate(badge), badge && decorate(badge), title && typeOut(title)]);
}
