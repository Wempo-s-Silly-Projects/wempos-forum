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

// Other people's libraries. They come from jsDelivr at one exact version,
// and the browser refuses a file that changed. The import map in index.html
// is the list: which file, where from, and its hash. A module is imported by
// its /js/vendor/ address and the map does the rest; the older kind of script
// and the stylesheets go through here. docs/vendor-libraries.md has the
// licences.

const PATH = "/js/vendor/";
const CDN = "https://cdn.jsdelivr.net/npm/";

// The import map only takes scripts.
const STYLESHEETS = Object.freeze({
  "coloris.min.css": ["@melloware/coloris@0.26.0/dist/coloris.min.css", "sha384-DY3umZptOgjUNshBFbvu1+3RVFPoD1/CgGcc1yyJ77/aFOJ7jtN4BORnz/D/xF0n"],
  "driver.css": ["driver.js@1.14.0/dist/driver.css", "sha384-BJfO5/tOobs3YQKlK7AV19ilZxd21Hf8EaBcHREEzsJqlntNPqPWP27BSUqHQ45G"],
  "katex/katex.min.css": ["katex@0.19.1/dist/katex.min.css", "sha384-WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG"],
  "plyr.css": ["plyr@3.8.5/dist/plyr.css", "sha384-p0YVfjKTNwLVaOGiWwKhfEDyw4UgjInvxOpaqAyiSXGO4isZ8rwBkISLMxXR6ji/"],
});

/** Every library that comes from jsDelivr, read from the page's own text: address here -> { url, integrity }. */
export function vendorPins(html) {
  const { imports, integrity } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  return new Map([...Object.entries(imports).map(([path, url]) => [path, { url, integrity: integrity[url] }]),
    ...Object.entries(STYLESHEETS).map(([name, [file, hash]]) => [PATH + name, { url: CDN + file, integrity: hash }])]);
}

let importMap = null;

/** { url, integrity } of a library file; one of our own copies has no integrity. */
export function vendorFile(name) {
  if (Object.hasOwn(STYLESHEETS, name)) return { url: CDN + STYLESHEETS[name][0], integrity: STYLESHEETS[name][1] };
  importMap ??= JSON.parse(document.querySelector('script[type="importmap"]').textContent);
  const url = importMap.imports[PATH + name];
  return url ? { url, integrity: importMap.integrity[url] } : { url: PATH + name, integrity: null };
}

const loads = new Map();

function load(tag, attribute, name) {
  const { url, integrity } = vendorFile(name);
  const node = document.createElement(tag);
  if (tag === "link") node.rel = "stylesheet";
  if (integrity) {
    node.crossOrigin = "anonymous";
    node.integrity = integrity;
  }
  node[attribute] = url;
  return new Promise((resolve, reject) => {
    node.addEventListener("load", () => resolve(), { once: true });
    node.addEventListener("error", () => reject(new Error(`could not load ${name}`)), { once: true });
    document.head.append(node);
  });
}

// Each file once per page, also when it failed: whoever wanted it goes without.
const once = (tag, attribute, name) => {
  if (!loads.has(name)) loads.set(name, load(tag, attribute, name));
  return loads.get(name);
};

/** Loads scripts one after the other, then answers what they left on window as `global`. */
export async function vendorScript(global, ...names) {
  for (const name of names) await once("script", "src", name);
  if (!globalThis[global]) throw new Error(`${names.at(-1)} left no ${global}`);
  return globalThis[global];
}

export const vendorStylesheet = (name) => once("link", "href", name);
