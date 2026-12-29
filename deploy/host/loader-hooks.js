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

// Lets Node import the two kinds of file Wrangler bundles for the Worker:
// *.wasm (the default export is a compiled WebAssembly.Module) and *.yaml (the
// default export is the text).
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const asModule = (source) => ({ format: "module", source, shortCircuit: true });

export function load(url, context, nextLoad) {
  if (url.startsWith("file:") && url.endsWith(".wasm")) {
    return asModule(`import { readFileSync } from "node:fs";
export default new WebAssembly.Module(readFileSync(${JSON.stringify(fileURLToPath(url))}));`);
  }
  if (url.startsWith("file:") && /\.ya?ml$/.test(url)) {
    return asModule(`export default ${JSON.stringify(readFileSync(fileURLToPath(url), "utf8"))};`);
  }
  return nextLoad(url, context);
}

registerHooks({ load });
