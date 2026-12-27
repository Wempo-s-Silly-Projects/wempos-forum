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

// GIFs for readers who switched animations off: the first frame, and a button
// to play it. Only our own pictures; one from somewhere else, or one the
// browser can't draw, stays as it is. Whoever calls this looks at
// reducedMotion() first.
import { el } from "./dom.js";

export const GIF = "image/gif";

const isOurs = (img) => URL.canParse(img.src) && new URL(img.src).origin === location.origin;

function firstFrame(img, className) {
  const canvas = el("canvas", { class: className, role: img.alt ? "img" : null, "aria-label": img.alt || null });
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  try {
    canvas.getContext("2d").drawImage(img, 0, 0);
    return canvas;
  } catch {
    return null;
  }
}

/** Hides the picture until it's loaded, then calls onStill with its first frame. False when it isn't ours. */
export function whenStill(img, { stillClass = "", loadingClass = "still-gif-loading" }, onStill) {
  if (!isOurs(img)) return false;
  const show = () => img.classList.remove(loadingClass);
  img.classList.add(loadingClass);
  // Its alt text shows then.
  img.addEventListener("error", show, { once: true });
  img.addEventListener("load", () => {
    const still = firstFrame(img, stillClass);
    show();
    if (still) onStill(still);
  }, { once: true });
  return true;
}

/** Puts the first frame in the picture's place. The picture stays, hidden, so its src can still be read. */
export const freeze = (img, options = {}) => whenStill(img, options, (still) => {
  img.before(still);
  img.hidden = true;
});

/**
 * A button that plays and pauses the GIF, or null when it isn't ours. Without
 * a host the picture lives in the button itself; with one, the picture stays
 * in there and the button is a small "GIF" badge for beside it.
 */
export function playButton(img, { label, buttonClass, stillClass, loadingClass, host = null }) {
  const button = el("button", { type: "button", class: buttonClass, "aria-pressed": "false", "aria-label": label });
  let still = null;
  const show = (playing) => {
    if (host) [img.hidden, still.hidden] = [!playing, playing];
    else button.replaceChildren(playing ? img : still);
  };
  const ours = whenStill(img, { stillClass, loadingClass }, (frame) => {
    still = frame;
    if (host) host.insertBefore(still, img);
    show(false);
  });
  if (!ours) return null;
  button.addEventListener("click", () => {
    if (!still) return;
    const playing = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(playing));
    show(playing);
  });
  button.append(host ? "GIF" : img);
  return button;
}
