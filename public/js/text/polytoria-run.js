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

// Runs one Polytoria script, after a press on Run (polytoria.js). It runs in a
// throwaway <iframe sandbox="allow-scripts"> with the sealed page in it
// (public/polytoria-sandbox.html, policy in api/polytoria-sandbox.js), and in
// there in a worker with the engine as WebAssembly. That page can't fetch, so
// this one brings the engine. Stopping is taking the frame away: that ends the
// worker, however busy it is.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";

export const SANDBOX_PAGE = "/polytoria-sandbox";
export const ENGINE_FILES = Object.freeze(["/polytoria/runner.js", "/polytoria/worker-glue.js", "/polytoria/prelude.luau"]);
// The engine stops a script itself after 2.5 s of work; this is for when it can't.
const LONGEST_MS = 8000;
const LONGEST_LINE = 20_000;
const JOB = Object.freeze({ path: "ScriptService.Script", maxSeconds: 30, timeoutSec: 20, maxLines: 2000 });
const LINE_KINDS = ["print", "warn", "error", "note"];
// The engine's own words for something the preview can't do yet.
const UNSUPPORTED = "not supported in the forum preview yet"; // i18n-ignore

/** What the sealed frame says, with every part checked; null for anything else, or from anybody else. */
export function frameMessage({ source, data }, frameWindow) {
  if (!frameWindow || source !== frameWindow || !data || typeof data !== "object") return null;
  if (data.type === "ready") return { type: "ready" };
  if (data.type === "line") {
    const text = String(data.text ?? "").slice(0, LONGEST_LINE);
    const kind = LINE_KINDS.includes(data.kind) ? data.kind : "note";
    return { type: "line", kind: text.includes(UNSUPPORTED) ? "unsupported" : kind, text };
  }
  if (data.type !== "done") return null;
  const clock = Number(data.clock);
  const result = { done: "finished", crash: "crashed" }[data.exitReason] ?? "stillRunning";
  return { type: "done", result, clock: clock >= 0 && Number.isFinite(clock) ? clock : 0 };
}

const readFile = async (path) => (await api(path, { as: "blob" })).text();
let engine = null;

/** { code, prelude }, fetched once; a failed try is forgotten, so the next press asks again. */
export function loadEngine(read = readFile) {
  engine ??= Promise.all(ENGINE_FILES.map((path) => read(path))).then(
    ([runner, glue, prelude]) => ({ code: `${runner}\n${glue}`, prelude }),
    (error) => {
      engine = null;
      throw error;
    });
  return engine;
}

/**
 * Runs it and answers how it ended: { result, clock }, with result "finished",
 * "stillRunning", "crashed", "stopped" (by signal), "timedOut" or "loadFailed".
 *   line     hears each printed line, { kind, text }
 *   onStart  the script is on its way
 */
export async function runScript(source, { signal, line, onStart }) {
  // Stop was pressed while this file was still on its way.
  if (signal.aborted) return { result: "stopped" };
  // Never allow-same-origin: without it the frame has no cookies, no storage and no way into this page.
  const frame = el("iframe", {
    class: "polytoria-sandbox-frame", sandbox: "allow-scripts", src: SANDBOX_PAGE, referrerpolicy: "no-referrer", "aria-hidden": "true", tabindex: "-1",
  });
  let timer;
  let hear;
  let stopped;
  const ended = new Promise((resolve, reject) => {
    const endAfter = (result) => {
      clearTimeout(timer);
      timer = setTimeout(resolve, LONGEST_MS, { result });
    };
    stopped = () => resolve({ result: "stopped" });
    signal.addEventListener("abort", stopped);
    loadEngine().then(({ code, prelude }) => {
      if (signal.aborted) return;
      hear = (event) => {
        const message = frameMessage(event, frame.contentWindow);
        if (message?.type === "ready" && event.ports[0]) {
          // The frame has no origin to address, so the work goes over the pipe it sent along.
          event.ports[0].postMessage({ type: "run", code, job: { ...JOB, prelude, source } });
          endAfter("timedOut");
          onStart();
        } else if (message?.type === "line") line(message);
        else if (message?.type === "done") resolve(message);
      };
      window.addEventListener("message", hear);
      endAfter("loadFailed");
      document.body.append(frame);
    }).catch(reject);
  });
  try {
    return await ended;
  } finally {
    clearTimeout(timer);
    window.removeEventListener("message", hear);
    signal.removeEventListener("abort", stopped);
    frame.remove();
  }
}
