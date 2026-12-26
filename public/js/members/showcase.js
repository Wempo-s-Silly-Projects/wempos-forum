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
import { t } from "../core/i18n.js";
import { excerpt } from "./bits.js";

// Somebody who asked for less movement sees a GIF's first picture.
function holdStill(image) {
  image.classList.add("still-gif-loading");
  image.addEventListener("load", () => {
    image.classList.remove("still-gif-loading");
    const still = el("canvas", { class: "gallery-image", role: "img", "aria-label": image.alt });
    [still.width, still.height] = [image.naturalWidth, image.naturalHeight];
    const pen = still.getContext("2d");
    if (!pen) return;
    pen.drawImage(image, 0, 0);
    image.before(still);
    image.hidden = true;
  }, { once: true });
}

function tile({ id, body, image, authorName }) {
  const title = excerpt(body);
  const picture = el("img", { class: "gallery-image", loading: "lazy", alt: t("traditions.galleryAlt", { title }) });
  if (image.mime === "image/gif" && reducedMotion()) holdStill(picture);
  picture.src = `/api/attachments/${image.id}?v=${encodeURIComponent(image.version)}`;
  return el("a", { class: "gallery-tile", href: `/posts/${Number(id)}`, "data-app-link": "" },
    picture, el("span", { class: "gallery-caption", text: title }), authorName && el("span", { class: "gallery-author muted", text: authorName }));
}

export async function fillGallery(box) {
  const gallery = panel(t("traditions.galleryTitle"));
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
