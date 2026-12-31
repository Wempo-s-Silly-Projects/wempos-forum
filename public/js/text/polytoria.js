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

// The Run button under a ```polytoria block. Nothing loads until you press it;
// then polytoria-run.js starts the script in its sealed page. What the script
// prints only ever goes in as text.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

export const isPolytoria = (info) => info.trim().toLowerCase() === "polytoria";

/** The button, how it's going, and what the script prints. */
export function polytoriaPanel(source) {
  let running = null; // AbortController of the run you're watching
  const status = el("span", { class: "polytoria-status", role: "status" });
  const output = el("pre", { class: "polytoria-output", role: "log", "aria-label": t("polytoria.outputLabel"), hidden: true });
  const run = el("button", { type: "button", class: "button button-secondary polytoria-run", icon: "play", on: { click: start } }, t("polytoria.run"));
  const stop = el("button", { type: "button", class: "button button-quiet polytoria-stop", icon: "x", hidden: true, on: { click: () => running?.abort() } }, t("polytoria.stop"));
  const panel = el("div", { class: "polytoria-preview" },
    el("div", { class: "polytoria-preview-bar" }, run, stop, status),
    el("p", { class: "polytoria-preview-note" }, t("polytoria.note")), output);

  const line = ({ kind, text }) => output.append(el("span", { class: `polytoria-line polytoria-line-${kind}` }, `${text}\n`));

  async function start() {
    if (running) return;
    running = new AbortController();
    const { signal } = running;
    run.disabled = true;
    stop.hidden = false;
    panel.setAttribute("aria-busy", "true");
    output.replaceChildren();
    output.hidden = false;
    status.textContent = t("polytoria.loading");
    let end = { result: "loadFailed" };
    try {
      const { runScript } = await import("./polytoria-run.js");
      end = await runScript(source, { signal, line, onStart: () => { status.textContent = t("polytoria.running"); } });
    } catch (error) {
      console.warn("The preview didn't load:", error);
    }
    running = null;
    // The keyboard stays here when the button it was on goes away.
    const wasOnStop = document.activeElement === stop;
    run.disabled = false;
    stop.hidden = true;
    if (wasOnStop) run.focus();
    panel.removeAttribute("aria-busy");
    status.textContent = t(`polytoria.${end.result}`, { seconds: (end.clock ?? 0).toFixed(2) });
  }
  return panel;
}
