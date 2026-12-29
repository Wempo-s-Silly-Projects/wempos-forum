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

// Reading comfort (wave 5.27 F1): line spacing and always-underline links,
// stored in this browser only, exactly like the reader text size
// (text-size.js): a "forum-" device-preference key that survives sign-out,
// painted on the root element, preloaded before first paint by
// theme-preload.js.
import { t } from "./i18n.ts";

// Device-preference storage: reads need getItem, the pickers also write.
type PrefReader = Pick<Storage, "getItem"> | null | undefined;
type PrefStore = Pick<Storage, "getItem" | "setItem"> | null | undefined;

export const LINE_SPACING_STORAGE_KEY = "forum-line-spacing";
export const LINE_SPACINGS = Object.freeze(["default", "relaxed", "spacious"] as const);
export type LineSpacing = typeof LINE_SPACINGS[number];
const isLineSpacing = (value: unknown): value is LineSpacing => (LINE_SPACINGS as readonly unknown[]).includes(value);
const LINE_SPACING_LABEL_KEYS = Object.freeze({
  default: "readingComfort.lineSpacingDefault",
  relaxed: "readingComfort.lineSpacingRelaxed",
  spacious: "readingComfort.lineSpacingSpacious",
});
const LINE_SPACING_PICKER_ID = "line-spacing-pref";

export const LINK_UNDERLINE_STORAGE_KEY = "forum-link-underline";
const LINK_UNDERLINE_ON = "on";
const LINK_UNDERLINE_OFF = "off";

// Easy-reading spacing (v5.40.0 F3): WCAG 1.4.12 text spacing (letters,
// words, lines, paragraphs) as one class on <html>; same device-preference
// storage as the rest of Reading comfort.
export const EASY_READING_STORAGE_KEY = "forum-easy-reading";
export const EASY_READING_CLASS = "easy-reading";

// Forum font (2026-12-16): "default" is Comic Neue with the Unicode fallback
// chain (/fonts/forum/forum-font.css); "standard" is the device's own sans
// serif, and then no font file downloads (the Comic Neue preload is only
// added by theme-preload.js for "default"). Painted as data-font on <html>.
export const FONT_STORAGE_KEY = "forum-font";
export const FONTS = Object.freeze(["default", "standard"] as const);
export type ForumFont = typeof FONTS[number];
const isFont = (value: unknown): value is ForumFont => (FONTS as readonly unknown[]).includes(value);
const FONT_LABEL_KEYS = Object.freeze({
  default: "readingComfort.fontDefault",
  standard: "readingComfort.fontStandard",
});
const FONT_PICKER_ID = "font-pref";

export const normalizeFont = (value: unknown): ForumFont => (isFont(value) ? value : "default");

export function readFont(storage: PrefReader): ForumFont {
  try {
    return normalizeFont(storage?.getItem(FONT_STORAGE_KEY) ?? null);
  } catch {
    return "default";
  }
}

export function applyFont(doc: Document, font: unknown): void {
  doc.documentElement.dataset.font = normalizeFont(font);
}

export const normalizeLineSpacing = (value: unknown): LineSpacing => (isLineSpacing(value) ? value : "default");

export function readLineSpacing(storage: PrefReader): LineSpacing {
  try {
    return normalizeLineSpacing(storage?.getItem(LINE_SPACING_STORAGE_KEY) ?? null);
  } catch {
    return "default";
  }
}

export function applyLineSpacing(doc: Document, spacing: unknown): void {
  doc.documentElement.dataset.lineSpacing = normalizeLineSpacing(spacing);
}

export function readLinkUnderline(storage: PrefReader): boolean {
  try {
    return storage?.getItem(LINK_UNDERLINE_STORAGE_KEY) === LINK_UNDERLINE_ON;
  } catch {
    return false;
  }
}

export function applyLinkUnderline(doc: Document, on: unknown): void {
  doc.documentElement.dataset.linkUnderline = on ? LINK_UNDERLINE_ON : LINK_UNDERLINE_OFF;
}

const storeQuietly = (storage: PrefStore, key: string, value: string): void => {
  try {
    storage?.setItem(key, value);
  } catch {
    // Blocked storage: the choice still applies for this page view.
  }
};

export function createLineSpacingPicker(doc: Document, storage: PrefStore): HTMLLabelElement {
  const wrapper = doc.createElement("label");
  wrapper.className = "line-spacing-pref";
  wrapper.setAttribute("for", LINE_SPACING_PICKER_ID);
  wrapper.append(doc.createTextNode(t("readingComfort.lineSpacing") + " "));
  const select = doc.createElement("select");
  select.id = LINE_SPACING_PICKER_ID;
  for (const spacing of LINE_SPACINGS) {
    const option = doc.createElement("option");
    option.value = spacing;
    option.textContent = t(LINE_SPACING_LABEL_KEYS[spacing]);
    select.append(option);
  }
  select.value = readLineSpacing(storage);
  select.addEventListener("change", () => {
    const spacing = normalizeLineSpacing(select.value);
    storeQuietly(storage, LINE_SPACING_STORAGE_KEY, spacing);
    applyLineSpacing(doc, spacing);
  });
  wrapper.append(select);
  return wrapper;
}

export function createFontPicker(doc: Document, storage: PrefStore): HTMLLabelElement {
  const wrapper = doc.createElement("label");
  wrapper.className = "font-pref";
  wrapper.setAttribute("for", FONT_PICKER_ID);
  wrapper.append(doc.createTextNode(t("readingComfort.font") + " "));
  const select = doc.createElement("select");
  select.id = FONT_PICKER_ID;
  for (const font of FONTS) {
    const option = doc.createElement("option");
    option.value = font;
    option.textContent = t(FONT_LABEL_KEYS[font]);
    select.append(option);
  }
  select.value = readFont(storage);
  select.addEventListener("change", () => {
    const font = normalizeFont(select.value);
    storeQuietly(storage, FONT_STORAGE_KEY, font);
    applyFont(doc, font);
  });
  wrapper.append(select);
  return wrapper;
}

export function createLinkUnderlineToggle(doc: Document, storage: PrefStore): HTMLLabelElement {
  const wrapper = doc.createElement("label");
  wrapper.className = "link-underline-pref";
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.checked = readLinkUnderline(storage);
  box.addEventListener("change", () => {
    const on = Boolean(box.checked);
    storeQuietly(storage, LINK_UNDERLINE_STORAGE_KEY, on ? LINK_UNDERLINE_ON : LINK_UNDERLINE_OFF);
    applyLinkUnderline(doc, on);
  });
  wrapper.append(box, doc.createTextNode(" " + t("readingComfort.underlineLinks")));
  return wrapper;
}

export function readEasyReading(storage: PrefReader): boolean {
  try {
    return storage?.getItem(EASY_READING_STORAGE_KEY) === LINK_UNDERLINE_ON;
  } catch {
    return false;
  }
}

export function applyEasyReading(doc: Document, on: unknown): void {
  doc.documentElement.classList.toggle(EASY_READING_CLASS, Boolean(on));
}

export function createEasyReadingToggle(doc: Document, storage: PrefStore): HTMLLabelElement {
  const wrapper = doc.createElement("label");
  wrapper.className = "easy-reading-pref";
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.checked = readEasyReading(storage);
  box.addEventListener("change", () => {
    const on = Boolean(box.checked);
    storeQuietly(storage, EASY_READING_STORAGE_KEY, on ? LINK_UNDERLINE_ON : LINK_UNDERLINE_OFF);
    applyEasyReading(doc, on);
  });
  wrapper.append(box, doc.createTextNode(" " + t("readingComfort.easyReading")));
  return wrapper;
}
