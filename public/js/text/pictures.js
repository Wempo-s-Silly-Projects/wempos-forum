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
import { t } from "../core/i18n.js";
import { icon } from "../core/icons.js";
import { GIF, playButton } from "../core/still-gif.js";
import { POLY_WORLD, worldCard } from "./poly-world-card.js";

const pictureUrl = ({ id, version }) => `/api/attachments/${id}?v=${encodeURIComponent(version)}`;

// How wide a picture gets on the page (.post-attachment in styles.css): as wide
// as the column, never wider than it is, and never higher than 22rem. The
// browser picks a size before the page is laid out, so it has to be told. This
// also becomes the picture's own width: too much is fine, the column stops it,
// but with too little it would come out smaller than before.
const COLUMN = "100vw - 64px";
const MAX_HEIGHT_REM = 22;
const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

function chooseFrom(img, { id, version, width, height, sizes }) {
  if (!sizes?.length || !width || !height) return;
  const address = pictureUrl({ id, version });
  const smaller = sizes.filter((size) => size.width < width).map((size) => `${address}&w=${size.width} ${size.width}w`);
  // A copy as big as the picture is the same thing in fewer bytes.
  const whole = sizes.some((size) => size.width === width) ? `${address}&w=${width}` : address;
  img.sizes = `min(${COLUMN}, ${width}px, ${Math.ceil((MAX_HEIGHT_REM * rem() * width) / height)}px)`;
  img.srcset = [...smaller, `${whole} ${width}w`].join(", ");
}

// A few colours in its place until it's there (blurOf in shared/picture-match.js), as a tiny BMP file.
function standIn(blur) {
  const [width, height, ...colours] = [...atob(blur)].map((letter) => letter.charCodeAt(0));
  const line = Math.ceil((width * 3) / 4) * 4;
  const file = new Uint8Array(54 + line * height);
  const view = new DataView(file.buffer);
  file.set([0x42, 0x4d]);
  for (const [at, value] of [[2, file.length], [10, 54], [14, 40], [18, width], [22, height]]) view.setUint32(at, value, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 3;
      file.set([colours[from + 2], colours[from + 1], colours[from]], 54 + (height - 1 - y) * line + x * 3);
    }
  }
  return `url("data:image/bmp;base64,${btoa(String.fromCharCode(...file))}")`;
}

function picture(attachment, index, total) {
  const { width, height, mime, awaiting } = attachment;
  // Older pictures have no size. Without one a lazy picture is 0 by 0 and may
  // never load, so those load at once.
  const sized = Number.isSafeInteger(width) && Number.isSafeInteger(height);
  const loaded = () => {
    button.classList.remove("attachment-loading");
    img.style.removeProperty("background-image");
  };
  const img = el("img", {
    class: "post-attachment", alt: "", loading: sized ? "lazy" : "eager", data: { mime: mime ?? "" },
    width: sized ? width : null, height: sized ? height : null, on: { load: loaded, error: loaded },
  });
  if (attachment.blur) img.style.setProperty("background-image", standIn(attachment.blur));
  chooseFrom(img, attachment);
  // Last, so the browser already knows it may choose. The big viewer reads it too.
  img.src = pictureUrl(attachment);
  const button = el("button", {
    type: "button", class: "attachment-expand attachment-loading", data: { action: "expand-attachment" },
    "aria-label": total > 1 ? t("render.viewFullImageOf", { index: index + 1, total }) : t("render.viewFullImage"),
  }, img);
  const play = mime === GIF && reducedMotion()
    ? playButton(img, { label: t("chat.gifAlt"), buttonClass: "still-gif-toggle", stillClass: "post-attachment", host: button }) : null;
  return [button, play, awaiting && el("p", { class: "attachment-pending icon-inline" }, icon("image"), t("render.imageAwaitingReview"))];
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
