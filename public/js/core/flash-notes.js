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

// What a page says and does about flashing pictures (docs/flash-check.md).
// The server already sends a still for every picture that may not move; this
// is the line under it, and the little ones that may move one at a time.
import { el, reducedMotion, setMessage } from "./dom.js";
import { t } from "./i18n.js";

/** A quarter of 10 degrees of sight, in pixels: MAX_AREA in shared/flash-rule.js, which no reader needs to download. */
const MAX_AREA = 21_824;
const LONGEST_CHECK = 120_000;
const MOVING_TYPES = new Set(["image/gif", "image/png", "image/webp"]);

/** Why this one stands still, or null. */
export const flashText = (flash) => (flash === "held" || flash === "unchecked" ? t(`flash.${flash}`) : null);

export function flashWarning(flash) {
  const text = flashText(flash);
  return text && el("p", { class: `flash-note flash-note-${flash}`, icon: flash === "held" ? "triangle-alert" : "hourglass", text });
}

/** The address of its first frame, whatever the check said. */
export const stillUrl = (src) => {
  const url = new URL(src, location.origin);
  url.searchParams.set("still", "1");
  return url.pathname + url.search;
};

/**
 * A picture with a small flashing part (`area` pixels) starts as a still. It
 * only moves while all of those on the page together stay under the limit.
 */
export function letSmallMove(img, area) {
  if (reducedMotion() || !Number.isFinite(area)) return;
  img.addEventListener("load", () => {
    const taken = [...document.querySelectorAll("img[data-flash-area]")].reduce((sum, { dataset }) => sum + Number(dataset.flashArea), 0);
    if (!img.isConnected || taken + area > MAX_AREA) return;
    img.dataset.flashArea = String(area);
    img.src = `${img.src}&small=1`;
  }, { once: true });
}

/** What the check says about these bytes, measured in the background: { verdict, general, red, area, share }. */
export function measurePicture(bytes) {
  const worker = new Worker(new URL("./flash-worker.js", import.meta.url), { type: "module" });
  let tooLong = null;
  return new Promise((resolve) => {
    const giveUp = () => resolve({ verdict: "unreadable", general: 0, red: 0, area: 0, share: 0 });
    tooLong = setTimeout(giveUp, LONGEST_CHECK);
    worker.addEventListener("message", ({ data }) => resolve(data));
    worker.addEventListener("error", giveUp);
    worker.postMessage(bytes);
  }).finally(() => {
    clearTimeout(tooLong);
    worker.terminate();
  });
}

/** Tells you right away when a picture you picked is going to stand still. */
export async function warnAboutFlashes(files) {
  for (const file of files) {
    if (!MOVING_TYPES.has(file.type)) continue;
    const { verdict } = await measurePicture(new Uint8Array(await file.arrayBuffer()));
    if (verdict === "held") setMessage(t("flash.yours", { name: file.name }), true);
  }
}
