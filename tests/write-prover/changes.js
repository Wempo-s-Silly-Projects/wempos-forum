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

// Reads SQLite's changeset format (https://www.sqlite.org/session/sqlite3changeset_changes.html,
// the "Changeset Format" part of sqlite3session.h, read 2026-12-26): which rows
// of which table were added, changed or removed.
const OPS = Object.freeze({ 18: "added", 23: "changed", 9: "removed" });
const [NOT_THERE, INTEGER, FLOAT, TEXT, BLOB, NULL] = [0, 1, 2, 3, 4, 5];

function reader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const byte = () => bytes[at++];
  const varint = () => {
    let value = 0;
    for (;;) {
      const next = byte();
      value = value * 128 + (next & 127);
      if (next < 128) return value;
    }
  };
  const slice = (length) => bytes.subarray(at, at += length);
  const value = () => {
    const type = byte();
    if (type === NOT_THERE) return undefined;
    if (type === NULL) return null;
    if (type === TEXT) return new TextDecoder().decode(slice(varint()));
    if (type === BLOB) return slice(varint());
    at += 8;
    if (type === INTEGER) return Number(view.getBigInt64(at - 8));
    if (type === FLOAT) return view.getFloat64(at - 8);
    throw new Error(`changeset: unknown type ${type}`);
  };
  const name = () => {
    const end = bytes.indexOf(0, at);
    const text = new TextDecoder().decode(bytes.subarray(at, end));
    at = end + 1;
    return text;
  };
  return { byte, varint, slice, value, name, isDone: () => at >= bytes.length };
}

/** [{ table, key, op, before, after }]: `key` names the row; before and after are its values by column number. */
export function readChanges(changeset) {
  const read = reader(changeset);
  const changes = [];
  let table = null;
  let columns = 0;
  let isKey = [];
  while (!read.isDone()) {
    const mark = read.byte();
    if (mark === 0x54) { // "T": the next changes are in this table
      columns = read.varint();
      isKey = [...read.slice(columns)];
      table = read.name();
      continue;
    }
    const op = OPS[mark];
    if (!op) throw new Error(`changeset: unknown mark ${mark}`);
    read.byte(); // whether a trigger or a cascade did it
    const row = () => Array.from({ length: columns }, () => read.value());
    const before = op === "added" ? null : row();
    const after = op === "removed" ? null : row();
    const key = `${table} ${(before ?? after).filter((_, column) => isKey[column]).join(" ")}`;
    changes.push({ table, key, op, before, after });
  }
  return changes;
}
