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

// The "open in 3D" card for a `.poly` world: a post's world attachment
// (render.ts) or a standalone same-origin link to a .poly file (embeds.ts).
// Click to load: nothing is fetched until the reader presses the button,
// then poly-world.ts reads the file in a module worker and draws it. The card
// says plainly that this is a look at the file, not a playable game.
import { t } from "../i18n.js";

                                                                            

// Mirrors constants.ts (pinned equal by tests/polytoria-preview.test.ts).
export const POLY_WORLD_MIME = "application/x-poly-world";

                                                                                        

const make =                                        (document          , tag   , className        , text         )                           => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function createPolyWorldCard(
  document          ,
  options                      ,
  importViewer                              = () => import("./poly-world.js"),
)              {
  const figure = make(document, "figure", "embed embed-world");
  const stage = make(document, "div", "embed-world-stage");
  const button = make(document, "button", "embed-world-load");
  button.type = "button";
  button.append(make(document, "span", "embed-world-action", t("embed.worldOpen")));
  if (options.name) button.append(make(document, "span", "embed-world-name", options.name));
  stage.append(button);
  const caption = make(document, "figcaption", "embed-caption");
  const note = make(document, "span", "embed-world-note", t("embed.worldNote"));
  const link = make(document, "a", "embed-original", t("embed.worldDownload"));
  link.setAttribute("href", options.url);
  link.setAttribute("rel", "internal");
  link.setAttribute("download", options.name || "world.poly");
  caption.append(note, document.createTextNode(" "), link);
  figure.append(stage, caption);
  if (options.awaiting) figure.append(make(document, "p", "attachment-pending", t("render.worldAwaitingReview")));
  let started = false;
  button.addEventListener("click", () => {
    if (started) return;
    started = true;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    const status = make(document, "p", "embed-world-status", t("embed.worldLoading"));
    status.setAttribute("role", "status");
    stage.replaceChildren(status);
    importViewer()
      .then((viewer) => viewer.openPolyWorld(document, stage, options.url))
      .catch((error         ) => {
        const failed = make(document, "p", "embed-error", t(error instanceof Error && error.name === "TimeoutError" ? "embed.worldTooSlow" : "embed.worldFailed"));
        failed.setAttribute("role", "status");
        stage.replaceChildren(failed);
      });
  });
  return figure;
}
