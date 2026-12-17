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
// page": TypeIt types the home hero's h1 (as text, never parsed as markup,
// no cursor), then Splitting.js splits it into letters for one CSS wave.
// Screen readers get the whole headline at once (aria-label on the h1, the
// typed copy is aria-hidden). Reduced motion keeps the plain heading and
// loads nothing. Home hero only.
// Site health 2026-12-16: emptying the h1 and typing it back collapsed and
// regrew the intro panel (0.34 of the home page's layout shift). An invisible
// copy of the full headline now keeps the h1 at its final height, and the
// typed text sits on top of it. Styles go through the CSSOM so they hold
// before fun.css arrives.
import { isFunOn, prefersReducedMotion } from "./settings.js";
                                                

/** What the hero effect needs from the fun environment. */
                          
                                       
                                   
                         
                                                    
 

                                                      
                    
                
                  
                
                            
                        
                                                                             

const TYPE_SPEED_MS = 45;

export async function typeHeroHeadline(root                               , env         )                {
  if (!isFunOn("heroType", env.storage) || prefersReducedMotion(env.win)) return;
  const heading = root?.querySelector?.(".personal-intro")?.querySelector("h1");
  if (!heading || heading.dataset.funTyped) return;
  heading.dataset.funTyped = "true";
  const text = heading.textContent ?? "";
  try {
    // The vendor globals have no types of their own: name the bits used here.
    const [TypeIt, Splitting] = (await Promise.all([env.load("typeIt"), env.load("splitting")]))                             ;
    const typed = env.doc.createElement("span");
    typed.className = "fun-hero-type";
    typed.setAttribute("aria-hidden", "true");
    const sizer = env.doc.createElement("span");
    sizer.className = "fun-hero-sizer";
    sizer.setAttribute("aria-hidden", "true");
    sizer.textContent = text;
    sizer.style.visibility = "hidden";
    typed.style.position = "absolute";
    typed.style.inset = "0";
    heading.style.position = "relative";
    heading.setAttribute("aria-label", text);
    heading.replaceChildren(sizer, typed);
    new TypeIt(typed, {
      strings: [text],
      html: false,
      cursor: false,
      speed: TYPE_SPEED_MS,
      afterComplete: () => {
        typed.textContent = text;
        Splitting({ target: typed, by: "chars" });
        typed.classList.add("fun-hero-wave");
      },
    }).go();
  } catch {
    heading.textContent = text;
    heading.style.position = "";
    heading.removeAttribute("aria-label");
  }
}
