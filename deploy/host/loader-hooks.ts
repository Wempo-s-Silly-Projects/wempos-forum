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

// Module hooks so Node can load the two file kinds Wrangler bundles for the
// Worker: *.wasm (default export = a compiled WebAssembly.Module, like
// Wrangler's CompiledWasm rule) and *.yaml (default export = the text, like
// the [[rules]] type = "Text" entry in wrangler.toml). Registered by
// start.ts before the worker is imported.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

interface LoadContext { readonly format?: string | null }
interface LoadResult { format: string; source?: string | Uint8Array; shortCircuit?: boolean }
type NextLoad = (url: string, context: LoadContext) => Promise<LoadResult>;

export async function load(url: string, context: LoadContext, nextLoad: NextLoad): Promise<LoadResult> {
  if (url.startsWith("file:") && url.endsWith(".wasm")) {
    const path = fileURLToPath(url);
    const source = `import { readFileSync } from "node:fs";\n`
      + `export default new WebAssembly.Module(readFileSync(${JSON.stringify(path)}));\n`;
    return { format: "module", source, shortCircuit: true };
  }
  if (url.startsWith("file:") && (url.endsWith(".yaml") || url.endsWith(".yml"))) {
    const text = await readFile(fileURLToPath(url), "utf8");
    return { format: "module", source: `export default ${JSON.stringify(text)};\n`, shortCircuit: true };
  }
  return nextLoad(url, context);
}
