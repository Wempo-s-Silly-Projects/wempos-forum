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

// The Polytoria script preview's runner (loaded only after a reader presses
// Run under a ```polytoria block; polytoria-panel.ts). The script runs in a
// throwaway iframe with sandbox="allow-scripts" pointing at the sealed page
// (public/polytoria-sandbox.html, its own policy in api/core/http.ts), and
// inside that page in a blob worker running the WebAssembly engine. This page
// fetches the engine once and hands it over by postMessage; the sealed page
// can fetch nothing itself. Only messages whose source is that exact frame
// are read, and every field is narrowed before it reaches the caller, which
// paints with textContent. Stop and the hard timeout both discard the frame,
// which kills the worker however busy it is.
import { api } from "./api.ts";

// Mirrors constants.ts (pinned equal by tests/polytoria-preview.test.ts).
export const POLYTORIA_SANDBOX_PATH = "/polytoria-sandbox";
export const POLYTORIA_RUNTIME_FILES = Object.freeze(["/polytoria/runner.js", "/polytoria/worker-glue.js", "/polytoria/prelude.luau"]);
export const POLYTORIA_HARD_KILL_MS = 8000;
// The engine's own marker for a feature the preview can't check honestly yet.
export const POLYTORIA_UNSUPPORTED_MARK = "not supported in the forum preview yet"; // i18n-ignore
const MAX_LINE_CHARS = 20000;
const RUN_JOB = Object.freeze({ path: "ScriptService.Script", maxSeconds: 30, timeoutSec: 20, maxLines: 2000 });
const LINE_KINDS = new Set(["print", "warn", "error", "note"]);
const FINISHED_REASON = "done";
const CRASH_REASON = "crash";

export type PreviewLineKind = "print" | "warn" | "error" | "note" | "unsupported";
export interface PreviewLine { kind: PreviewLineKind; text: string }
export type FrameMessage =
  | { type: "ready" }
  | { type: "line"; line: PreviewLine }
  | { type: "done"; reason: "finished" | "still-running" | "crashed"; clock: number };
export type PreviewResult =
  | { kind: "finished" | "still-running"; clock: number }
  | { kind: "crashed" | "stopped" | "timed-out" | "load-failed" };
export interface PreviewHandlers {
  line(line: PreviewLine): void;
  finish(result: PreviewResult): void;
}
export interface PreviewRun { stop(): void }
interface Engine { workerCode: string; prelude: string }

const field = (data: object, key: string): unknown => Reflect.get(data, key);

// One message from the sealed frame, narrowed; null for anything else
// (another window, another frame, a malformed payload).
export function readFrameMessage(event: { source: unknown; data: unknown }, frameWindow: unknown): FrameMessage | null {
  if (!frameWindow || event.source !== frameWindow) return null;
  const data = event.data;
  if (!data || typeof data !== "object") return null;
  const type = field(data, "type");
  if (type === "ready") return { type: "ready" };
  if (type === "line") {
    const said = field(data, "text");
    const printed = String(said ?? "").slice(0, MAX_LINE_CHARS);
    const raw = String(field(data, "kind") ?? "");
    const kind: PreviewLineKind = printed.includes(POLYTORIA_UNSUPPORTED_MARK)
      ? "unsupported"
      : LINE_KINDS.has(raw) ? raw as PreviewLineKind : "note";
    return { type: "line", line: { kind, text: printed } };
  }
  if (type === "done") {
    const exit = String(field(data, "exitReason") ?? "");
    const clock = Number(field(data, "clock"));
    const reason = exit === FINISHED_REASON ? "finished" : exit === CRASH_REASON ? "crashed" : "still-running";
    return { type: "done", reason, clock: Number.isFinite(clock) && clock >= 0 ? clock : 0 };
  }
  return null;
}

const fetchText = (path: string): Promise<string> => api(path, { as: "blob" }).then((blob) => blob.text());

let engine: Promise<Engine> | null = null;

// The engine (runner + glue) and the prelude, fetched once per page. A
// failed load is forgotten so the next press can try again.
export function loadEngine(read: (path: string) => Promise<string> = fetchText): Promise<Engine> {
  if (!engine) {
    const [runner = "", glue = "", prelude = ""] = POLYTORIA_RUNTIME_FILES;
    engine = Promise.all([read(runner), read(glue), read(prelude)])
      .then(([runnerCode, glueCode, preludeCode]) => ({ workerCode: runnerCode + "\n" + glueCode, prelude: preludeCode }));
    engine.catch(() => {
      engine = null;
    });
  }
  return engine;
}

function createSandboxFrame(document: Document): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  // allow-scripts only: never allow-same-origin, so the frame is an opaque
  // origin with no cookies, storage or reach into this page.
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.tabIndex = -1;
  frame.className = "polytoria-sandbox-frame";
  frame.src = POLYTORIA_SANDBOX_PATH;
  return frame;
}

// Runs one script. The handlers hear each output line and exactly one
// finish(); the returned stop() ends the run early.
export function runPolytoriaPreview(
  document: Document, source: string, handlers: PreviewHandlers,
  options: { load?: () => Promise<Engine>; hardKillMs?: number } = {},
): PreviewRun {
  const view = document.defaultView;
  let frame: HTMLIFrameElement | null = null;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  let job: Engine | null = null;
  const end = (result: PreviewResult): void => {
    if (over) return;
    over = true;
    clearTimeout(killTimer);
    view?.removeEventListener("message", onMessage);
    frame?.remove();
    frame = null;
    handlers.finish(result);
  };
  function onMessage(event: MessageEvent): void {
    const message = readFrameMessage(event, frame?.contentWindow);
    if (!message || over) return;
    const port = event.ports[0];
    if (message.type === "ready" && job && port) {
      // The frame's origin is opaque, so no targetOrigin could name it: the
      // job goes over the private port that came with its "ready".
      port.postMessage({
        type: "run", code: job.workerCode, job: { ...RUN_JOB, prelude: job.prelude, source },
      });
      killTimer = setTimeout(() => end({ kind: "timed-out" }), options.hardKillMs ?? POLYTORIA_HARD_KILL_MS);
    } else if (message.type === "line") {
      handlers.line(message.line);
    } else if (message.type === "done") {
      end(message.reason === "crashed" ? { kind: "crashed" } : { kind: message.reason, clock: message.clock });
    }
  }
  (options.load ?? loadEngine)().then((loaded) => {
    if (over || !view) return;
    job = loaded;
    view.addEventListener("message", onMessage);
    frame = createSandboxFrame(document);
    document.body.append(frame);
  }, () => end({ kind: "load-failed" }));
  return { stop: () => end({ kind: "stopped" }) };
}
