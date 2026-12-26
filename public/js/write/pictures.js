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

// The pictures on a post you're writing: the ones you pick, paste or drop,
// and the ones from the gallery. A pasted picture waits until you say
// "attach", and nothing leaves the browser before you post.
import { emit } from "../core/bus.js";
import { el, reducedMotion, setMessage } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { menuIcon } from "../core/icons.js";

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MOST_PICTURES = 3;
const LARGEST = 10 * 1024 * 1024;
const LARGEST_TEXT = "10 MiB";
const DROP_CLASS = "composer-drop-target";

// ---- what's on a post ---------------------------------------------------------

const EMPTY = Object.freeze({ files: [], gifs: [], waiting: [], poll: null });
const kept = new WeakMap();

/** { files, gifs, waiting, poll } of a composer. */
export const attachedTo = (form) => kept.get(form) ?? EMPTY;
/** Changes some of it and draws it again. */
export function attach(form, changes) {
  kept.set(form, { ...attachedTo(form), ...changes });
  paint(form);
}

export const freeSlots = (form) => Math.max(0, MOST_PICTURES - attachedTo(form).files.length - attachedTo(form).gifs.length);

/** Which of these fit, and what's wrong with the others: { fitting, notices }. */
export function sift(picked, slots) {
  const fitting = [];
  const notices = [];
  for (const file of picked) {
    const { name } = file;
    if (!TYPES.includes(file.type)) notices.push(t("attachments.wrongType", { name }));
    else if (file.size > LARGEST) notices.push(t("attachments.tooLarge", { name, limit: LARGEST_TEXT }));
    else if (fitting.length >= slots) notices.push(tn("attachments.tooMany", MOST_PICTURES, { name }));
    else fitting.push(file);
  }
  return { fitting, notices };
}

function siftFor(form, picked) {
  const { fitting, notices } = sift(picked, freeSlots(form));
  if (notices.length) setMessage(notices.join(" "), true);
  return fitting;
}

/** Files that wait for "attach". */
export const holdFiles = (form, picked) => attach(form, { waiting: siftFor(form, picked) });

// ---- drawing it ---------------------------------------------------------------

/** Without animations, a GIF shows its first picture and stays there. */
export function holdStill(image) {
  if (!reducedMotion()) return image;
  image.classList.add("still-gif-loading");
  const show = () => image.classList.remove("still-gif-loading");
  image.addEventListener("error", show, { once: true });
  image.addEventListener("load", () => {
    const canvas = el("canvas", { width: image.naturalWidth, height: image.naturalHeight, role: "img", "aria-label": image.alt });
    canvas.getContext("2d").drawImage(image, 0, 0);
    show();
    image.before(canvas);
    image.hidden = true;
  }, { once: true });
  return image;
}

const fileChip = ({ name }, index) => el("span", { class: "composer-file" }, name,
  el("button", { type: "button", class: "button button-quiet composer-file-remove", data: { action: "remove-composer-file", fileIndex: index }, text: t("common.remove") }));

const gifChip = (id) => el("div", { class: "gif-chip" },
  el("img", { src: `/api/gifs/${encodeURIComponent(id)}`, loading: "lazy", alt: t("gifs.selectedImage") }),
  el("button", { type: "button", class: "gif-remove", data: { action: "remove-gif", gifId: id }, "aria-label": t("gifs.removeImage"), text: "×" }));

function paint(form) {
  const { files, gifs, waiting } = attachedTo(form);
  const fill = (selector, nodes) => {
    const box = form.querySelector(selector);
    box.replaceChildren(...nodes);
    box.hidden = nodes.length === 0;
  };
  fill('[data-composer-strip="images"]', files.map(fileChip));
  fill('[data-composer-strip="gifs"]', gifs.map(gifChip));
  for (const image of form.querySelectorAll(".gif-chip img")) holdStill(image);
  form.querySelector(".composer-pending").hidden = waiting.length === 0;
  form.querySelector(".composer-pending-note").textContent = waiting.length
    ? tn("composer.pendingImages", waiting.length, { names: waiting.map(({ name }) => name).join(", ") }) : "";
}

const quietButton = (action, label) => el("button", { type: "button", class: "button button-quiet", data: { action }, text: label });
const iconButton = (action, icon, label) => el("button", {
  type: "button", class: "button button-quiet icon-button", data: { action }, "aria-label": label, title: label,
}, menuIcon(icon));

/** The strip for pasted pictures and the row under the box. withPoll: only a new post can have one. */
export function pictureParts({ withPoll }) {
  const input = el("input", {
    type: "file", accept: TYPES.join(","), multiple: true, hidden: true, tabindex: "-1", "aria-hidden": "true", data: { composerInput: "images" },
    on: {
      change() {
        const { form } = input;
        attach(form, { files: [...attachedTo(form).files, ...siftFor(form, input.files)] });
        // So the same file can be picked again.
        input.value = "";
      },
    },
  });
  // The sketch tool puts its button here when it's on (public/js/fun/). Until
  // then the seat takes no room.
  const seat = el("span");
  seat.style.display = "contents";
  emit("place", "sketch-button", seat, (file) => holdFiles(input.form, [file]));
  return [
    el("div", { class: "composer-pending", hidden: true },
      el("span", { class: "composer-pending-note", "aria-live": "polite" }),
      quietButton("attach-pending-files", t("composer.pendingAttach")), quietButton("dismiss-pending-files", t("composer.pendingDismiss"))),
    el("div", { class: "composer-attach-row" },
      iconButton("composer-attach", "paperclip", t("composer.attachImagesLabel")),
      iconButton("open-gif-picker", "images", t("composer.gallery")),
      withPoll && iconButton("open-poll-dialog", "chart-column", t("composer.pollLabel")),
      seat,
      el("span", { class: "form-note", text: t("composer.imageNote", { max: MOST_PICTURES }) }),
      el("div", { class: "composer-files", hidden: true, data: { composerStrip: "images" } }),
      el("div", { class: "composer-files", hidden: true, data: { composerStrip: "gifs" } }),
      input),
  ];
}

/** Paste into the box, or drop anywhere on the form. */
export function catchPictures(form, field) {
  field.addEventListener("paste", (event) => {
    const { files, types } = event.clipboardData ?? { files: [], types: [] };
    // Something copied as text and a picture pastes as text, like always.
    if (!files.length || types.includes("text/plain")) return;
    event.preventDefault();
    holdFiles(form, files);
  });
  const hasFiles = (event) => event.dataTransfer?.types.includes("Files");
  form.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    form.classList.add(DROP_CLASS);
  });
  form.addEventListener("dragleave", () => form.classList.remove(DROP_CLASS));
  form.addEventListener("drop", (event) => {
    form.classList.remove(DROP_CLASS);
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    holdFiles(form, event.dataTransfer.files);
  });
}

// ---- the buttons --------------------------------------------------------------

export const ACTIONS = {
  "composer-attach": ({ form }) => form.querySelector('[data-composer-input="images"]').click(),
  "remove-composer-file": ({ form, dataset }) => attach(form, { files: attachedTo(form).files.toSpliced(Number(dataset.fileIndex), 1) }),
  // Checked again: the free places may be gone by now.
  "attach-pending-files": ({ form }) => attach(form, { files: [...attachedTo(form).files, ...siftFor(form, attachedTo(form).waiting)], waiting: [] }),
  "dismiss-pending-files": ({ form }) => attach(form, { waiting: [] }),
  "remove-gif": ({ form, dataset }) => attach(form, { gifs: attachedTo(form).gifs.filter((id) => id !== dataset.gifId) }),
};
