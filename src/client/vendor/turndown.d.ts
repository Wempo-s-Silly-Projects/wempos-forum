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

// Types for public/js/vendor/turndown.js (turndown 7.2.5, third-party, never
// edited): only the surface rich-paste.ts uses.

export interface TurndownOptions {
  headingStyle?: "setext" | "atx";
  codeBlockStyle?: "indented" | "fenced";
  bulletListMarker?: "-" | "+" | "*";
  emDelimiter?: "_" | "*";
  strongDelimiter?: "__" | "**";
}

export type TurndownFilter = string | string[] | ((node: HTMLElement, options: TurndownOptions) => boolean);

export interface TurndownRule {
  filter: TurndownFilter;
  replacement: (content: string, node: HTMLElement, options: TurndownOptions) => string;
}

export default class TurndownService {
  constructor(options?: TurndownOptions);
  /** Escapes Markdown characters in text; replaceable per instance. */
  escape: (text: string) => string;
  addRule(key: string, rule: TurndownRule): this;
  turndown(input: string | Node): string;
}
