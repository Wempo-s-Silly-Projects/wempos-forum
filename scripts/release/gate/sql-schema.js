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

// What the migrations have built so far, and which parts are new in this
// release. Old code can't be using anything that is new.

export const EMPTY_SCHEMA = { tables: new Map(), indexes: new Map(), triggers: new Map(), views: new Map() };

// Everything there is belongs to what's already shipped.
export function asShipped(schema) {
  const old = (parts) =>
    new Map([...parts].map(([name, part]) => [name, { ...part, fresh: false }]));
  const tables = new Map([...schema.tables].map(([name]) => [name, { fresh: false, columns: new Map() }]));
  return { tables, indexes: old(schema.indexes), triggers: old(schema.triggers), views: old(schema.views) };
}

// A table nobody created here (another app's, or SQLite's own) counts as old.
export function isFreshTable(schema, table) {
  return schema.tables.get(table)?.fresh ?? false;
}

export function column(schema, table, name) {
  return schema.tables.get(table)?.columns.get(name);
}

export function isFreshColumn(schema, table, name) {
  return isFreshTable(schema, table) || (column(schema, table, name)?.fresh ?? false);
}

// Old names stay on record after a drop, so putting something else in their
// place is seen as a replacement and not as something new.
export function withTable(schema, name) {
  if (schema.tables.has(name)) return schema;
  return { ...schema, tables: new Map([...schema.tables, [name, { fresh: true, columns: new Map() }]]) };
}

export function withOldTable(schema, name) {
  return { ...schema, tables: new Map([...schema.tables, [name, { fresh: false, columns: new Map() }]]) };
}

export function withoutTable(schema, name) {
  if (!isFreshTable(schema, name)) return schema;
  return { ...schema, tables: new Map([...schema.tables].filter(([table]) => table !== name)) };
}

export function withColumn(schema, table, name, info) {
  const known = schema.tables.get(table) ?? { fresh: false, columns: new Map() };
  const columns = new Map([...known.columns, [name, info]]);
  return { ...schema, tables: new Map([...schema.tables, [table, { ...known, columns }]]) };
}

export function withPart(schema, kind, name) {
  return { ...schema, [kind]: new Map([...schema[kind], [name, { fresh: true }]]) };
}

export function withoutPart(schema, kind, name) {
  return { ...schema, [kind]: new Map([...schema[kind]].filter(([part]) => part !== name)) };
}
