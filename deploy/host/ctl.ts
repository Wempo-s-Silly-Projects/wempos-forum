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

// Owner commands that need the database: make the first secrets, back up,
// check a backup, restore one, and print counts. forumctl calls these; they
// never print a secret except `setup-key`, which the owner asks for by name.
//   node deploy/host/ctl.ts init-secrets
//   node deploy/host/ctl.ts backup [file.tar.gz]
//   node deploy/host/ctl.ts verify file.tar.gz
//   node deploy/host/ctl.ts restore file.tar.gz      (forum must be stopped)
//   node deploy/host/ctl.ts counts
//   node deploy/host/ctl.ts migrate
//   node deploy/host/ctl.ts setup-key
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync,
  writeFileSync,
} from "node:fs";
import { DatabaseSync, backup } from "node:sqlite";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, parseEnvFile } from "./config.ts";
import { SqliteD1 } from "./sqlite-d1.ts";
import { applyMigrations } from "./migrate.ts";
import { importD1 } from "./import-d1.ts";

const APP = resolve(process.env.FORUM_APP || join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
const config = loadConfig(APP);
const DATA = config.dataDir;
const DB_FILES = ["forum.sqlite", "search.sqlite"] as const;
const SETTINGS = ["forum.env", "secrets.env"] as const;
// Where this machine's web server sends visitors. A restore never changes
// these: Caddy keeps pointing at the port and address the installer set.
const ADDRESS_KEYS = ["SITE_ORIGIN", "PORT"] as const;
const FORMAT = "wempos-forum-backup/1";

const say = (line: string): void => { process.stdout.write(line + "\n"); };
const fail = (line: string): never => { process.stderr.write("forumctl: " + line + "\n"); process.exit(1); };

// Scratch folders can hold secrets.env. fail() exits on the spot, which skips
// every finally block, so they are also cleared on the way out.
function scratchDir(prefix: string): string {
  const dir = mkdtempSync(prefix);
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// Row count of every table plus a content checksum, so a restore can prove
// it holds exactly what was backed up.
export function tableFingerprint(path: string): Record<string, { rows: number; sha256: string }> {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = (db.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%' ORDER BY name",
    ).all() as { name: string }[]).map((row) => row.name);
    const out: Record<string, { rows: number; sha256: string }> = {};
    for (const table of tables) {
      const quoted = '"' + table.replaceAll('"', '""') + '"';
      const hash = createHash("sha256");
      let rows = 0;
      for (const row of db.prepare(`SELECT * FROM ${quoted} ORDER BY rowid`).iterate()) {
        rows += 1;
        hash.update(JSON.stringify(row, (_key, value: unknown) => (value instanceof Uint8Array ? Buffer.from(value).toString("base64") : value)));
        hash.update("\n");
      }
      out[table] = { rows, sha256: hash.digest("hex") };
    }
    return out;
  } catch {
    // WITHOUT ROWID tables have no rowid; order by every column instead.
    db.close();
    return tableFingerprintNoRowid(path);
  } finally {
    if (db.isOpen) db.close();
  }
}

function tableFingerprintNoRowid(path: string): Record<string, { rows: number; sha256: string }> {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = (db.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%' ORDER BY name",
    ).all() as { name: string }[]).map((row) => row.name);
    const out: Record<string, { rows: number; sha256: string }> = {};
    for (const table of tables) {
      const quoted = '"' + table.replaceAll('"', '""') + '"';
      const columns = (db.prepare(`PRAGMA table_info(${quoted})`).all() as { name: string }[])
        .map((column) => '"' + column.name.replaceAll('"', '""') + '"');
      const hash = createHash("sha256");
      let rows = 0;
      for (const row of db.prepare(`SELECT * FROM ${quoted} ORDER BY ${columns.join(", ")}`).iterate()) {
        rows += 1;
        hash.update(JSON.stringify(row, (_key, value: unknown) => (value instanceof Uint8Array ? Buffer.from(value).toString("base64") : value)));
        hash.update("\n");
      }
      out[table] = { rows, sha256: hash.digest("hex") };
    }
    return out;
  } finally {
    db.close();
  }
}

function integrityOk(path: string): boolean {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const row = db.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
    return row.integrity_check === "ok";
  } finally {
    db.close();
  }
}

