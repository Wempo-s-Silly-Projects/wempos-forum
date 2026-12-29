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

// Appended after polyrunner.classic.js inside the sandbox's blob worker.
// Runs one script and streams its output lines back as plain text.
async function runJob(event) {
  const { prelude, source, path, maxSeconds, timeoutSec, maxLines } = event.data || {};
  if (typeof prelude !== "string" || typeof source !== "string") return;
  let count = 0;
  let bytes = 0;
  let cut = false;
  const mod = await createPolyRunner({ print() {}, printErr() {} });
  mod.onOut = (kind, text) => {
    if (cut) return;
    bytes += String(text).length + 16;
    if (count++ >= maxLines || bytes > 200000) {
      cut = true;
      postMessage({ type: "line", kind: "error", text: "not supported in the forum preview yet: more output than the preview shows" });
      return;
    }
    postMessage({ type: "line", kind: ["print", "warn", "error", "note"][kind] || "note", text: String(text).slice(0, 20000) });
  };
  const withStr = (s, fn) => {
    const n = mod.lengthBytesUTF8(s) + 1;
    const p = mod._malloc(n);
    mod.stringToUTF8(s, p, n);
    try { return fn(p, n - 1); } finally { mod._free(p); }
  };
  mod._pt_set_timeout(timeoutSec);
  mod._pt_set_budget(2500);
  if (withStr(prelude, (p, n) => mod._pt_init(p, n)) !== 0) {
    postMessage({ type: "done", exitReason: "crash" });
    return;
  }
  withStr(path, (pp) => withStr(source, (sp, sn) => mod._pt_run(pp, sp, sn)));
  // run the virtual clock in slices so a long run can still be stopped
  let t = 0;
  let pending = 1;
  while (pending && t < maxSeconds) {
    t = Math.min(maxSeconds, t + 0.5);
    pending = mod._pt_step(t);
    await new Promise((r) => setTimeout(r, 0));
  }
  postMessage({ type: "done", exitReason: pending ? "still running when the preview stopped" : "done", clock: mod._pt_clock() });
}

// A broken engine throws in here, where the page's worker.onerror can't hear it.
self.onmessage = (event) => {
  // Only the page that made this worker can write to it, and what it sends has no origin.
  if (event.origin !== "") return;
  runJob(event).catch(() => postMessage({ type: "done", exitReason: "crash" }));
};
