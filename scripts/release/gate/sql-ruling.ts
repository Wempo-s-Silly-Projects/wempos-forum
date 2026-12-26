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

// The verdict on one statement, and a risk that CREATE TABLE and ADD COLUMN
// share.
import { references } from "./sql-parse.ts";
import { isFreshTable, type Schema } from "./sql-schema.ts";
import type { Token } from "./sql-tokens.ts";

export type Level = "safe" | "warning" | "unsafe";

export interface Ruling {
  readonly level: Level;
  // Short and stable, e.g. "drop-table".
  readonly rule: string;
  readonly detail: string;
}

export interface Step extends Ruling {
  // The schema after this statement.
  readonly schema: Schema;
}

export function ruling(level: Level, rule: string, detail: string, schema: Schema): Step {
  return { level, rule, detail, schema };
}

export function referenceWarning(tokens: readonly Token[], schema: Schema, self: string): string | null {
  const stuck = references(tokens).filter(({ table, letsGo }) => !letsGo && table !== self && !isFreshTable(schema, table));
  if (!stuck.length) return null;
  const names = [...new Set(stuck.map(({ table }) => table))].join(", ");
  return `points at ${names} without ON DELETE CASCADE or SET NULL; once new code adds rows here, old code can't delete the ones they point at`;
}
