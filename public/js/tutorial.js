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

// Getting-started checklist (Discourse-parity C14, module discourse-narrative-bot;
// api/tutorial.ts). A Settings panel (profile tab) with five things to try that
// tick themselves off. No bot, nothing posted. All text goes in with textContent.
import { api, fieldOf,                 } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const TUTORIAL_MODULE = "discourse-narrative-bot";
export const TUTORIAL_PATH = "/api/me/tutorial";
                                                                                       
                                                       
                                                                                

export const tutorialOn = (doc           = globalThis.document)          => siteModuleOptedIn(TUTORIAL_MODULE, doc);

// One literal key per step the server knows (so the key scan can see them).
const STEP_LABEL_KEYS                                               = Object.freeze({
  bio: "tutorial.step.bio",
  avatar: "tutorial.step.avatar",
  post: "tutorial.step.post",
  reply: "tutorial.step.reply",
  bookmark: "tutorial.step.bookmark",
});

/** The GET /api/me/tutorial answer, checked field by field. Steps this build has no label for are dropped. */
export function readTutorial(data         )               {
  const list = fieldOf(data, "steps");
  const steps = (Array.isArray(list) ? list : []).flatMap((row         )             => {
    const id = fieldOf(row, "id");
    return typeof id === "string" && STEP_LABEL_KEYS[id] ? [{ id, done: fieldOf(row, "done") === true }] : [];
  });
  return { steps, done: steps.filter((step) => step.done).length, total: steps.length };
}

function node                                       (doc          , tag   , className = "", text = "")                           {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

/** The checklist body: a progress line, the five steps, and a thank-you once they're all done. */
export function createTutorialPanel(data         , doc           = globalThis.document)              {
  const view = readTutorial(data);
  const box = node(doc, "div", "tutorial");
  box.append(node(doc, "p", "muted", t("tutorial.progress", { count: view.done, total: view.total })));
  const list = node(doc, "ul", "tutorial-steps");
  for (const step of view.steps) {
    const label = STEP_LABEL_KEYS[step.id];
    const item = node(doc, "li", step.done ? "tutorial-step done" : "tutorial-step", (step.done ? "✓ " : "○ ") + (label ? t(label) : step.id));
    list.append(item);
  }
  box.append(list);
  if (view.total > 0 && view.done === view.total) box.append(node(doc, "p", "", t("tutorial.allDone")));
  return box;
}

// Settings hook: the panel (with its h2, so the settings tabs file it under
// profile). Goes away again if the read fails or nobody's signed in.
export async function renderTutorialSettings(container         , doc           = globalThis.document, request                  = api                   )                              {
  if (!tutorialOn(doc)) return null;
  const panel = node(doc, "section", "panel tutorial-panel");
  panel.append(node(doc, "h2", "", t("tutorial.title")), node(doc, "p", "muted", t("tutorial.intro")));
  panel.hidden = true;
  container.append(panel);
  try {
    panel.append(createTutorialPanel(await request(TUTORIAL_PATH), doc));
    panel.hidden = false;
    return panel;
  } catch {
    panel.remove();
    return null;
  }
}
