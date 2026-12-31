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

// "Take a quick tour" on the newcomer's welcome card: three stops in the page
// around the posts, shown by driver.js. Nothing about it is stored or sent.
import { el, reducedMotion } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { vendorScript, vendorStylesheet } from "../core/vendor.js";

const STOPS = Object.freeze([["#account-actions", "newcomer.tourNav"], ["#site-search", "newcomer.tourSearch"], ["#theme-toggle", "newcomer.tourTheme"]]);

const ESCAPES = Object.freeze({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" });
/** driver.js reads its texts as HTML. */
export const escaped = (text) => text.replace(/[&<>"']/g, (letter) => ESCAPES[letter]);
const say = (key) => escaped(t(key));

async function startTour() {
  const steps = STOPS.map(([where, text]) => ({ element: document.querySelector(where), popover: { description: say(text) } })).filter(({ element }) => element);
  if (!steps.length) return;
  const [library] = await Promise.all([vendorScript("driver", "driver.js.iife.js"), vendorStylesheet("driver.css")]);
  library.js.driver({
    steps, animate: !reducedMotion(), showProgress: false, allowClose: true, popoverClass: "forum-tour",
    nextBtnText: say("common.next"), prevBtnText: say("common.back"), doneBtnText: say("common.done"),
  }).drive();
}

// Without the library there's no tour; the card says enough by itself.
export const tourButton = () => el("button", {
  type: "button", class: "button button-secondary newcomer-tour", icon: "compass", text: t("newcomer.tourStart"), on: { click: () => startTour().catch(() => {}) },
});
