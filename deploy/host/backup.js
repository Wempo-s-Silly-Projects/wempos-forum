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

// Backups of a self-hosted forum: one .tar.gz with both databases, both
// settings files, and manifest.json, which holds a checksum of every file and
// of every table. The checksums are how a restore proves it brought back
// exactly what was saved. A backup holds the forum's secrets, so it and every
// scratch copy are for the owner's eyes only.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync,
  renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { setImmediate as breathe } from "node:timers/promises";
import { textIfThere } from "./config.js";

export const DATABASES = Object.freeze(["forum.sqlite", "search.sqlite"]);
const SETTINGS = Object.freeze(["forum.env", "secrets.env"]);
const SIDE_FILES = Object.freeze(["", "-wal", "-shm"]);
const MANIFEST = "manifest.json";
const FORMAT = "wempos-forum-backup/1";
// Where the web server in front sends visitors. A restore keeps this machine's.
const ADDRESS_LINE = /^(?:SITE_ORIGIN|PORT)=/;
const OWNER_ONLY = 0o600;
const CHUNK_BYTES = 1024 * 1024;

/** Something the owner can read and act on, without a stack trace. */
export class OwnerError extends Error {}

const refuse = (message) => { throw new OwnerError(message); };
const quoted = (name) => `"${name.replaceAll('"', '""')}"`;

/** The time as a folder or file name. */
export const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

function withDatabase(path, work) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    return work(database);
  } finally {
    database.close();
  }
}

// In pieces: a database can be bigger than what fits in one buffer.
function sha256File(path) {
  const hash = createHash("sha256");
  const chunk = Buffer.alloc(CHUNK_BYTES);
  const file = openSync(path, "r");
  try {
    for (let size = readSync(file, chunk); size > 0; size = readSync(file, chunk)) hash.update(chunk.subarray(0, size));
  } finally {
    closeSync(file);
  }
  return hash.digest("hex");
}

const rowText = (row) => JSON.stringify(row, (_, value) => (value instanceof Uint8Array ? Buffer.from(value).toString("base64") : value));

function fingerprint(database, table, order) {
  const hash = createHash("sha256");
  let rows = 0;
  for (const row of database.prepare(`SELECT * FROM ${quoted(table)} ORDER BY ${order}`).iterate()) {
    hash.update(rowText(row) + "\n");
    rows += 1;
  }
  return { rows, sha256: hash.digest("hex") };
}

/**
 * { table: { rows, sha256 } } for every table in the file. How the rows are
 * ordered and written is part of the backup format: change it, and older
 * backups stop matching.
 */
export function tableFingerprints(path) {
  return withDatabase(path, (database) => {
    const tables = database.prepare(`SELECT s.name, l.wr FROM sqlite_schema s JOIN pragma_table_list l ON l.schema = 'main' AND l.name = s.name
      WHERE s.type = 'table' AND s.name NOT LIKE 'sqlite_%' AND s.sql NOT LIKE 'CREATE VIRTUAL TABLE%' ORDER BY s.name`).all();
    // A WITHOUT ROWID table has no rowid to go by. One of them in the file, and
    // every table goes by its columns.
    const byColumns = tables.some(({ wr }) => wr);
    const columns = (table) => database.prepare(`PRAGMA table_info(${quoted(table)})`).all().map(({ name }) => quoted(name)).join(", ");
    return Object.fromEntries(tables.map(({ name }) => [name, fingerprint(database, name, byColumns ? columns(name) : "rowid")]));
  });
}

const isHealthy = (path) => withDatabase(path, (database) => database.prepare("PRAGMA integrity_check").get().integrity_check === "ok");

/** "3 users, 12 posts" */
export const headline = (tables) => `${tables.users?.rows ?? 0} users, ${tables.posts?.rows ?? 0} posts`;

