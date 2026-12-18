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

// Types for public/js/vendor/colord.mjs (colord, third-party, never edited):
// only the surface profile-colours.ts uses.

export type AnyColor = string | Readonly<Record<string, number>>;

export declare class Colord {
  constructor(input: AnyColor | Colord);
  toHex(): string;
  luminance(): number;
  darken(amount?: number): Colord;
  lighten(amount?: number): Colord;
  /** Added by the a11y plugin (colord-a11y.mjs) once extend() has run. */
  contrast(color?: AnyColor | Colord): number;
  /** Added by the a11y plugin (colord-a11y.mjs) once extend() has run. */
  isReadable(color?: AnyColor | Colord, options?: { level?: "AA" | "AAA"; size?: "normal" | "large" }): boolean;
}

export type Plugin = (colordClass: typeof Colord, parsers: unknown) => void;

export declare function colord(input: AnyColor | Colord): Colord;
export declare function extend(plugins: Plugin[]): void;
export declare function getFormat(input: unknown): string | undefined;
export declare function random(): Colord;
