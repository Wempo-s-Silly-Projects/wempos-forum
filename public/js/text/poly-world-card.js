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

// The card for a Polytoria world on a post. Nothing is fetched until somebody
// presses "open in 3D"; poly-world.js does the rest.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

export const POLY_WORLD = "application/x-poly-world";

/** awaiting: staff still have to look at it, and only its uploader and staff see this card. */
export function worldCard({ url, awaiting = false }, viewer = () => import("./poly-world.js")) {
  const open = async () => {
    const status = el("p", { class: "embed-world-status", role: "status", text: t("embed.worldLoading") });
    stage.replaceChildren(status);
    try {
      await (await viewer()).openWorld(stage, url);
    } catch (error) {
      console.warn("Couldn't open the world:", error);
      const reasons = { TimeoutError: t("embed.worldTooSlow"), TooBigError: t("embed.worldTooBig") };
      const text = reasons[error?.name] ?? t("embed.worldFailed");
      stage.replaceChildren(el("p", { class: "embed-error", role: "status", text }));
    }
  };
  const stage = el("div", { class: "embed-world-stage" },
    el("button", { type: "button", class: "embed-world-load", on: { click: open } }, el("span", { class: "embed-world-action", text: t("embed.worldOpen") })));
  return el("figure", { class: "embed embed-world" }, stage,
    el("figcaption", { class: "embed-caption" }, el("span", { class: "embed-world-note", text: t("embed.worldNote") }), " ",
      el("a", { class: "embed-original", href: url, rel: "internal", download: "world.poly", text: t("embed.worldDownload") })),
    awaiting && el("p", { class: "attachment-pending", text: t("render.worldAwaitingReview") }));
}
