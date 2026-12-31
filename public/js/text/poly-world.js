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

// Opens a Polytoria world inside its card (poly-world-card.js). Whoever made
// the file may mean harm: it's read in a worker that gets stopped after ten
// seconds, the reader (public/polytoria/world/poly-format.js) caps its size and
// depth, and its words only reach the page as text.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

const READ_MS = 10_000;
const newWorker = () => new Worker("/polytoria/world/parse-worker.js", { type: "module" });

/** What went wrong in the reader. A TooBigError when the file is past one of its limits. */
const problem = (data) => Object.assign(new Error(data?.error || "unreadable"), data?.tooBig && { name: "TooBigError" });

/** The world in these bytes. A TimeoutError when reading takes too long; the worker is gone either way. */
export function readWorld(bytes, { makeWorker = newWorker, limit = READ_MS } = {}) {
  return new Promise((resolve, reject) => {
    const worker = makeWorker();
    const end = (settle, answer) => {
      clearTimeout(timer);
      worker.terminate();
      settle(answer);
    };
    const timer = setTimeout(() => end(reject, new DOMException("took too long to read", "TimeoutError")), limit);
    worker.onmessage = ({ data }) => (data?.ok && data.world?.root ? end(resolve, data.world) : end(reject, problem(data)));
    worker.onerror = () => end(reject, new Error("the reader crashed"));
    worker.postMessage(bytes, [bytes]);
  });
}

const countObjects = ({ children }) => children.reduce((sum, child) => sum + countObjects(child), 1);

/** Lets go of the graphics card once the page has moved on: a browser only has room for a few views. */
function closeWhenGone(view, viewer) {
  const watcher = new MutationObserver(() => {
    if (view.isConnected) return;
    watcher.disconnect();
    viewer.dispose();
  });
  watcher.observe(document.body, { childList: true, subtree: true });
}

export async function openWorld(stage, url) {
  const [file, three, { createViewer }, { createExplorer }] = await Promise.all([
    api(url, { as: "blob" }), import("/js/vendor/three/three.module.js"), import("/polytoria/world/viewer.js"), import("/polytoria/world/explorer.js"),
  ]);
  const world = await readWorld(await file.arrayBuffer());
  if (!stage.isConnected) return;
  const view = el("div", { class: "embed-world-view" });
  const tree = el("div", { class: "embed-world-tree", role: "group", "aria-label": t("embed.worldTree") });
  const details = el("div", { class: "embed-world-props" });
  const summary = el("p", { class: "embed-world-status", role: "status" });
  stage.replaceChildren(el("div", { class: "embed-world-layout" }, view, el("div", { class: "embed-world-side" }, tree, details)), summary);
  const viewer = createViewer(three, view, world, { onSelect: (node) => explorer.select(node) });
  const explorer = createExplorer(tree, details, world, { onSelect: (node) => viewer.select(node), standInNote: t("embed.worldStandIn") });
  summary.textContent = t("embed.worldSummary", { objects: countObjects(world.root), drawn: viewer.drawn });
  closeWhenGone(view, viewer);
}
