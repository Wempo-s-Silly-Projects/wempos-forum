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

// The Run button and output panel under a ```polytoria code block (owner
// decision for beta: only that fence, never plain ```luau). Nothing loads
// until the reader presses Run: then polytoria-run.ts is imported and the
// sealed frame starts. Every line of output is painted with textContent;
// lines the engine marks "not supported in the forum preview yet" get their
// own class so they read as honest gaps, not as the script's output.
import { t } from "./i18n.ts";
import type { PreviewLine, PreviewResult, PreviewRun } from "./polytoria-run.ts";

type RunnerModule = Pick<typeof import("./polytoria-run.ts"), "runPolytoriaPreview">;
const POLYTORIA_FENCE = "polytoria";
const SECONDS_DIGITS = 2;

export function isPolytoriaFence(info: unknown): boolean {
  return String(info ?? "").trim().toLowerCase() === POLYTORIA_FENCE;
}

const make = <K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function previewStatus(result: PreviewResult): string {
  switch (result.kind) {
    case "finished": return t("polytoria.finished", { seconds: result.clock.toFixed(SECONDS_DIGITS) });
    case "still-running": return t("polytoria.stillRunning", { seconds: result.clock.toFixed(SECONDS_DIGITS) });
    case "stopped": return t("polytoria.stopped");
    case "timed-out": return t("polytoria.timedOut");
    case "crashed": return t("polytoria.crashed");
    default: return t("polytoria.loadFailed");
  }
}

export function createPolytoriaPanel(
  document: Document,
  getSource: () => string,
  importRunner: () => Promise<RunnerModule> = () => import("./polytoria-run.ts"),
): HTMLDivElement {
  const panel = make(document, "div", "polytoria-preview");
  const bar = make(document, "div", "polytoria-preview-bar");
  const run = make(document, "button", "button polytoria-run", t("polytoria.run"));
  run.type = "button";
  const stop = make(document, "button", "button button-quiet polytoria-stop", t("polytoria.stop"));
  stop.type = "button";
  stop.hidden = true;
  const status = make(document, "span", "polytoria-status");
  status.setAttribute("role", "status");
  bar.append(run, stop, status);
  const note = make(document, "p", "polytoria-preview-note", t("polytoria.note"));
  const output = make(document, "pre", "polytoria-output");
  output.setAttribute("role", "log");
  output.setAttribute("aria-label", t("polytoria.outputLabel"));
  output.hidden = true;
  panel.append(bar, note, output);

  let active: PreviewRun | null = null;
  let stopEarly = false;
  const addLine = (line: PreviewLine): void => {
    output.append(make(document, "span", "polytoria-line polytoria-line-" + line.kind, line.text + "\n"));
  };
  const finish = (result: PreviewResult): void => {
    active = null;
    run.disabled = false;
    stop.hidden = true;
    panel.removeAttribute("aria-busy");
    status.textContent = previewStatus(result);
  };
  run.addEventListener("click", () => {
    if (active || run.disabled) return;
    run.disabled = true;
    stop.hidden = false;
    panel.setAttribute("aria-busy", "true");
    output.replaceChildren();
    output.hidden = false;
    status.textContent = t("polytoria.loading");
    stopEarly = false;
    importRunner().then((runner) => {
      if (stopEarly) return finish({ kind: "stopped" });
      status.textContent = t("polytoria.running");
      active = runner.runPolytoriaPreview(document, getSource(), { line: addLine, finish });
    }, () => finish({ kind: "load-failed" }));
  });
  stop.addEventListener("click", () => {
    if (active) active.stop();
    else stopEarly = true;
  });
  return panel;
}
