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

// Types for public/js/vendor/fuzzysort.min.js (fuzzysort 4.0.2, MIT,
// third-party, never edited): only the go() surface mention-picker.ts uses.

export interface Options {
  key?: string;
  threshold?: number;
  limit?: number;
  all?: boolean;
}

export interface KeyResult<T> {
  readonly obj: T;
  readonly score: number;
  readonly target: string;
}

export interface KeyResults<T> extends ReadonlyArray<KeyResult<T>> {
  readonly total: number;
}

declare const fuzzysort: {
  go<T>(search: string, targets: readonly T[], options?: Options): KeyResults<T>;
};

export default fuzzysort;
