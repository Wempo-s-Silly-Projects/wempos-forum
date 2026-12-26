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

// deploy/host/ctl.ts run the way forumctl runs it: secrets, backup, verify,
// restore. Everything lives in a temp folder.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, fstatSync, mkdirSync, openSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const CTL = join(dirname(fileURLToPath(import.meta.url)), "..", "deploy", "host", "ctl.ts");
const dir = mkdtempSync(join(tmpdir(), "forum-ctl-"));
const app = join(dir, "app");
const data = join(dir, "data");
mkdirSync(join(app, "migrations"), { recursive: true });
mkdirSync(join(app, "migrations-search"));
writeFileSync(join(app, "package.json"), JSON.stringify({ version: "9.9.9" }));
writeFileSync(join(app, "migrations", "0001_init.sql"),
  "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE posts (id INTEGER PRIMARY KEY, body TEXT, raw BLOB);"
  + " CREATE TABLE pairs (a TEXT, b TEXT, PRIMARY KEY (a, b)) WITHOUT ROWID;");
writeFileSync(join(app, "migrations-search", "0001_search.sql"), "CREATE VIRTUAL TABLE docs USING fts5(body);");
after(() => rmSync(dir, { recursive: true, force: true }));

// Only what ctl needs, so no setting or secret leaks in from this shell.
const env = { PATH: process.env.PATH ?? "", FORUM_APP: app, FORUM_DATA: data };
const ctl = (...args: string[]): { status: number | null; stdout: string; stderr: string } =>
  spawnSync(process.execPath, ["--no-warnings", CTL, ...args], { env: env as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
const ok = (...args: string[]): string => {
  const result = ctl(...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
function sql(name: string, text: string): void {
  const db = new DatabaseSync(join(data, name));
  try {
    db.exec(text);
  } finally {
    db.close();
  }
}
const leftovers = (): string[] => readdirSync(data).filter((name) => name.startsWith(".restore-"));
const archive = join(dir, "backup.tar.gz");

// Text and permission bits read through one handle, so both describe the same file.
function readWithMode(path: string): { text: string; mode: number } {
  const fd = openSync(path, "r");
  try {
    return { text: readFileSync(fd, "utf8"), mode: fstatSync(fd).mode & 0o777 };
  } finally {
    closeSync(fd);
  }
}

test("init-secrets makes a private file, once", () => {
  const first = ok("init-secrets");
  const path = join(data, "secrets.env");
  const { text, mode } = readWithMode(path);
  assert.equal(mode, 0o600);
  for (const key of ["PASSWORD_PEPPER", "ANUBIS_SECRET", "SETUP_SECRET", "RELAY_KEYS_ACCOUNTS"]) {
    const value = new RegExp(`^${key}=(\\S{32,})$`, "m").exec(text)?.[1];
    assert.ok(value, key);
    assert.ok(!first.includes(value), key + " was printed");
  }
  assert.match(ok("init-secrets"), /already there/);
  assert.equal(readWithMode(path).text, text);
});

test("backup, verify and restore bring back exactly what was there", () => {
  ok("migrate");
  sql("forum.sqlite", "INSERT INTO users VALUES (1, 'wempo'); INSERT INTO posts VALUES (1, 'héllo :3', x'00ff'), (2, 'two', NULL); INSERT INTO pairs VALUES ('x', 'y')");
  sql("search.sqlite", "INSERT INTO docs (body) VALUES ('hello')");
  writeFileSync(join(data, "forum.env"), "SITE_ORIGIN=https://old.example\nPORT=8787\nCAPTCHA=off\n");
  const secrets = readFileSync(join(data, "secrets.env"), "utf8");
  const before = ok("counts");

  assert.match(ok("backup", archive), /backup written: .* 1 users, 2 posts/);
  assert.equal(statSync(archive).mode & 0o777, 0o600);
  assert.match(ok("verify", archive), /backup ok: .*1 users, 2 posts/);

  sql("forum.sqlite", "DELETE FROM posts; INSERT INTO users VALUES (2, 'later')");
  // A new machine, installed with its own address, port and settings.
  writeFileSync(join(data, "forum.env"), "SITE_ORIGIN=https://new.example\nPORT=9100\nCAPTCHA=anubis\n");
  writeFileSync(join(data, "secrets.env"), "PASSWORD_PEPPER=changed\n");
  assert.match(ok("restore", archive), /every table matches/);

  assert.equal(ok("counts"), before);
  // The web server in front points at this machine's address and port, so
  // those two stay; every other setting comes from the backup.
  assert.deepEqual(readWithMode(join(data, "forum.env")), { text: "SITE_ORIGIN=https://new.example\nPORT=9100\nCAPTCHA=off\n", mode: 0o600 });
  assert.deepEqual(readWithMode(join(data, "secrets.env")), { text: secrets, mode: 0o600 });
  // The replaced files are kept.
  assert.equal(readdirSync(join(data, "before-restore")).length, 1);
  assert.deepEqual(leftovers(), []);

  // A second backup of the restored data has identical table fingerprints.
  const again = join(dir, "again.tar.gz");
  ok("backup", again);
  const tables = (file: string): unknown =>
    (JSON.parse(execFileSync("tar", ["-xzOf", file, "manifest.json"], { encoding: "utf8" })) as { tables: unknown }).tables;
  assert.deepEqual(tables(again), tables(archive));
});

test("a machine that never set an address or port doesn't get the backup's", () => {
  writeFileSync(join(data, "forum.env"), "# SITE_ORIGIN=https://comment.example\nCAPTCHA=anubis\n");
  ok("restore", archive);
  assert.equal(readFileSync(join(data, "forum.env"), "utf8"), "CAPTCHA=off\n");
  // Nothing here yet to keep: the backup's own settings are used as they are.
  rmSync(join(data, "forum.env"));
  ok("restore", archive);
  assert.match(readFileSync(join(data, "forum.env"), "utf8"), /^SITE_ORIGIN=https:\/\/old\.example\nPORT=8787$/m);
});

test("verify unpacks in FORUM_SCRATCH, so a read-only data folder is fine", () => {
  const scratch = join(dir, "scratch");
  mkdirSync(scratch);
  const result = spawnSync(process.execPath, ["--no-warnings", CTL, "verify", archive], {
    env: { ...env, FORUM_DATA: join(dir, "not-there"), FORUM_SCRATCH: scratch } as unknown as NodeJS.ProcessEnv, encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(scratch), []);
});

// Unpacks the good backup, changes it, and packs it again.
function tamper(name: string, change: (folder: string) => void): string {
  const folder = join(dir, name);
  mkdirSync(folder);
  execFileSync("tar", ["-xzf", archive, "-C", folder]);
  change(folder);
  const out = folder + ".tar.gz";
  execFileSync("tar", ["-czf", out, "-C", folder, ...readdirSync(folder)]);
  return out;
}
const edit = (folder: string): void => {
  const db = new DatabaseSync(join(folder, "forum.sqlite"));
  db.exec("UPDATE users SET name = 'intruder'");
  db.close();
};

test("a tampered backup is refused and nothing changes", () => {
  const changedFile = tamper("changed-file", edit);
  // Same edit with the file checksum fixed up: the table checksum still catches it.
  const fixedSum = tamper("fixed-sum", (folder) => {
    edit(folder);
    const path = join(folder, "manifest.json");
    const manifest = JSON.parse(readFileSync(path, "utf8")) as { files: Record<string, { sha256: string }> };
    const entry = manifest.files["forum.sqlite"];
    assert.ok(entry);
    entry.sha256 = createHash("sha256").update(readFileSync(join(folder, "forum.sqlite"))).digest("hex");
    writeFileSync(path, JSON.stringify(manifest));
  });
  const before = ok("counts");
  for (const [file, why] of [[changedFile, /checksum mismatch/], [fixedSum, /does not match its checksum/]] as const) {
    for (const command of ["verify", "restore"]) {
      const result = ctl(command, file);
      assert.equal(result.status, 1, command);
      assert.match(result.stderr, why);
    }
  }
  assert.equal(ok("counts"), before);
  // No unpacked copies (which hold the secrets) are left lying around.
  assert.deepEqual(leftovers(), []);
});