function initSecrets(): void {
  mkdirSync(DATA, { recursive: true });
  const path = join(DATA, "secrets.env");
  let current: string | null = null;
  try {
    current = readFileSync(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const existing = current === null ? {} : parseEnvFile(current);
  const wanted: Record<string, () => string> = {
    PASSWORD_PEPPER: () => randomBytes(32).toString("hex"),
    ANUBIS_SECRET: () => randomBytes(32).toString("hex"),
    SETUP_SECRET: () => randomBytes(24).toString("base64url"),
    RELAY_KEYS_ACCOUNTS: () => randomBytes(32).toString("hex"),
  };
  const added: string[] = [];
  const lines = current !== null ? current.replace(/\n*$/, "\n") : "# Made by the installer. Keep this file private and in your backups.\n# Losing PASSWORD_PEPPER means nobody can sign in with a password.\n";
  let text = lines;
  for (const [key, make] of Object.entries(wanted)) {
    if (existing[key]) continue;
    text += `${key}=${make()}\n`;
    added.push(key);
  }
  if (added.length) {
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, text, { mode: 0o600, flag: "wx" });
    renameSync(tmp, path);
  }
  chmodSync(path, 0o600);
  say(added.length ? `made ${added.join(", ")} in ${path}` : `secrets already there (${path})`);
}

async function makeBackup(target?: string): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const out = resolve(target || join(DATA, "backups", `forum-${stamp}.tar.gz`));
  mkdirSync(dirname(out), { recursive: true });
  const work = scratchDir(join(dirname(out), ".backup-"));
  try {
    for (const name of DB_FILES) {
      const source = join(DATA, name);
      if (!existsSync(source)) fail(`no ${source}; is the forum installed?`);
      const db = new DatabaseSync(source);
      try {
        await backup(db, join(work, name)); // online copy, safe while serving
      } finally {
        db.close();
      }
    }
    for (const name of SETTINGS) if (existsSync(join(DATA, name))) copyFileSync(join(DATA, name), join(work, name));
    const files = readdirSync(work).sort();
    const manifest = {
      format: FORMAT,
      created_at: new Date().toISOString(),
      app_version: readAppVersion(),
      files: Object.fromEntries(files.map((name) => [name, { bytes: statSync(join(work, name)).size, sha256: sha256File(join(work, name)) }])),
      tables: Object.fromEntries(DB_FILES.map((name) => [name, tableFingerprint(join(work, name))])),
    };
    writeFileSync(join(work, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    const partial = out + ".partial";
    execFileSync("tar", ["-czf", partial, "-C", work, "manifest.json", ...files]);
    chmodSync(partial, 0o600);
    renameSync(partial, out);
    const forum = manifest.tables["forum.sqlite"] ?? {};
    say(`backup written: ${out} (${statSync(out).size} bytes; ${Object.keys(forum).length} tables, ${forum.users?.rows ?? 0} users, ${forum.posts?.rows ?? 0} posts)`);
    return out;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function readAppVersion(): string {
  try {
    const version = String(JSON.parse(readFileSync(join(APP, "package.json"), "utf8")).version || "");
    const commitFile = join(APP, "COMMIT");
    return existsSync(commitFile) ? `${version}@${readFileSync(commitFile, "utf8").trim().slice(0, 12)}` : version;
  } catch {
    return "";
  }
}

interface Manifest {
  format: string;
  files: Record<string, { bytes: number; sha256: string }>;
  tables: Record<string, Record<string, { rows: number; sha256: string }>>;
}

function unpack(file: string): { dir: string; manifest: Manifest } {
  if (!existsSync(file)) fail(`no backup at ${file}`);
  // forumctl verify points FORUM_SCRATCH outside the data folder.
  const dir = scratchDir(join(process.env.FORUM_SCRATCH || DATA, ".restore-"));
  execFileSync("tar", ["-xzf", file, "-C", dir, "--no-same-owner", "--no-same-permissions"]);
  for (const name of readdirSync(dir)) {
    if (name.includes("/") || name.includes("..")) fail(`unsafe name in backup: ${name}`);
  }
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
  if (manifest.format !== FORMAT) fail(`not a forum backup (format ${String(manifest.format)})`);
  for (const [name, info] of Object.entries(manifest.files)) {
    const path = join(dir, basename(name));
    if (!existsSync(path)) fail(`backup is missing ${name}`);
    if (sha256File(path) !== info.sha256) fail(`checksum mismatch for ${name}: the backup is damaged`);
  }
  for (const name of DB_FILES) {
    if (!integrityOk(join(dir, name))) fail(`${name} in the backup fails SQLite's integrity check`);
    const now = tableFingerprint(join(dir, name));
    for (const [table, want] of Object.entries(manifest.tables[name] || {})) {
      if (now[table]?.sha256 !== want.sha256) fail(`table ${table} in ${name} does not match its checksum`);
    }
  }
  return { dir, manifest };
}

function verify(file: string): void {
  const { dir, manifest } = unpack(resolve(file));
  rmSync(dir, { recursive: true, force: true });
  const forum = manifest.tables["forum.sqlite"] ?? {};
  say(`backup ok: ${Object.keys(manifest.files).length} files, checksums match, ${forum.users?.rows ?? 0} users, ${forum.posts?.rows ?? 0} posts`);
}

// The backup's forum.env text with the address lines of this machine's own.
function keepAddress(restored: string, mine: string): string {
  const isAddress = (line: string): boolean => ADDRESS_KEYS.some((key) => line.startsWith(key + "="));
  const own = mine.split("\n").filter(isAddress);
  const lines = restored.split("\n");
  const at = lines.findIndex(isAddress);
  const others = lines.filter((line) => !isAddress(line));
  const position = at === -1 ? 0 : at;
  return [...others.slice(0, position), ...own, ...others.slice(position)].join("\n");
}

function readIfThere(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function restore(file: string): void {
  const { dir, manifest } = unpack(resolve(file));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const keep = join(DATA, "before-restore", stamp);
  mkdirSync(keep, { recursive: true });
  for (const name of [...DB_FILES, ...DB_FILES.flatMap((db) => [db + "-wal", db + "-shm"]), ...SETTINGS]) {
    if (existsSync(join(DATA, name))) renameSync(join(DATA, name), join(keep, name));
  }
  for (const name of [...DB_FILES, ...SETTINGS]) {
    if (existsSync(join(dir, name))) {
      copyFileSync(join(dir, name), join(DATA, name));
      if (SETTINGS.includes(name as typeof SETTINGS[number])) chmodSync(join(DATA, name), 0o600);
    }
  }
  const [restored, mine] = [readIfThere(join(dir, "forum.env")), readIfThere(join(keep, "forum.env"))];
  if (restored !== null && mine !== null) {
    writeFileSync(join(DATA, "forum.env"), keepAddress(restored, mine), { mode: 0o600 });
  }
  rmSync(dir, { recursive: true, force: true });
  // Prove the restored files match the backup, table by table.
  for (const name of DB_FILES) {
    const now = tableFingerprint(join(DATA, name));
    for (const [table, want] of Object.entries(manifest.tables[name] ?? {})) {
      if (now[table]?.rows !== want.rows || now[table]?.sha256 !== want.sha256) {
        fail(`restored ${name} table ${table} differs from the backup; your old files are in ${keep}`);
      }
    }
  }
  const forum = manifest.tables["forum.sqlite"] ?? {};
  say(`restored ${basename(file)}: every table matches (${forum.users?.rows ?? 0} users, ${forum.posts?.rows ?? 0} posts). The files it replaced are in ${keep}`);
}

function counts(): void {
  const fp = tableFingerprint(join(DATA, "forum.sqlite"));
  const total = Object.values(fp).reduce((sum, table) => sum + table.rows, 0);
  say(JSON.stringify({ tables: Object.keys(fp).length, rows: total, users: fp.users?.rows ?? 0, posts: fp.posts?.rows ?? 0 }));
}

function migrate(): void {
  for (const [name, dir] of [["forum.sqlite", "migrations"], ["search.sqlite", "migrations-search"]] as const) {
    const db = new SqliteD1(join(DATA, name));
    try {
      const report = applyMigrations(db, join(APP, dir), say);
      say(`${name}: ${report.applied.length} new of ${report.total}`);
    } finally {
      db.close();
    }
  }
}

const [command, argument = ""] = process.argv.slice(2);
switch (command) {
  case "init-secrets": initSecrets(); break;
  case "backup": await makeBackup(argument || undefined); break;
  case "verify": if (!argument) fail("usage: verify <backup.tar.gz>"); verify(argument); break;
  case "restore": if (!argument) fail("usage: restore <backup.tar.gz>"); restore(argument); break;
  case "counts": counts(); break;
  case "migrate": migrate(); break;
  case "import-d1": {
    if (!argument) fail("usage: import-d1 <export.sql>");
    try {
      const report = await importD1(argument, DATA, APP, say);
      say(`imported ${report.users} users and ${report.posts} posts (${report.tables} tables, ${report.migrations} new migrations, ${report.indexed} posts in search). The files it replaced are in ${report.keptIn}`);
    } catch (err) {
      fail(`import failed, nothing was changed: ${(err as Error).message}`);
    }
    break;
  }
  case "setup-key": {
    const secrets = parseEnvFile(existsSync(join(DATA, "secrets.env")) ? readFileSync(join(DATA, "secrets.env"), "utf8") : "");
    const key = secrets.SETUP_SECRET;
    if (!key) fail("no SETUP_SECRET yet; run init-secrets");
    else say(key);
    break;
  }
  default:
    fail("commands: init-secrets | backup [file] | verify <file> | restore <file> | counts | migrate | import-d1 <export.sql> | setup-key");
}
