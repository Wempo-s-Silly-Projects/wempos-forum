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

// What the fun area puts on the settings page: the switches, and the
// getting-started list with five things to try.
import { api } from "../core/api.js";
import { el, heading, panel, reducedMotion } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { readSwitches, SWITCHES, flip } from "./switches.js";

export function switchPanel() {
  const now = readSwitches();
  return el("section", { class: "panel fun-extras-panel" }, heading({ icon: "sparkles", text: t("fun.title") }, 2),
    SWITCHES.map((key) => el("label", { class: "fun-extras-toggle" }, el("input", {
      type: "checkbox", class: "fun-extras-switch", data: { funKey: key }, checked: now[key], on: { change: ({ target }) => flip(key, target.checked) },
    }), ` ${t(`fun.${key}`)}`)),
    reducedMotion() && el("p", { class: "muted fun-extras-reduced", text: t("fun.reducedMotion") }));
}

// A step this version has no words for is left out.
const STEPS = Object.freeze({
  bio: "tutorial.step.bio",
  avatar: "tutorial.step.avatar",
  post: "tutorial.step.post",
  reply: "tutorial.step.reply",
  bookmark: "tutorial.step.bookmark",
});

export function tutorialList(answer) {
  const steps = answer.steps.filter(({ id }) => Object.hasOwn(STEPS, id));
  const count = steps.filter(({ done }) => done).length;
  return el("div", { class: "tutorial" },
    el("p", { class: "muted", text: t("tutorial.progress", { count, total: steps.length }) }),
    el("ul", { class: "tutorial-steps" }, steps.map(({ id, done }) => el("li", { class: done ? "tutorial-step done" : "tutorial-step", text: `${done ? "✓" : "○"} ${t(STEPS[id])}` }))),
    steps.length > 0 && count === steps.length && el("p", { text: t("tutorial.allDone") }));
}

/** Shows once its list is there; goes away again when that can't be had. */
export async function addTutorial(box) {
  const section = panel({ icon: "compass", text: t("tutorial.title") }, t("tutorial.intro"));
  section.classList.add("tutorial-panel");
  section.hidden = true;
  box.append(section);
  try {
    section.append(tutorialList(await api("/api/me/tutorial")));
    section.hidden = false;
  } catch {
    section.remove();
  }
}
