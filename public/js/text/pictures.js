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

// The pictures under a post. Each one is a button that opens it big
// (lightbox.js). A Polytoria world gets a card of its own (poly-world-card.js).
import { el, reducedMotion } from "../core/dom.js";
import { flashWarning, letSmallMove } from "../core/flash-notes.js";
import { t } from "../core/i18n.js";
import { icon } from "../core/icons.js";
import { GIF, playButton } from "../core/still-gif.js";
import { POLY_WORLD, worldCard } from "./poly-world-card.js";

const pictureUrl = ({ id, version }) => `/api/attachments/${id}?v=${encodeURIComponent(version)}`;

function picture(attachment, index, total) {
  const { width, height, mime, awaiting, flash = null, flashArea } = attachment;
  // Older pictures have no size. Without one a lazy picture is 0 by 0 and may
  // never load, so those load at once.
  const sized = Number.isSafeInteger(width) && Number.isSafeInteger(height);
  const loaded = () => button.classList.remove("attachment-loading");
  const img = el("img", {
    class: "post-attachment", alt: "", loading: sized ? "lazy" : "eager", data: { mime: flash === null ? mime ?? "" : "" },
    width: sized ? width : null, height: sized ? height : null, on: { load: loaded, error: loaded },
  });
  img.src = pictureUrl(attachment);
  if (flash === "small") letSmallMove(img, flashArea);
  const button = el("button", {
    type: "button", class: "attachment-expand attachment-loading", data: { action: "expand-attachment" },
    "aria-label": total > 1 ? t("render.viewFullImageOf", { index: index + 1, total }) : t("render.viewFullImage"),
  }, img);
  // A still has nothing to play.
  const play = mime === GIF && flash === null && reducedMotion()
    ? playButton(img, { label: t("chat.gifAlt"), buttonClass: "still-gif-toggle", stillClass: "post-attachment", host: button }) : null;
  return [button, play, flashWarning(flash), awaiting && el("p", { class: "attachment-pending icon-inline" }, icon("image"), t("render.imageAwaitingReview"))];
}

/** Fills the .post-attachments box of a post. */
export function fillPictures(box, { attachments }) {
  if (!Array.isArray(attachments)) return;
  const pictures = attachments.filter(({ mime }) => mime !== POLY_WORLD);
  box.append(
    ...pictures.flatMap((attachment, index) => picture(attachment, index, pictures.length)).filter(Boolean),
    ...attachments.filter(({ mime }) => mime === POLY_WORLD).map((world) => worldCard({ url: pictureUrl(world), awaiting: world.awaiting })),
  );
}