// Runs `work` with a private folder that is gone afterwards, also after Ctrl-C.
async function withScratch(prefix, work) {
  const dir = mkdtempSync(prefix);
  const clear = () => rmSync(dir, { recursive: true, force: true });
  const interrupted = () => { clear(); process.exit(1); };
  const signals = ["SIGINT", "SIGTERM"];
  for (const signal of signals) process.once(signal, interrupted);
  try {
    return await work(dir);
  } finally {
    for (const signal of signals) process.off(signal, interrupted);
    clear();
  }
}

async function copyDatabase(from, to) {
  if (!existsSync(from)) refuse(`no ${from}; is the forum installed?`);
  const database = new DatabaseSync(from);
  try {
    // SQLite's own online copy: safe while the forum is serving.
    await backup(database, to);
  } finally {
    database.close();
  }
}

/** Writes a backup and returns { path, bytes, tables }. */
export async function makeBackup(dataDir, target, appVersion) {
  const path = resolve(target || join(dataDir, "backups", `forum-${stamp()}.tar.gz`));
  mkdirSync(dirname(path), { recursive: true });
  return withScratch(join(dirname(path), ".backup-"), async (dir) => {
    for (const name of DATABASES) await copyDatabase(join(dataDir, name), join(dir, name));
    const settings = SETTINGS.filter((name) => existsSync(join(dataDir, name)));
    for (const name of settings) copyFileSync(join(dataDir, name), join(dir, name));
    const files = [...DATABASES, ...settings];
    const tables = Object.fromEntries(DATABASES.map((name) => [name, tableFingerprints(join(dir, name))]));
    writeFileSync(join(dir, MANIFEST), JSON.stringify({
      format: FORMAT,
      created_at: new Date().toISOString(),
      app_version: appVersion,
      files: Object.fromEntries(files.map((name) => [name, { bytes: statSync(join(dir, name)).size, sha256: sha256File(join(dir, name)) }])),
      tables,
    }, null, 2) + "\n");
    // Packed inside the private folder, so nobody else can read half of it.
    const packed = join(dir, "packed.tar.gz");
    execFileSync("tar", ["-czf", packed, "-C", dir, MANIFEST, ...files]);
    chmodSync(packed, OWNER_ONLY);
    renameSync(packed, path);
    return { path, bytes: statSync(path).size, tables: tables["forum.sqlite"] };
  });
}

// ---- reading one back -------------------------------------------------------------

