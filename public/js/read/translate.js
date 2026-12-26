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

// Posts in another language show up in the reader's, translated by the
// forum's AI, with a line under them to see the original or switch it off.
import { api } from "../core/api.js";
import { emit, on } from "../core/bus.js";
import { el, panel } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { moduleOn } from "../core/site.js";
import { state } from "../core/state.js";
import { device } from "../core/storage.js";

const KEY = "wempo-auto-translate";
const AT_ONCE = 2;
const NEAR_SCREEN = "400px";

// What the translation model speaks, and other codes for the same languages.
const MODEL_LANGUAGES = new Set((
  "af am ar ast az ba be bg bn br bs ca ceb cs cy da de el en es et fa ff fi fr fy ga gd gl gu ha he hi hr ht hu hy id ig ilo is it ja jv ka kk km kn ko " +
  "lb lg ln lo lt lv mg mk ml mn mr ms my ne nl no ns oc or pa pl ps pt ro ru sd si sk sl so sq sr ss su sv sw ta th tl tn tr uk ur uz vi wo xh yi yo zh zu"
).split(" "));
const OTHER_CODES = new Map([["nb", "no"], ["nn", "no"], ["iw", "he"], ["fil", "tl"], ["in", "id"], ["ji", "yi"]]);

/** The model's code for a language, or null when it doesn't speak it. */
export function modelLanguage(tag) {
  const base = String(tag ?? "").trim().toLowerCase().split(/[-_]/)[0];
  const code = OTHER_CODES.get(base) ?? base;
  return MODEL_LANGUAGES.has(code) ? code : null;
}

// ---- On or off. A guest's choice stays in this browser; a member's is on their account too.

// For a browser that can't remember anything.
let forNow = true;
export function translationOn() {
  const stored = device.get(KEY);
  return stored === null ? forNow : stored !== "off";
}
function remember(on) {
  forNow = on;
  device.set(KEY, on ? "on" : "off");
}
/** The account's own choice wins over whatever this browser had. */
export function followAccount(user) {
  if (typeof user?.autoTranslate === "boolean") remember(user.autoTranslate);
}
/** Answers whether the account took it; this browser remembers either way. */
async function setTranslation(on) {
  remember(on);
  emit("auto-translate", on);
  if (!state.user) return true;
  return api("/api/me/auto-translate", { method: "PUT", body: { on } }).then(() => true, () => false);
}

/** The switch on the settings page. */
export function translateSetting() {
  const status = el("p", { class: "muted", role: "status" });
  const box = el("input", { type: "checkbox", checked: translationOn() });
  box.addEventListener("change", async () => {
    status.textContent = "";
    if (!await setTranslation(box.checked)) status.textContent = t("autoTranslate.saveError");
  });
  const section = panel(t("autoTranslate.title"), t("autoTranslate.note"), el("label", {}, box, el("span", { text: t("autoTranslate.toggle") })), status);
  section.classList.add("auto-translate-panel");
  return section;
}

// ---- Asking for a translation, two at a time and each one once

const waiting = [];
let running = 0;
function next() {
  if (running >= AT_ONCE || !waiting.length) return;
  running += 1;
  waiting.shift()().finally(() => {
    running -= 1;
    next();
  });
}
const inLine = (ask) => new Promise((done) => {
  waiting.push(() => ask().then(done, () => done(null)));
  next();
});

const answers = new Map();
function translationOf(postId, body, from, to) {
  const key = JSON.stringify([postId, from, to, body]);
  if (!answers.has(key)) {
    const query = new URLSearchParams({ from, to });
    const answer = inLine(() => api(`/api/posts/${Number(postId)}/translation?${query}`)).then((reply) => {
      const { translation } = reply ?? {};
      return typeof translation?.body === "string" && translation.body ? translation : null;
    });
    answers.set(key, answer);
    // One that failed may be asked again.
    answer.then((translation) => { if (!translation) answers.delete(key); });
  }
  return answers.get(key);
}

// ---- On the card

function languageName(code) {
  try {
    return new Intl.DisplayNames([currentLocale()], { type: "language" }).of(code) || code;
  } catch {
    return code;
  }
}

const noteButton = (name, text, click) =>
  el("button", { type: "button", class: `button button-quiet post-translation-${name}`, on: { click }, text });
const note = (text, data, ...buttons) => el("p", { class: "post-translation-note", data },
  el("span", { class: "post-translation-label", text }), buttons.map((button) => [" \u00b7 ", button]));

const offNote = (from) => note(t("autoTranslate.offNote", { language: languageName(from) }), { autoTranslate: "off" },
  noteButton("on", t("autoTranslate.turnOn"), () => setTranslation(true)));

function translatedNote(from, originals, translated) {
  const show = (original) => {
    for (const node of originals) node.hidden = !original;
    for (const node of translated) node.hidden = original;
    toggle.setAttribute("aria-pressed", String(original));
    toggle.textContent = t(original ? "render.showTranslation" : "render.showOriginal");
  };
  const toggle = noteButton("toggle", "", () => show(toggle.getAttribute("aria-pressed") !== "true"));
  show(false);
  return note(t("autoTranslate.translatedByAi", { language: languageName(from) }), {}, toggle,
    noteButton("off", t("autoTranslate.turnOff"), () => setTranslation(false)));
}

const cards = new Set();
on("auto-translate", (isOn) => {
  for (const card of cards) {
    if (card.isConnected()) card.apply(isOn);
    else cards.delete(card);
  }
});

/** render(body): the elements for a translated text. */
export function translatable({ post, blocks, from, to, render }) {
  // Everything added under the text; taking it away brings the original back.
  let added = [];
  const originals = blocks.filter((block) => !block.hidden);
  const put = (nodes) => {
    for (const node of added) node.remove();
    for (const node of originals) node.hidden = false;
    added = nodes;
    blocks.at(-1).after(...nodes);
  };
  const apply = async (isOn) => {
    if (!isOn) {
      put([offNote(from)]);
      return;
    }
    put([]);
    const translation = await translationOf(post.id, post.body, from, to);
    if (!translation || added.length || !translationOn()) return;
    const translated = render(translation.body);
    if (!translated.length) return;
    for (const node of translated) node.setAttribute("lang", translation.to);
    put(translated);
    // Only now: putting something in shows the original again.
    const line = translatedNote(translation.from, originals, translated);
    translated.at(-1).after(line);
    added = [...translated, line];
  };
  cards.add({ isConnected: () => blocks.at(-1).isConnected, apply });
  apply(translationOn());
}

function whenNear(node, run) {
  const watcher = new IntersectionObserver((entries) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    watcher.disconnect();
    run();
  }, { rootMargin: NEAR_SCREEN });
  watcher.observe(node);
}

const WORDS = ".post-body, .post-heading, .md-list, .post-quote";

/** Says which language a card's text is in, and translates it once it's nearly on screen. render(body) as above. */
export async function addTranslation(card, post, blocks, render) {
  if (!blocks.length || !String(post.body ?? "").trim()) return;
  const { detectLanguage } = await import("./lang-detect.js");
  const language = await detectLanguage(post.body);
  if (!language) return;
  for (const block of blocks) if (block.matches(WORDS)) block.setAttribute("lang", language);
  const [from, to] = [modelLanguage(language), modelLanguage(currentLocale())];
  if (!moduleOn("translate") || !from || !to || from === to || !post.id) return;
  whenNear(card, () => translatable({ post, blocks, from, to, render }));
}
