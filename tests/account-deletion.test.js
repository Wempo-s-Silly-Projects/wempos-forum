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

// Deleting an account, for a member who left a trace in every table there is.
// The tables come from the database itself, so a new one is checked as well.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accountDeletionStatements } from "../api/core/account-deletion.js";
import { NOW, OWNER, forum } from "./helpers/forum.js";

// A number nothing else in the database has, so finding it means finding the member.
const FIRST_MEMBER = 900_000_001;
const FIRST_FILLER = 5_000_000;

// Columns that mean a member without the database knowing it.
const MEMBER_COLUMNS = Object.freeze({
  appeals: ["user_id", "decided_by"],
  automod_actions: ["actor"],
  instance_modules: ["updated_by"],
  kid_limit_log: ["changed_by"],
  known_ips: ["user_id"],
  mod_holds: ["released_by"],
  parental_consents: ["user_id"],
  post_archive: ["author_id"],
  posts: ["suggestion_decided_by"],
});

// What stays on purpose, as a bare number that leads to nobody (the forum never
// gives a member's number out twice): which staff member decided something, the
// empty marker of a deleted post, a parent's consent until its clock runs out, and
// the list of ready-made pages to take away, which is emptied after a day.
const STAYS = Object.freeze([
  "appeals.decided_by", "automod_actions.actor", "instance_modules.updated_by", "kid_limit_log.changed_by", "mod_holds.released_by", "page_changes.ref",
  "parental_consents.user_id", "post_archive.author_id", "posts.suggestion_decided_by",
]);

// Old versions only exist for a real post.
const POST = 10;
const REAL = Object.freeze({ "post_edits.post_id": POST });

function schemaOf(run) {
  return run("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name").map(({ name }) => ({
    name,
    columns: run(`SELECT name, type, "notnull" AS required, dflt_value AS preset, pk FROM pragma_table_info('${name}')`),
    toUsers: run(`SELECT "from" AS name FROM pragma_foreign_key_list('${name}') WHERE "table" = 'users'`).map((key) => key.name),
  }));
}

/** One row with the member in one column, and something unique in the others that can't stay empty. */
function leaveTrace(run, { name, columns }, column, memberId, filler) {
  const needed = columns.filter((one) => one.name !== column && (one.required || one.pk) && one.preset === null);
  const values = needed.map((one) => REAL[`${name}.${one.name}`] ?? (/INT|REAL/i.test(one.type) ? filler() : `filler-${filler()}`));
  const names = [column, ...needed.map((one) => one.name)];
  run(`INSERT INTO ${name} (${names.map((one) => `"${one}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, memberId, ...values);
}

test("account delete: works whatever table the member is in, and leaves the number nowhere it shouldn't", async () => {
  const { env, run, post } = await forum();
  post(POST, OWNER);
  const schema = schemaOf(run);
  let used = FIRST_FILLER;
  const filler = () => (used += 1);
  const members = schema.flatMap((table) => [...table.toUsers, ...(MEMBER_COLUMNS[table.name] ?? [])].map((column) => ({ table, column })))
    .map((one, index) => ({ ...one, id: FIRST_MEMBER + index, where: `${one.table.name}.${one.column}` }));

  // Only the member matters here, so the rows needn't make sense otherwise.
  run("PRAGMA foreign_keys = OFF");
  run("PRAGMA ignore_check_constraints = ON");
  for (const { table, column, id } of members) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', ?)", id, `member${id}`, `member${id}`, NOW);
    leaveTrace(run, table, column, id, filler);
  }
  run("PRAGMA ignore_check_constraints = OFF");
  run("PRAGMA foreign_keys = ON");

  const failed = [];
  for (const { id, where } of members) {
    try {
      await env.FORUM_DB.batch(accountDeletionStatements(env.FORUM_DB, id, { at: NOW, archive: { reason: "account-delete", byId: OWNER } }));
    } catch (error) {
      failed.push(`${where}: ${error.message}`);
    }
  }
  assert.deepEqual(failed, []);

  const last = FIRST_MEMBER + members.length - 1;
  const left = schema.flatMap(({ name, columns }) => columns.filter((column) => !STAYS.includes(`${name}.${column.name}`)).flatMap((column) =>
    run(`SELECT CAST("${column.name}" AS INTEGER) AS id FROM ${name} WHERE CAST("${column.name}" AS INTEGER) BETWEEN ? AND ?`, FIRST_MEMBER, last)
      .map(({ id }) => `${name}.${column.name} (from ${members[id - FIRST_MEMBER].where})`)));
  assert.deepEqual(left, []);
});