function extract(file, dir) {
  if (!existsSync(file)) refuse(`no backup at ${file}`);
  const known = [MANIFEST, ...DATABASES, ...SETTINGS];
  try {
    const listed = execFileSync("tar", ["-tzf", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n");
    // Only the files a backup has, whatever else is in there.
    const wanted = listed.filter((name) => known.includes(name.replace(/^\.\//, "")));
    // Without a name, tar would unpack everything.
    if (!wanted.includes(MANIFEST) && !wanted.includes("./" + MANIFEST)) throw new Error("no manifest");
    execFileSync("tar", ["-xzf", file, "-C", dir, "--no-same-owner", "--no-same-permissions", "--", ...wanted], { stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    refuse(`${file} can't be unpacked: the backup is damaged, or it isn't one`);
  }
}

function readManifest(dir) {
  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync(join(dir, MANIFEST), "utf8"));
  } catch {
    refuse("that isn't a forum backup: it has no readable manifest.json");
  }
  if (manifest?.format !== FORMAT) refuse(`not a forum backup (format ${manifest?.format})`);
  for (const name of DATABASES) {
    if (!manifest.files?.[name] || !manifest.tables?.[name]) refuse(`backup is missing ${name}`);
  }
  return manifest;
}

function requireSameTables(path, wanted, complaint) {
  const found = tableFingerprints(path);
  for (const table of new Set([...Object.keys(wanted), ...Object.keys(found)])) {
    const same = found[table]?.rows === wanted[table]?.rows && found[table]?.sha256 === wanted[table]?.sha256;
    if (!same) refuse(complaint(table));
  }
}

// Ctrl-C is heard between the steps.
async function unpack(file, dir) {
  extract(file, dir);
  await breathe();
  const manifest = readManifest(dir);
  const files = [...DATABASES, ...SETTINGS].filter((name) => manifest.files[name]);
  for (const name of files) {
    const path = join(dir, name);
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) refuse(`backup is missing ${name}`);
    if (sha256File(path) !== manifest.files[name].sha256) refuse(`checksum mismatch for ${name}: the backup is damaged`);
    await breathe();
  }
  for (const name of DATABASES) {
    if (!isHealthy(join(dir, name))) refuse(`${name} in the backup fails SQLite's integrity check`);
    requireSameTables(join(dir, name), manifest.tables[name], (table) => `table ${table} in ${name} does not match its checksum`);
    await breathe();
  }
  return { files, tables: manifest.tables };
}

/** Checks a backup without touching the forum. Throws if anything is off. */
export function verifyBackup(file, scratchIn) {
  return withScratch(join(scratchIn, ".restore-"), async (dir) => {
    const { files, tables } = await unpack(resolve(file), dir);
    return { files: files.length, tables: tables["forum.sqlite"] };
  });
}

/** The backup's forum.env, with this machine's own address and port lines. */
export function keepAddress(restored, mine) {
  const lines = restored.split("\n");
  const others = lines.filter((line) => !ADDRESS_LINE.test(line));
  const own = mine.split("\n").filter((line) => ADDRESS_LINE.test(line));
  const at = Math.max(0, lines.findIndex((line) => ADDRESS_LINE.test(line)));
  return [...others.slice(0, at), ...own, ...others.slice(at)].join("\n");
}

/**
 * Moves the named files (and a database's side files) from `dataDir` into a
 * new dated folder under `dataDir/shelf`. Returns { folder, putBack }.
 */
export function setAside(dataDir, shelf, names) {
  const folder = join(dataDir, shelf, stamp());
  mkdirSync(folder, { recursive: true });
  const withSides = names.flatMap((name) => SIDE_FILES.map((side) => name + side));
  const moved = withSides.filter((name) => existsSync(join(dataDir, name)));
  for (const name of moved) renameSync(join(dataDir, name), join(folder, name));
  const putBack = () => {
    for (const name of withSides) rmSync(join(dataDir, name), { force: true });
    for (const name of moved) renameSync(join(folder, name), join(dataDir, name));
  };
  return { folder, putBack };
}

function putInPlace(dir, dataDir, { files, tables }, oldSettings) {
  for (const name of files) copyFileSync(join(dir, name), join(dataDir, name));
  for (const name of files.filter((file) => SETTINGS.includes(file))) chmodSync(join(dataDir, name), OWNER_ONLY);
  if (files.includes("forum.env") && oldSettings !== null) {
    writeFileSync(join(dataDir, "forum.env"), keepAddress(readFileSync(join(dir, "forum.env"), "utf8"), oldSettings));
  }
  for (const name of DATABASES) {
    requireSameTables(join(dataDir, name), tables[name], (table) => `restored ${name} table ${table} differs from the backup; your old files are back`);
  }
}

/**
 * Replaces the forum's data with a backup's (the forum must be stopped).
 * Returns { keptIn, tables }. If it goes wrong, the old files go back.
 */
export function restoreBackup(file, dataDir, scratchIn) {
  return withScratch(join(scratchIn, ".restore-"), async (dir) => {
    const contents = await unpack(resolve(file), dir);
    // From here on in one go: a swap isn't left half done.
    const oldSettings = textIfThere(join(dataDir, "forum.env"));
    const { folder, putBack } = setAside(dataDir, "before-restore", [...DATABASES, ...SETTINGS]);
    try {
      putInPlace(dir, dataDir, contents, oldSettings);
    } catch (error) {
      putBack();
      throw error;
    }
    return { name: basename(file), keptIn: folder, tables: contents.tables["forum.sqlite"] };
  });
}
