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

// What a chat message looks like: text, a GIF from the forum's library
// ("[gif:id]"), a private picture ("[img:id]") or a few big emoji.
import { api } from "../core/api.js";
import { el, reducedMotion } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { device } from "../core/storage.js";

const GIF = /^\[gif:([0-9a-f-]{36})\]$/;
const PICTURE = /^\[img:([0-9a-f-]{36})\]$/;
const GIF_ID = /^[0-9a-f-]{36}$/;
const EFFECTS = "wempo-dm-effects";
const BIG_EMOJI_MAX = 3;
const BIG_EMOJI_CHARS = 64;

const idIn = (body, shape) => String(body ?? "").trim().match(shape)?.[1] ?? null;
export const gifIn = (body) => idIn(body, GIF);
export const pictureIn = (body) => idIn(body, PICTURE);
export const gifText = (id) => `[gif:${id}]`;

// Extra parts of one emoji: joiner, "draw as emoji", and the letters inside some flags.
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f|[\u{e0020}-\u{e007f}])+$/u;
const EMOJI_START = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

/** One to three emoji and nothing else. */
export function isEmojiOnly(body) {
  const text = String(body ?? "").trim();
  if (!text || text.length > BIG_EMOJI_CHARS || !Intl.Segmenter) return false;
  const signs = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map(({ segment }) => segment).filter((sign) => sign.trim());
  return signs.length <= BIG_EMOJI_MAX && signs.every((sign) => EMOJI.test(sign) && EMOJI_START.test(sign));
}

// Big bouncy emoji, only on this device. Still works for this page when nothing can be stored.
let effects = null;
export const effectsOn = () => effects ?? device.get(EFFECTS) === "1";
export function setEffects(on) {
  effects = on;
  device.set(EFFECTS, on ? "1" : "0");
}

// Somebody who asked for less motion gets the first frame.
function stillFrame(image, className) {
  const canvas = el("canvas", { class: className, width: image.naturalWidth, height: image.naturalHeight, role: image.alt ? "img" : null, "aria-label": image.alt || null });
  canvas.getContext("2d").drawImage(image, 0, 0);
  return canvas;
}
function freeze(image, className, show) {
  image.classList.add("chat-gif-loading");
  image.addEventListener("load", () => {
    image.classList.remove("chat-gif-loading");
    show(stillFrame(image, className));
  }, { once: true });
}

/** The still picture is a button: press to play, press again to stop. */
function gifButton(image) {
  let still = null;
  const button = el("button", { type: "button", class: "chat-gif-toggle", "aria-pressed": "false", "aria-label": image.alt }, image);
  freeze(image, "chat-gif", (frame) => {
    still = frame;
    button.replaceChildren(still);
  });
  button.addEventListener("click", () => {
    if (!still) return;
    const playing = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(playing));
    button.replaceChildren(playing ? image : still);
  });
  return button;
}

const picture = (src, alt, className, failed) => el("img", { class: className, loading: "lazy", decoding: "async", alt, src, on: { error: failed } });

function gifBody(body, className, id) {
  const line = el("p", { class: `${className} chat-gif-body` });
  const image = picture(`/api/gifs/${id}`, t("chat.gifAlt"), "chat-gif", () => {
    line.className = className;
    line.textContent = body;
  });
  line.append(reducedMotion() ? gifButton(image) : image);
  return line;
}

function pictureBody(className, id, author) {
  const line = el("p", { class: `${className} chat-dm-image-body` });
  line.append(picture(`/api/dm/images/${id}`, t("dm.imageFrom", { name: author }), "chat-dm-image", () => {
    line.className = className;
    line.replaceChildren(el("span", { class: "chat-dm-image-missing", text: t("dm.imageUnavailable") }));
  }));
  return line;
}

/** author: whose private message it is; the lobby has no pictures and no big emoji. */
export function messageBody(className, body, { author = null } = {}) {
  const [gif, image] = [gifIn(body), author !== null && pictureIn(body)];
  if (image) return pictureBody(className, image, author);
  if (gif) return gifBody(body, className, gif);
  const big = author !== null && effectsOn() && isEmojiOnly(body);
  return el("p", { class: big ? `${className} chat-emoji-jumbo` : className, text: body ?? "" });
}

let library = null;
/** Asked again the next time the panel opens. */
export const forgetGifs = () => { library = null; };
const gifLibrary = () => {
  library ??= api("/api/gifs").then(({ gifs }) => gifs.filter(({ id }) => GIF_ID.test(id)), (error) => {
    library = null;
    throw error;
  });
  return library;
};

function gifChoice({ id }, pick) {
  const image = el("img", { alt: "", loading: "lazy", decoding: "async", src: `/api/gifs/${id}` });
  const button = el("button", { type: "button", class: "chat-widget-gif-pick", "aria-label": t("chat.sendThisGif"), on: { click: () => pick(id) } }, image);
  if (reducedMotion()) freeze(image, null, (still) => button.replaceChildren(still));
  return button;
}

/** The GIF button and the box it opens. */
export function gifPicker(send) {
  const grid = el("div", { class: "chat-widget-gif-grid", role: "group", "aria-label": t("chat.gifLibrary"), hidden: true });
  const toggle = el("button", { type: "button", class: "chat-widget-gif-button", "aria-label": t("chat.sendGif"), "aria-expanded": "false", text: "GIF" });
  const note = (key) => grid.replaceChildren(el("p", { class: "chat-widget-gif-note", text: t(key) }));
  const setOpen = (open) => {
    grid.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  const pick = (id) => {
    setOpen(false);
    toggle.focus();
    send(gifText(id));
  };
  toggle.addEventListener("click", async () => {
    setOpen(grid.hidden);
    if (grid.hidden) return;
    note("chat.gifsLoading");
    try {
      const gifs = await gifLibrary();
      if (gifs.length) grid.replaceChildren(...gifs.map((gif) => gifChoice(gif, pick)));
      else note("chat.gifsEmpty");
    } catch {
      note("chat.gifsFailed");
    }
  });
  grid.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // Closes this box, not the whole panel.
    event.preventDefault();
    setOpen(false);
    toggle.focus();
  });
  return { toggle, grid };
}
