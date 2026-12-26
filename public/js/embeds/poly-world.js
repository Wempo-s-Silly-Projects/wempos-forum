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

// Opens a `.poly` world inside its card (poly-world-card.ts), after the
// reader asked for it. The file is hostile input: it is parsed in a module
// worker (public/polytoria/world/parse-worker.js) that is killed after
// POLY_PARSE_TIMEOUT_MS, and the parser itself caps sizes, depth and counts.
// three.js r128 comes from its pinned, SRI-checked jsDelivr copy through the
// import map (vendor-cdn.js); the viewer and explorer modules build no HTML
// from file data, only textContent.
import { api } from "../api.js";
import { t } from "../i18n.js";
import { createVendorLoader } from "./loader.js";
                                                

export const THREE_SRC = "/js/vendor/three.module.js";
export const POLY_VIEWER_SRC = "/polytoria/world/viewer.js";
export const POLY_EXPLORER_SRC = "/polytoria/world/explorer.js";
export const POLY_PARSE_WORKER_SRC = "/polytoria/world/parse-worker.js";
export const POLY_PARSE_TIMEOUT_MS = 10000;

                                                               
                                                                                   
                                                                                         
                                                  
                                                                                                                                     
                                                                                                                                                             
                       
                                                    
                                                
                                                                
                    
 

function exported   (module         , name        )    {
  const value          = module && typeof module === "object" ? Reflect.get(module, name) : undefined;
  if (typeof value !== "function") throw new Error(name);
  return value     ;
}

function isWorld(value         )                 {
  if (!value || typeof value !== "object") return false;
  const root          = Reflect.get(value, "root");
  return Boolean(root && typeof root === "object" && Array.isArray(Reflect.get(root, "children")));
}

function timeoutError()        {
  const error = new Error("timeout");
  error.name = "TimeoutError";
  return error;
}

// Parses the bytes off the page's thread; rejects on a parse error, a
// worker crash or the timeout (the worker is terminated in every case).
export function parseInWorker(
  bytes             ,
  makeWorker                    = () => new Worker(POLY_PARSE_WORKER_SRC, { type: "module" }),
  timeoutMs         = POLY_PARSE_TIMEOUT_MS,
)                 {
  return new Promise((resolve, reject) => {
    const worker = makeWorker();
    const done = ()       => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      worker.terminate();
      reject(timeoutError());
    }, timeoutMs);
    worker.onmessage = (event) => {
      done();
      const data          = event.data;
      const ok = Boolean(data && typeof data === "object" && Reflect.get(data, "ok") === true);
      const world          = ok && data && typeof data === "object" ? Reflect.get(data, "world") : null;
      if (isWorld(world)) resolve(world);
      else reject(new Error("unreadable"));
    };
    worker.onerror = () => {
      done();
      reject(new Error("crashed"));
    };
    worker.postMessage(bytes, [bytes]);
  });
}

const countNodes = (node           )         => node.children.reduce((sum, child) => sum + countNodes(child), 1);

const make = (document          , className        )                 => {
  const node = document.createElement("div");
  node.className = className;
  return node;
};

export async function openPolyWorld(
  document          , stage             , url        , loader                               = createVendorLoader(document),
)                {
  const [blob, three, viewerModule, explorerModule] = await Promise.all([
    api(url, { as: "blob" }), loader.import(THREE_SRC), loader.import(POLY_VIEWER_SRC), loader.import(POLY_EXPLORER_SRC),
  ]);
  const world = await parseInWorker(await blob.arrayBuffer());
  const createViewer = exported              (viewerModule, "createViewer");
  const createExplorer = exported                (explorerModule, "createExplorer");
  const layout = make(document, "embed-world-layout");
  const view = make(document, "embed-world-view");
  const side = make(document, "embed-world-side");
  const tree = make(document, "embed-world-tree");
  tree.setAttribute("aria-label", t("embed.worldTree"));
  const props = make(document, "embed-world-props");
  side.append(tree, props);
  const summary = document.createElement("p");
  summary.className = "embed-world-status";
  summary.setAttribute("role", "status");
  layout.append(view, side);
  stage.replaceChildren(layout, summary);
  let explorer                  = null;
  const viewer = createViewer(three, view, world, { onSelect: (node) => explorer?.select(node) });
  explorer = createExplorer(tree, props, world, { onSelect: (node) => viewer.select(node), standInNote: t("embed.worldStandIn") });
  summary.textContent = t("embed.worldSummary", { objects: countNodes(world.root), drawn: viewer.drawn });
}
