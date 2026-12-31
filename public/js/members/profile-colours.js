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

// The colour fields in the profile editor: a warning when a colour is hard to
// read (never a refusal), and the colour picker. A typed #rrggbb works without both.
import { colord, extend } from "/js/vendor/colord.mjs";
import a11y from "/js/vendor/colord-a11y.mjs";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { vendorStylesheet } from "../core/vendor.js";

extend([a11y]);

const LEAST_CONTRAST = 4.5;
const STEP = 0.02;
const MAX_STEPS = 50;
// An accent is text on the paper of both themes (--paper in styles.css); a banner has white text on it.
const PAPER = Object.freeze({ light: "#fffaf0", dark: "#1d2836" });
const WHITE = "#ffffff";
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const FIELD = "profile2-colour-field";

/** The same colour, as little darker (or lighter, on dark paper) as it takes to read it. */
export function readableOn(hex, paper) {
  const [colour, darker] = [colord(hex), colord(paper).luminance() > 0.5];
  for (let step = 0; step <= MAX_STEPS; step += 1) {
    const next = darker ? colour.darken(STEP * step) : colour.lighten(STEP * step);
    if (next.contrast(paper) >= LEAST_CONTRAST) return next.toHex();
  }
  return darker ? "#000000" : WHITE;
}

const CHECKS = Object.freeze({
  accent: [[PAPER.light, "profile2.contrastLight"], [PAPER.dark, "profile2.contrastDark"]],
  banner: [[WHITE, "profile2.contrastBanner"]],
});

/** { key, ratio, better } for the first paper a colour is hard to read on, or null. */
export function contrastTrouble(kind, value) {
  const hex = value.trim();
  if (!HEX.test(hex)) return null;
  for (const [paper, key] of CHECKS[kind]) {
    const ratio = colord(hex).contrast(paper);
    if (ratio < LEAST_CONTRAST) return { key, ratio: String(Math.round(ratio * 10) / 10), better: readableOn(hex, paper) };
  }
  return null;
}

function watch(input, kind) {
  const text = el("span");
  const fix = el("button", { type: "button", class: "button button-quiet profile2-contrast-fix", icon: "palette" });
  const note = el("p", { class: "profile2-contrast-note", role: "status" }, text, fix);
  let better = "";
  const check = () => {
    const trouble = contrastTrouble(kind, input.value);
    note.hidden = !trouble;
    better = trouble?.better ?? "";
    text.textContent = trouble ? t(trouble.key, { ratio: trouble.ratio }) : "";
    fix.textContent = trouble ? t("profile2.contrastUse", { color: better }) : "";
  };
  fix.addEventListener("click", () => {
    input.value = better;
    for (const name of ["input", "change"]) input.dispatchEvent(new Event(name, { bubbles: true }));
  });
  for (const name of ["input", "change"]) input.addEventListener(name, check);
  input.after(note);
  check();
}

export async function improveColours(root) {
  const fields = [[root.querySelector("#profile-banner-color"), "banner"], [root.querySelector(".accent-color-input"), "accent"]];
  for (const [input, kind] of fields) {
    input.classList.add(FIELD);
    watch(input, kind);
  }
  const [{ default: Coloris }] = await Promise.all([import("/js/vendor/coloris.min.js"), vendorStylesheet("coloris.min.css")]);
  // init() first: the settings need the picker on the page.
  Coloris.init();
  Coloris({
    el: `.${FIELD}`, alpha: false, format: "hex", themeMode: "auto",
    clearButton: true, clearLabel: t("profile2.pickerClear"), closeButton: true, closeLabel: t("common.close"),
    a11y: { open: t("profile2.pickerOpen"), close: t("common.close"), clear: t("profile2.pickerClear") },
  });
}
