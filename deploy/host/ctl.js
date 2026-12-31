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

// What the owner's `forumctl` runs for anything that needs the database or the
// keys. Nothing here prints a secret, except `setup-key`, which is asked for by
// name. The forum has to be stopped for `restore` and `import-d1`.
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { OwnerError, headline, makeBackup, restoreBackup, tableFingerprints, verifyBackup } from "./backup.js";
import { loadConfig, parseEnvFile, readEnvFile, textIfThere } from "./config.js";
import { applyMigrations } from "./migrate.js";
import { SqliteD1 } from "./sqlite-d1.js";

const APP = resolve(process.env.FORUM_APP || join(import.meta.dirname, "..", ".."));
const DATA = loadConfig(APP).dataDir;
const SECRETS = join(DATA, "secrets.env");
const SCRATCH = process.env.FORUM_SCRATCH || DATA;

const SECRET_MAKERS = Object.freeze({
  PASSWORD_PEPPER: () => randomBytes(32).toString("hex"),
  ANUBIS_SECRET: () => randomBytes(32).toString("hex"),
  SETUP_SECRET: () => randomBytes(24).toString("base64url"),
  RELAY_TOKEN: () => randomBytes(32).toString("hex"),
});
const SECRETS_INTRO = `# Made by the installer. Keep this file private, and keep it in your backups:
# without PASSWORD_PEPPER nobody can sign in with a password.
`;

const say = (line) => process.stdout.write(line + "\n");

function initSecrets() {
  mkdirSync(DATA, { recursive: true });
  const current = textIfThere(SECRETS);
  const known = parseEnvFile(current ?? "");
  const missing = Object.keys(SECRET_MAKERS).filter((key) => !known[key]);
  if (missing.length) {
    const start = current === null ? SECRETS_INTRO : current.replace(/\n*$/, "\n");
    // Whole or not at all: half a file of keys would lock everybody out.
    const temporary = `${SECRETS}.${process.pid}.tmp`;
    writeFileSync(temporary, start + missing.map((key) => `${key}=${SECRET_MAKERS[key]()}\n`).join(""), { mode: 0o600, flag: "wx" });
    renameSync(temporary, SECRETS);
  }
  chmodSync(SECRETS, 0o600);
  say(missing.length ? `made ${missing.join(", ")} in ${SECRETS}` : `secrets already there (${SECRETS})`);
}

function appVersion() {
  const { version = "" } = JSON.parse(textIfThere(join(APP, "package.json")) ?? "{}");
  const commit = (textIfThere(join(APP, "COMMIT")) ?? "").trim().slice(0, 12);
  return commit ? `${version}@${commit}` : version;
}

async function backup(target) {
  const { path, bytes, tables } = await makeBackup(DATA, target, appVersion());
  // forumctl reads the path out of this line.
  say(`backup written: ${path} (${bytes} bytes; ${Object.keys(tables).length} tables, ${headline(tables)})`);
}

async function verify(file) {
  const { files, tables } = await verifyBackup(file, SCRATCH);
  say(`backup ok: ${files} files, checksums match, ${headline(tables)}`);
}

async function restore(file) {
  const { name, keptIn, tables } = await restoreBackup(file, DATA, SCRATCH);
  say(`restored ${name}: every table matches (${headline(tables)}). The files it replaced are in ${keptIn}`);
}

function counts() {
  const tables = tableFingerprints(join(DATA, "forum.sqlite"));
  const rows = Object.values(tables).reduce((sum, table) => sum + table.rows, 0);
  say(JSON.stringify({ tables: Object.keys(tables).length, rows, users: tables.users?.rows ?? 0, posts: tables.posts?.rows ?? 0 }));
}

function migrate() {
  for (const [file, folder] of [["forum.sqlite", "migrations"], ["search.sqlite", "migrations-search"]]) {
    const database = new SqliteD1(join(DATA, file));
    try {
      const { applied, total } = applyMigrations(database, join(APP, folder), say);
      say(`${file}: ${applied.length} new of ${total}`);
    } finally {
      database.close();
    }
  }
}

async function importExport(file) {
  try {
    // Only here: it brings in half the forum, and no other command needs that.
    const { importD1 } = await import("./import-d1.js");
    const report = await importD1(file, DATA, APP, say);
    say(`imported ${report.users} users and ${report.posts} posts (${report.tables} tables, ${report.migrations} new migrations, ${report.indexed} posts in search). The files it replaced are in ${report.keptIn}`);
  } catch (error) {
    throw new OwnerError(`import failed, nothing was changed: ${error.message}`, { cause: error });
  }
}

function setupKey() {
  const { SETUP_SECRET: key } = readEnvFile(SECRETS);
  if (!key) throw new OwnerError("no SETUP_SECRET yet; run init-secrets");
  say(key);
}

// `needs` is the argument a command can't do without.
const COMMANDS = Object.freeze({
  "init-secrets": { run: initSecrets },
  backup: { run: backup, takes: "[file]" },
  verify: { run: verify, needs: "<backup.tar.gz>" },
  restore: { run: restore, needs: "<backup.tar.gz>" },
  counts: { run: counts },
  migrate: { run: migrate },
  "import-d1": { run: importExport, needs: "<export.sql>" },
  "setup-key": { run: setupKey },
});

async function main([name, argument]) {
  const command = Object.hasOwn(COMMANDS, name ?? "") ? COMMANDS[name] : null;
  if (!command) {
    const usage = Object.entries(COMMANDS).map(([key, { needs, takes }]) => [key, needs ?? takes].filter(Boolean).join(" "));
    throw new OwnerError(`commands: ${usage.join(" | ")}`);
  }
  if (command.needs && !argument) throw new OwnerError(`usage: ${name} ${command.needs}`);
  await command.run(argument);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`forumctl: ${error instanceof OwnerError ? error.message : error?.stack ?? error}\n`);
  process.exitCode = 1;
}
