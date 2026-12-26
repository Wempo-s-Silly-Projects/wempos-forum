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

// Migration-drift guard: Accounts shares the forum's database and reads or
// writes some forum columns. A forum migration that renames, drops or
// re-types one of them breaks Accounts sign-in in production while every
// forum test stays green. These tests fail first.
//
// EXPECTED is the explicit list. The first test keeps it honest against
// Accounts' source; the second checks the forum's migrated schema still
// matches it. A deliberate change means: update EXPECTED here AND ship the
// matching Accounts change.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { accountsForumColumns, columnSets, driftReport, liveSchema } from "./accounts-columns.mjs";
import { missingRepos } from "./bindings.mjs";
import { bootLab } from "./boot.mjs";

const absent = missingRepos();
const SKIP_ALL = absent.length ? `sibling repos not checked out: ${absent.join(", ")}` : false;

export const EXPECTED = Object.freeze({
  "bans.expires_at": "INTEGER|notnull=0|pk=0|default=null",
  "bans.revoked_at": "INTEGER|notnull=0|pk=0|default=null",
  "bans.user_id": "INTEGER|notnull=1|pk=0|default=null",
  "users.auth_epoch": "INTEGER|notnull=1|pk=0|default=0",
  "users.created_at": "INTEGER|notnull=1|pk=0|default=null",
  "users.id": "INTEGER|notnull=0|pk=1|default=null",
  "users.role": "TEXT|notnull=1|pk=0|default='member'",
  "users.totp_enabled": "INTEGER|notnull=1|pk=0|default=0",
  "users.totp_secret": "TEXT|notnull=0|pk=0|default=null",
  "users.username": "TEXT|notnull=1|pk=0|default=null",
  "users.username_key": "TEXT|notnull=1|pk=0|default=null",
});

const roleCheck = (createSql) => {
  const m = /\brole\s+TEXT[^,]*?CHECK\s*\(\s*role\s+IN\s*\(([^)]*)\)/i.exec(createSql);
  return m ? m[1].split(",").map((v) => v.trim().replace(/^'|'$/g, "")).sort() : null;
};
const accountsStoredRoles = (accountsRoot) => {
  const text = readFileSync(join(accountsRoot, "api", "core", "roles.mjs"), "utf8");
  const m = /PUBLIC_ROLE_BY_STORED\s*=\s*\{([^}]*)\}/.exec(text);
  return m ? [...m[1].matchAll(/([a-z_]+)\s*:/g)].map((x) => x[1]).sort() : null;
};

let lab;
let db;

describe("sign-in lab: forum migrations vs the columns accounts uses", { skip: SKIP_ALL }, () => {
  before(async () => {
    lab = await bootLab();
    db = await lab.d1("shared");
  });
  after(async () => { await lab?.dispose(); });

  test("the column list matches what the accounts code actually touches", async () => {
    const derived = accountsForumColumns(lab.state.roots.accounts, columnSets(await liveSchema(db)));
    assert.deepEqual(derived, Object.keys(EXPECTED).sort(),
      "accounts' SQL touches a different set of forum columns than EXPECTED lists; update EXPECTED");
  });

  test("after every forum migration, each column accounts uses has the shape it expects", async () => {
    assert.deepEqual(driftReport(await liveSchema(db), EXPECTED), []);
  });

  test("users.role still allows exactly the stored roles accounts maps", async () => {
    const row = await db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").first();
    const wanted = accountsStoredRoles(lab.state.roots.accounts);
    assert.ok(wanted, "could not read PUBLIC_ROLE_BY_STORED from accounts api/core/roles.mjs");
    assert.deepEqual(roleCheck(row.sql), wanted);
  });

  // Runs last: it changes the lab's database on purpose.
  test("the guard fails when a migration renames or re-types such a column", async () => {
    await db.batch([
      db.prepare("ALTER TABLE users RENAME COLUMN totp_secret TO totp_seed"),
      db.prepare("ALTER TABLE bans ADD COLUMN lab_probe INTEGER"),
    ]);
    const report = driftReport(await liveSchema(db), EXPECTED);
    assert.deepEqual(report, ["users.totp_secret: gone (expected TEXT|notnull=0|pk=0|default=null)"]);
    const reshaped = driftReport(await liveSchema(db), { ...EXPECTED, "users.role": "INTEGER|notnull=1|pk=0|default=0" });
    assert.ok(reshaped.some((line) => line.startsWith("users.role: TEXT")), reshaped.join("\n"));
  });
});
