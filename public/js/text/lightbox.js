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

// A post's pictures, big. The <dialog> is in index.html; the buttons are added
// the first time it opens. The arrow keys, Home and End walk through the
// pictures of the same post.
import { el, reducedMotion } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { GIF, playButton } from "../core/still-gif.js";

/** The picture a key goes to, or null when it isn't one of ours. It stops at the ends. */
export function stepTo(index, total, key, rtl = false) {
  if (total < 2) return null;
  const [back, on] = rtl ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
  const target = new Map([[back, index - 1], [on, index + 1], ["Home", 0], ["End", total - 1]]).get(key);
  return target === undefined ? null : Math.min(total - 1, Math.max(0, target));
}

const control = (name, label, text, click) => el("button", { type: "button", class: name, "aria-label": label, on: { click } }, text);

// The whole viewer over the whole screen. The button goes away where that can't be done.
function fullScreenButton(dialog) {
  let screen = null;
  const isOn = () => screen?.isFullscreen === true && screen.element === dialog;
  const button = control("lightbox-fullscreen", "", "", async () => {
    try {
      screen ??= (await import("/js/vendor/screenfull.js")).default;
      if (!screen.isEnabled) throw new Error("no full screen here");
    } catch {
      button.hidden = true;
      return;
    }
    screen.off("change", paint);
    screen.on("change", paint);
    // The browser may say no; then it stays a window.
    await (isOn() ? screen.exit() : screen.request(dialog)).catch(paint);
  });
  function paint() {
    const label = t(isOn() ? "embed.player.exitFullscreen" : "embed.player.enterFullscreen");
    button.setAttribute("aria-pressed", String(isOn()));
    button.setAttribute("aria-label", label);
    button.textContent = label;
  }
  dialog.addEventListener("close", () => {
    if (isOn()) screen.exit().catch(() => {});
  });
  paint();
  return button;
}

function createViewer(dialog) {
  const image = dialog.querySelector("img");
  let pictures = [];
  let index = 0;
  let gif = [];

  const setActualSize = (actual) => {
    dialog.dataset.size = actual ? "actual" : "fit";
    size.setAttribute("aria-pressed", String(actual));
  };
  // With animations off a GIF stands still here too. It's a new element for
  // each one, so a slow one can't turn up over the next picture.
  const clearGif = () => {
    for (const node of [...gif, ...dialog.querySelectorAll(".lightbox-still")]) {
      if (node.tagName === "IMG") node.removeAttribute("src");
      node.remove();
    }
    gif = [];
    image.hidden = false;
  };
  const showGif = (src) => {
    const moving = el("img", { class: "lightbox-gif", alt: "", src });
    dialog.append(moving);
    const play = playButton(moving, {
      label: t("chat.gifAlt"), buttonClass: "still-gif-toggle lightbox-gif-toggle", stillClass: "lightbox-still", host: dialog,
    });
    gif = play ? [moving, play] : [moving];
    if (!play) {
      clearGif();
      return;
    }
    dialog.append(play);
    image.hidden = true;
  };

  const show = (next) => {
    index = next;
    const source = pictures[index].querySelector("img");
    clearGif();
    // A small flashing part is already moving on the page behind this.
    image.src = source.src.replace("&small=1", "");
    if (source.dataset.mime === GIF && reducedMotion()) showGif(source.src);
    setActualSize(false);
    const total = pictures.length;
    counter.textContent = total > 1 ? t("lightbox.counter", { index: index + 1, total }) : "";
    for (const node of [counter, previous, following]) node.hidden = total < 2;
    const focused = document.activeElement;
    previous.disabled = index === 0;
    following.disabled = index === total - 1;
    // A button that switches off loses the keyboard; the other one takes it.
    if (focused?.disabled && dialog.contains(focused)) [previous, following, close].find((button) => !button.disabled && !button.hidden).focus();
  };

  const close = control("lightbox-close", t("common.close"), "×", () => dialog.close());
  const size = control("lightbox-size", t("lightbox.actualSize"), t("lightbox.actualSize"), () => setActualSize(dialog.dataset.size !== "actual"));
  const previous = control("lightbox-step lightbox-previous", t("lightbox.previous"), "‹", () => show(index - 1));
  const following = control("lightbox-step lightbox-next", t("lightbox.next"), "›", () => show(index + 1));
  const counter = el("p", { class: "lightbox-counter", "aria-live": "polite" });
  dialog.append(close, size, fullScreenButton(dialog), previous, following, counter);

  dialog.addEventListener("click", ({ target }) => {
    const onPicture = target.matches("img, .lightbox-still");
    if (onPicture && dialog.dataset.size === "actual") setActualSize(false);
    else if (onPicture || target === dialog) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    const next = stepTo(index, pictures.length, event.key, document.documentElement.dir === "rtl");
    if (next === null) return;
    event.preventDefault();
    show(next);
  });
  // Back to the picture you were looking at last, not the one you opened.
  dialog.addEventListener("close", () => {
    pictures[index]?.focus();
    pictures = [];
    clearGif();
  });

  return (button) => {
    const box = button.closest(".post-attachments");
    pictures = box ? [...box.querySelectorAll(".attachment-expand")] : [button];
    show(pictures.indexOf(button));
    if (!dialog.open) dialog.showModal();
    close.focus();
  };
}

let openViewer = null;

export const ACTIONS = {
  "expand-attachment"(button) {
    openViewer ??= createViewer(document.querySelector("#attachment-lightbox"));
    openViewer(button);
  },
};
