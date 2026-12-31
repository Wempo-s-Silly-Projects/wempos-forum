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
import { api } from "../core/api.js";
import { el, isTyping, reducedMotion } from "../core/dom.js";
import { textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { GIF, playButton } from "../core/still-gif.js";
import { describedBy, nameButton, pictureBehind } from "./pictures.js";

/** The server stops at the same number (api/picture-descriptions.js). */
const MAX_DESCRIPTION = 1000;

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

/**
 * What's in the picture, under it. Whoever may change it gets a button for
 * that, and the box stays right here in the viewer. show() takes a picture's
 * attachment and what to do once it's saved.
 */
function descriptionPart() {
  const caption = el("p", { id: "attachment-lightbox-description", class: "lightbox-description", "aria-live": "polite" });
  const problem = el("p", { class: "lightbox-problem", role: "alert" });
  const field = textareaField({ id: "attachment-lightbox-words", name: null, label: t("pictureWords.label"), description: t("pictureWords.help"), rows: 3, maxlength: MAX_DESCRIPTION, counter: true });
  field.classList.add("picture-words");
  const area = field.querySelector("textarea");
  const save = el("button", { type: "submit", class: "button button-primary", icon: "check", text: t("common.save") });
  const cancel = el("button", { type: "button", class: "button button-quiet", icon: "x", text: t("common.cancel"), on: { click: () => stop() } });
  const editor = el("form", { class: "lightbox-describe", hidden: true, on: { submit } }, field, problem, el("div", { class: "form-actions" }, save, cancel));
  const change = el("button", { type: "button", class: "lightbox-describe-button", on: { click: start } });
  let current = null;
  let saved = null;

  function paint() {
    const { description, canDescribe } = current ?? {};
    caption.textContent = describedBy(current ?? {}) || t("lightbox.notDescribed");
    // "Nobody did" is news for whoever can't see the picture, or can fix it.
    caption.classList.toggle("visually-hidden", !description && !canDescribe);
    change.textContent = t(description ? "lightbox.changeDescription" : "lightbox.describe");
    change.hidden = !canDescribe || !editor.hidden;
    caption.hidden = !editor.hidden;
  }
  function start() {
    editor.hidden = false;
    problem.textContent = "";
    area.value = current.description ?? "";
    area.dispatchEvent(new Event("input"));
    paint();
    area.focus();
  }
  function stop() {
    editor.hidden = true;
    paint();
    change.focus();
  }
  async function submit(event) {
    event.preventDefault();
    // Nobody else hears about this form (core/router.js listens for them all).
    event.stopPropagation();
    const [picture, done] = [current, saved];
    save.disabled = true;
    try {
      const { description, descriptionIsDraft } = await api(`/api/attachments/${picture.id}/description`, { method: "PUT", body: { description: area.value } });
      Object.assign(picture, { description, descriptionIsDraft });
      done();
      if (current === picture) stop();
    } catch (error) {
      problem.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  }
  return {
    nodes: [caption, change, editor],
    show(attachment, whenSaved) {
      [current, saved] = [attachment, whenSaved];
      editor.hidden = true;
      paint();
    },
  };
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
    image.after(moving);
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
    image.src = source.src;
    if (source.dataset.mime === GIF && reducedMotion()) showGif(source.src);
    setActualSize(false);
    const total = pictures.length;
    const button = pictures[index];
    const place = index;
    words.show(pictureBehind(button), () => nameButton(button, pictureBehind(button), place, total));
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
  const words = descriptionPart();
  dialog.append(close, size, fullScreenButton(dialog), previous, following, counter, ...words.nodes);
  dialog.setAttribute("aria-describedby", "attachment-lightbox-description");

  dialog.addEventListener("click", ({ target }) => {
    const onPicture = target.matches("img, .lightbox-still");
    if (onPicture && dialog.dataset.size === "actual") setActualSize(false);
    else if (onPicture || target === dialog) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    // The arrows belong to the box while you're writing in it.
    if (isTyping(event.target)) return;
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
