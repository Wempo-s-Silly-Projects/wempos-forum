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
import { references } from "./sql-parse.js";
import { isFreshTable } from "./sql-schema.js";

export function ruling(level, rule, detail, schema) {
  return { level, rule, detail, schema };
}

export function referenceWarning(tokens, schema, self) {
  const stuck = references(tokens).filter(({ table, letsGo }) => !letsGo && table !== self && !isFreshTable(schema, table));
  if (!stuck.length) return null;
  const names = [...new Set(stuck.map(({ table }) => table))].join(", ");
  return `points at ${names} without ON DELETE CASCADE or SET NULL; once new code adds rows here, old code can't delete the ones they point at`;
}
