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

// Types for the Anubis build outputs that api/core/anubis.ts imports.
// scripts/build-anubis.mjs writes anubis/build/ (git-ignored), and wrangler
// bundles .wasm as a compiled module and .yaml as text (wrangler.toml rules).

declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}

declare module "*.yaml" {
  const text: string;
  export default text;
}

// Go's wasm_exec.js: imported for its side effect (it installs globalThis.Go
// and the fs shim). anubis.ts types those globals where it reads them.
declare module "*/wasm_exec.js";
