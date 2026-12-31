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

// The picture gallery on the show & tell board.
import { api } from "../core/api.js";
import { el, panel, reducedMotion } from "../core/dom.js";
import { flashWarning } from "../core/flash-notes.js";
import { t } from "../core/i18n.js";
import { GIF, freeze } from "../core/still-gif.js";
import { excerpt } from "./bits.js";

function tile({ id, body, image, authorName }) {
  const title = excerpt(body);
  const picture = el("img", { class: "gallery-image", loading: "lazy", alt: t("traditions.galleryAlt", { title }) });
  picture.src = `/api/attachments/${image.id}?v=${encodeURIComponent(image.version)}`;
  if (image.mime === GIF && !image.flash && reducedMotion()) freeze(picture, { stillClass: "gallery-image" });
  return el("a", { class: "gallery-tile", href: `/posts/${Number(id)}`, "data-app-link": "" },
    picture, flashWarning(image.flash), el("span", { class: "gallery-caption", text: title }), authorName && el("span", { class: "gallery-author muted", text: authorName }));
}

export async function fillGallery(box) {
  const gallery = panel({ icon: "images", text: t("traditions.galleryTitle") });
  gallery.classList.add("showcase-gallery-panel");
  box.append(gallery);
  const say = (text) => el("p", { class: "empty-state", text });
  try {
    const { items = [] } = await api("/api/traditions/showcase");
    gallery.append(el("div", { class: "showcase-gallery" }, items.length ? items.map(tile) : say(t("traditions.galleryEmpty"))));
  } catch {
    gallery.append(say(t("traditions.galleryLoadFailed")));
  }
}
