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

// How hard a new password is to guess, shown while you type it. Only advice:
// the server's own rules decide. The password never leaves the page; the
// checker (zxcvbn-ts) is fetched the first time somebody types into a field.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { vendorScript } from "../core/vendor.js";

const FILES = ["core", "language-common", "language-en"].map((name) => `zxcvbn-ts/${name}.js`);
const TYPING_PAUSE_MS = 200;

let checker = null;
async function openChecker() {
  const parts = await vendorScript("zxcvbnts", ...FILES);
  const [common, english] = [parts["language-common"], parts["language-en"]];
  checker ??= new parts.core.ZxcvbnFactory({
    translations: english.translations,
    graphs: common.adjacencyGraphs,
    dictionary: { ...common.dictionary, ...english.dictionary },
  });
  return checker;
}

/** Puts the meter under the password field in `root`. 0 is easy to guess, 4 is very hard. */
export function addStrengthMeter(root, selector) {
  const input = root.querySelector(selector);
  const meter = el("meter", { min: 0, max: 4, low: 2, high: 3, optimum: 4, value: 0, "aria-label": t("security.strengthLabel") });
  const verdict = el("span", { class: "strength-verdict", "aria-live": "polite" });
  input.after(el("div", { class: "strength-meter" }, meter, verdict));

  const measure = async () => {
    const password = input.value;
    if (!password) {
      meter.value = 0;
      verdict.textContent = "";
      return;
    }
    try {
      const { score } = (await openChecker()).check(password);
      if (input.value !== password) return;
      meter.value = score;
      verdict.textContent = t(`security.strength${score}`);
    } catch {
      // The checker couldn't be fetched: no advice, nothing broken.
      verdict.textContent = "";
    }
  };
  let timer = 0;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(measure, TYPING_PAUSE_MS);
  });
  return root;
}
