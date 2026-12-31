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

// Cutting a square out of a new profile picture: drag, wheel or pinch, or the
// arrow keys and + and -. Cropper.js does the work. When it can't, the picture
// goes up as it is.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

const SIDE = 512;
const QUALITY = 0.9;
const KEEP = ["image/png", "image/webp", "image/jpeg"];
// Positions on the screen are rounded, so half a pixel over the edge is fine.
const SLACK = 0.5;
const NUDGE = 4;
const ZOOM = 0.1;
const MOVES = Object.freeze({ ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] });
const HANDLES = ["n", "e", "s", "w", "ne", "nw", "se", "sw"];

export const canCrop = (file) => file.size > 0 && file.type.startsWith("image/") && file.type !== "image/gif";

/** Whether `inner` lies inside `outer`; both { x, y, width, height }. */
export const covers = (outer, inner) => inner.x >= outer.x - SLACK && inner.y >= outer.y - SLACK
  && inner.x + inner.width <= outer.x + outer.width + SLACK && inner.y + inner.height <= outer.y + outer.height + SLACK;

/** The biggest square in the middle. */
export function middleSquare({ x, y, width, height }) {
  const side = Math.min(width, height);
  return [x + (width - side) / 2, y + (height - side) / 2, side, side];
}

function cropper(src) {
  const handle = (action, more = {}) => el("cropper-handle", { action, ...more });
  const image = el("cropper-image", { src, alt: "", translatable: true, scalable: true });
  const square = el("cropper-selection", { "aspect-ratio": 1, "initial-coverage": 1, movable: true, resizable: true, outlined: true },
    el("cropper-grid", { role: "grid", bordered: true, covered: true }), el("cropper-crosshair", { centered: true }),
    handle("move", { "theme-color": "rgba(255, 255, 255, 0.35)" }), HANDLES.map((side) => handle(`${side}-resize`)));
  return { image, square, canvas: el("cropper-canvas", {}, image, el("cropper-shade"), handle("move", { plain: true }), square) };
}

function imagePlace({ image, canvas }) {
  const [box, origin] = [image.getBoundingClientRect(), canvas.getBoundingClientRect()];
  return { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height };
}

async function cut(square, type) {
  const canvas = await square.$toCanvas({
    width: SIDE,
    height: SIDE,
    beforeDraw(pen, { width, height }) {
      pen.imageSmoothingQuality = "high";
      if (type !== "image/jpeg") return;
      // A JPEG can't be see-through; white looks better than black.
      pen.fillStyle = "#fff";
      pen.fillRect(0, 0, width, height);
    },
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture came out"))), type, QUALITY);
  });
}

// Our own keys: the library's listen on the whole page and Delete throws the square away.
function onKey(event, { image, square }) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const zoom = { "+": ZOOM, "=": ZOOM, "-": -ZOOM }[event.key];
  if (Object.hasOwn(MOVES, event.key)) square.$move(...MOVES[event.key]);
  else if (zoom) image.$zoom(zoom);
  else return;
  event.preventDefault();
}

/** Answers the square, the file itself when cropping doesn't work here, or null after "cancel". */
export async function cropPicture(file) {
  try {
    await import("/js/vendor/cropper.esm.js");
  } catch {
    return file;
  }
  const src = URL.createObjectURL(file);
  const parts = cropper(src);
  const cancel = el("button", { type: "button", class: "button button-secondary", icon: "x", text: t("common.cancel") });
  const use = el("button", { type: "button", class: "button button-primary primary", icon: "check", disabled: true, text: t("profile2.cropUse") });
  const dialog = el("dialog", { class: "profile2-crop-dialog", "aria-labelledby": "profile2-crop-title" },
    el("h2", { id: "profile2-crop-title", icon: "image", text: t("profile2.cropTitle") }),
    el("div", { class: "profile2-crop-stage" }, parts.canvas),
    el("div", { class: "profile2-crop-actions" }, cancel, use));
  document.body.append(dialog);
  dialog.showModal();

  let ready = false;
  // The square never leaves the picture, and the picture never leaves the square.
  parts.square.addEventListener("change", (event) => { if (ready && !covers(imagePlace(parts), event.detail)) event.preventDefault(); });
  parts.image.addEventListener("change", (event) => {
    const { x, y, width, height } = parts.square;
    if (ready && !covers(event.detail, { x, y, width, height })) event.preventDefault();
  });
  dialog.addEventListener("keydown", (event) => onKey(event, parts));

  try {
    return await new Promise((resolve) => {
      cancel.addEventListener("click", () => resolve(null));
      dialog.addEventListener("cancel", () => resolve(null));
      use.addEventListener("click", () => {
        use.disabled = true;
        cut(parts.square, KEEP.includes(file.type) ? file.type : "image/jpeg").then(resolve, () => resolve(file));
      });
      parts.image.$ready().then(() => {
        parts.square.$change(...middleSquare(imagePlace(parts)));
        ready = true;
        use.disabled = false;
      }).catch(() => resolve(file));
    });
  } finally {
    ready = false;
    dialog.remove();
    URL.revokeObjectURL(src);
  }
}
