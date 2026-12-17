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

// Typed home headline (Batch M #5), behind "Typed headline on the home
// page": the home hero's h1 types itself out letter by letter (as text,
// never parsed as markup, no cursor), then Splitting.js splits it into
// letters for one CSS wave. Screen readers get the whole headline at once
// (aria-label on the h1, the typed copy is aria-hidden). Reduced motion
// keeps the plain heading and loads nothing. Home hero only.
// Site health 2026-12-17: the headline is laid out in full from the first
// frame, typed part then the rest with visibility: hidden, in normal flow,
// so every word already sits on the line it ends on. Typing only moves the
// boundary between the two, so no letter ever moves (TypeIt grew the text
// and words jumped lines as they wrapped: 0.057 of the home page's layout
// shift). Styles go through the CSSOM so they hold before fun.css arrives.
import { isFunOn, prefersReducedMotion } from "./settings.ts";
import type { FunStorage } from "./settings.ts";

/** What the hero effect needs from the fun environment. */
export interface HeroEnv {
  readonly storage?: FunStorage | null;
  readonly win?: typeof globalThis;
  readonly doc: Document;
  readonly load: (name: string) => Promise<unknown>;
  /** The pause before each typed letter (tests pass an instant one). */
  readonly wait?: (ms: number) => Promise<void>;
}

type SplittingFn = (options: { target: HTMLElement; by: string }) => unknown;

export const TYPE_SPEED_MS = 45;
const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function typeHeroHeadline(root: ParentNode | null | undefined, env: HeroEnv): Promise<void> {
  if (!isFunOn("heroType", env.storage) || prefersReducedMotion(env.win)) return;
  const heading = root?.querySelector?.(".personal-intro")?.querySelector("h1");
  if (!heading || heading.dataset.funTyped) return;
  heading.dataset.funTyped = "true";
  const text = heading.textContent ?? "";
  // Whole characters, so a typed emoji or accented letter never splits.
  const letters = Array.from(text);
  try {
    // The vendor global has no types of its own: name the bit used here.
    const Splitting = (await env.load("splitting")) as SplittingFn;
    const typed = env.doc.createElement("span");
    typed.className = "fun-hero-type";
    typed.setAttribute("aria-hidden", "true");
    const rest = env.doc.createElement("span");
    rest.className = "fun-hero-rest";
    rest.setAttribute("aria-hidden", "true");
    rest.style.visibility = "hidden";
    rest.textContent = text;
    heading.setAttribute("aria-label", text);
    heading.replaceChildren(typed, rest);
    const wait = env.wait ?? pause;
    for (let shown = 1; shown <= letters.length; shown += 1) {
      await wait(TYPE_SPEED_MS);
      // The route moved on: the heading is gone, stop typing into it.
      if (heading.isConnected === false) return;
      typed.textContent = letters.slice(0, shown).join("");
      rest.textContent = letters.slice(shown).join("");
    }
    heading.replaceChildren(typed);
    Splitting({ target: typed, by: "chars" });
    typed.classList.add("fun-hero-wave");
  } catch {
    heading.textContent = text;
    heading.removeAttribute("aria-label");
  }
}
