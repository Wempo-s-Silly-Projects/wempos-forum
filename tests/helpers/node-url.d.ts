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

// Tests read repo files with fs.readFileSync(new URL("../x", import.meta.url)).
// Node's fs accepts any WHATWG URL, but this program also loads the Workers
// types, whose global URL is a different declaration from node's url.URL, so
// the fs overloads reject it. At runtime the two are the same class; these
// overloads accept the global one for the calls the tests make.
export {};

declare module "fs" {
  export function readFileSync(path: URL, options: BufferEncoding | { encoding: BufferEncoding; flag?: string }): string;
  export function readFileSync(path: URL): Buffer;
  export function existsSync(path: URL): boolean;
  export function statSync(path: URL): Stats;
  export function readdirSync(path: URL, options?: BufferEncoding | { encoding?: BufferEncoding; withFileTypes?: false; recursive?: boolean }): string[];
  export function readdirSync(path: URL, options: { withFileTypes: true; recursive?: boolean }): Dirent[];
  export function copyFileSync(src: URL, dest: URL | string, mode?: number): void;
}

declare module "fs/promises" {
  export function readFile(path: URL, options: BufferEncoding | { encoding: BufferEncoding }): Promise<string>;
}
