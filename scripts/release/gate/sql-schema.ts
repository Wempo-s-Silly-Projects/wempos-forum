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

export interface Column {
  readonly fresh: boolean;
  // Old code, which doesn't know the column, leaves NULL in it.
  readonly leftNull: boolean;
}

export interface TableInfo {
  readonly fresh: boolean;
  readonly columns: ReadonlyMap<string, Column>;
}

export interface Part {
  readonly fresh: boolean;
}

export interface Schema {
  readonly tables: ReadonlyMap<string, TableInfo>;
  readonly indexes: ReadonlyMap<string, Part>;
  readonly triggers: ReadonlyMap<string, Part>;
  readonly views: ReadonlyMap<string, Part>;
}

export type PartKind = "indexes" | "triggers" | "views";

export const EMPTY_SCHEMA: Schema = { tables: new Map(), indexes: new Map(), triggers: new Map(), views: new Map() };

// Everything there is belongs to what's already shipped.
export function asShipped(schema: Schema): Schema {
  const old = <T extends Part>(parts: ReadonlyMap<string, T>): ReadonlyMap<string, T> =>
    new Map([...parts].map(([name, part]) => [name, { ...part, fresh: false }]));
  const tables = new Map([...schema.tables].map(([name]) => [name, { fresh: false, columns: new Map<string, Column>() }]));
  return { tables, indexes: old(schema.indexes), triggers: old(schema.triggers), views: old(schema.views) };
}

// A table nobody created here (another app's, or SQLite's own) counts as old.
export function isFreshTable(schema: Schema, table: string): boolean {
  return schema.tables.get(table)?.fresh ?? false;
}

export function column(schema: Schema, table: string, name: string): Column | undefined {
  return schema.tables.get(table)?.columns.get(name);
}

export function isFreshColumn(schema: Schema, table: string, name: string): boolean {
  return isFreshTable(schema, table) || (column(schema, table, name)?.fresh ?? false);
}

// Old names stay on record after a drop, so putting something else in their
// place is seen as a replacement and not as something new.
export function withTable(schema: Schema, name: string): Schema {
  if (schema.tables.has(name)) return schema;
  return { ...schema, tables: new Map([...schema.tables, [name, { fresh: true, columns: new Map() }]]) };
}

export function withOldTable(schema: Schema, name: string): Schema {
  return { ...schema, tables: new Map([...schema.tables, [name, { fresh: false, columns: new Map() }]]) };
}

export function withoutTable(schema: Schema, name: string): Schema {
  if (!isFreshTable(schema, name)) return schema;
  return { ...schema, tables: new Map([...schema.tables].filter(([table]) => table !== name)) };
}

export function withColumn(schema: Schema, table: string, name: string, info: Column): Schema {
  const known = schema.tables.get(table) ?? { fresh: false, columns: new Map<string, Column>() };
  const columns = new Map([...known.columns, [name, info]]);
  return { ...schema, tables: new Map([...schema.tables, [table, { ...known, columns }]]) };
}

export function withPart(schema: Schema, kind: PartKind, name: string): Schema {
  return { ...schema, [kind]: new Map([...schema[kind], [name, { fresh: true }]]) };
}

export function withoutPart(schema: Schema, kind: PartKind, name: string): Schema {
  return { ...schema, [kind]: new Map([...schema[kind]].filter(([part]) => part !== name)) };
}
