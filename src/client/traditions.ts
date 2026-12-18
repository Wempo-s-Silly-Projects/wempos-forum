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

// Community traditions (wave 2026-11-21-14). Pure DOM builders — the caller
// passes the document and does the fetch:
//   createShowcaseGallery — the showcase board's image-first grid of tiles.
// Excerpts reuse threadExcerpt, which masks spoilers before cutting.
import { attachmentUrl } from "./attachments.ts";
import { prefersReducedMotion } from "./focus-utils.ts";
import { t } from "./i18n.ts";
import { threadExcerpt } from "./profile-extras.ts";
import { freezeInPlace, GIF_MIME } from "./still-gif.ts";

interface GalleryImage { id: number | string; version: number | string; mime?: string }
export interface GalleryItem { id: unknown; body: unknown; image: GalleryImage; authorName?: string | null }

const make = <K extends keyof HTMLElementTagNameMap>(
  document: Document, tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// A tile's cover image. Under reduced motion a GIF cover shows its still
// first frame; the tile is a link, so no play/pause button nests inside it —
// the post itself carries the toggle.
function createGalleryImage(document: Document, image: GalleryImage, title: string): HTMLImageElement {
  const node = make(document, "img", "gallery-image");
  node.src = attachmentUrl(image);
  node.alt = t("traditions.galleryAlt", { title });
  node.loading = "lazy";
  return node;
}

function freezeGalleryGif(document: Document, node: HTMLImageElement, image: GalleryImage | null | undefined): void {
  if (image?.mime === GIF_MIME && prefersReducedMotion()) freezeInPlace(document, node, { stillClass: "gallery-image" });
}

function createGalleryTile(document: Document, item: GalleryItem): HTMLAnchorElement {
  const tile = make(document, "a", "gallery-tile");
  tile.href = "/posts/" + Number(item.id);
  tile.setAttribute("data-app-link", "");
  const title = threadExcerpt(item.body);
  const image = createGalleryImage(document, item.image, title);
  tile.append(image, make(document, "span", "gallery-caption", title));
  freezeGalleryGif(document, image, item.image);
  if (item.authorName) tile.append(make(document, "span", "gallery-author muted", item.authorName));
  return tile;
}

export function createShowcaseGallery(document: Document, items: readonly GalleryItem[]): HTMLDivElement {
  const grid = make(document, "div", "showcase-gallery");
  if (!items.length) {
    grid.append(make(document, "p", "empty-state", t("traditions.galleryEmpty")));
    return grid;
  }
  for (const item of items) grid.append(createGalleryTile(document, item));
  return grid;
}
