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

// `pnpm handover:backup`: takes a full copy of the forum database, checks it,
// and seals it for the people in handover/recipients.txt.
//   --env production|beta   which remote database (default production)
//   --local DIR             copy a local wrangler state dir instead (drills)
//   --out DIR               where the sealed file goes (default ~/wempos-forum-backups)
//   --recipients FILE       age public keys, one per line (default handover/recipients.txt)
//   --plain                 skip sealing (only for throwaway drill data)
// Remote copies need a wrangler login (`pnpm exec wrangler login`) or
// CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID with D1 read access. A remote
// export is a read: it changes nothing, though D1 pauses queries while it runs
// (a few seconds at today's size). The search database is NOT copied: it is a
// derived index that restore rebuilds from the forum database.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { health, loadDump, snapshot } from "./dump.ts";
import { KIT, ROOT, fail, flag, has, isMain, localD1File, parseArgs, run, say, seconds, sha256File, stamp, wrangler } from "./lib.ts";

export const DATABASES: Readonly<Record<string, string>> = { production: "wempo-forum-data", beta: "wempo-forum-data-beta" };
export const MANIFEST_VERSION = 1;

export function readRecipients(path: string): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").map((line) => line.trim())
    .filter((line) => /^age1[0-9a-z]{58}$/.test(line) || /^ssh-(ed25519|rsa) /.test(line));
}

function gitCommit(): string {
  try { return run("git", ["rev-parse", "--short", "HEAD"]).trim(); } catch { return "unknown"; }
}

async function takeCopy(work: string, source: { local?: string | undefined; database?: string | undefined }): Promise<{ file: string; kind: "sql" | "sqlite" }> {
  if (source.local) {
    const from = localD1File("FORUM_DB", resolve(source.local));
    const file = join(work, "forum.sqlite");
    const db = new DatabaseSync(from, { readOnly: true });
    try { db.exec("VACUUM INTO '" + file.replace(/'/g, "''") + "'"); } finally { db.close(); }
    return { file, kind: "sqlite" };
  }
  const file = join(work, "forum.sql");
  wrangler(["d1", "export", String(source.database), "--remote", "--output", file, "--skip-confirmation"]);
  return { file, kind: "sql" };
}

export async function backup(argv: readonly string[]): Promise<string> {
  const args = parseArgs(argv);
  const started = performance.now();
  const envName = flag(args, "env") ?? "production";
  const local = flag(args, "local");
  const database = DATABASES[envName];
  if (!local && !database) fail("--env must be production or beta");
  const plain = args.flags.get("plain") === true;
  const recipientsFile = resolve(flag(args, "recipients") ?? join(KIT, "recipients.txt"));
  const recipients = readRecipients(recipientsFile);
  if (!plain && recipients.length === 0) fail("no age public keys in " + recipientsFile + " (see handover/SECRETS.md, step 1), or pass --plain for throwaway drill data");
  if (!plain && !has("age")) fail("age isn't installed (macOS: brew install age; Fedora: sudo dnf install age)");
  const outDir = resolve(flag(args, "out") ?? join(homedir(), "wempos-forum-backups"));
  mkdirSync(outDir, { recursive: true, mode: 0o700 });

  const work = mkdtempSync(join(tmpdir(), "wf-backup-"));
  try {
    say("1/4 copying " + (local ? "local state " + local : "remote D1 " + database) + " ...");
    const copy = await takeCopy(work, { local, database });
    say("2/4 checking the copy ...");
    let checkDb = copy.file;
    if (copy.kind === "sql") { checkDb = join(work, "check.sqlite"); loadDump(copy.file, checkDb); }
    const ok = health(checkDb);
    if (ok.integrity !== "ok") fail("the copy failed sqlite's integrity check: " + ok.integrity);
    const snap = snapshot(checkDb);
    if (copy.kind === "sql") rmSync(checkDb, { force: true });
    const manifest = {
      version: MANIFEST_VERSION,
      created: new Date().toISOString(),
      source: local ? "local:" + local : envName + ":" + database,
      commit: gitCommit(),
      file: copy.kind === "sql" ? "forum.sql" : "forum.sqlite",
      bytes: statSync(copy.file).size,
      sha256: await sha256File(copy.file),
      integrity: ok.integrity,
      foreignKeyProblems: ok.foreignKeyProblems,
      lastMigration: snap.lastMigration,
      migrations: snap.migrations,
      tables: snap.tables,
      notes: "Search index not included: restore rebuilds it from the forum database.",
    };
    writeFileSync(join(work, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
    say("3/4 packing ...");
    const name = "wempos-forum-" + (local ? "local" : envName) + "-" + stamp();
    const tarPath = join(work, name + ".tar");
    run("tar", ["-cf", tarPath, "-C", work, "manifest.json", manifest.file]);
    let finalPath: string;
    if (plain) {
      finalPath = join(outDir, name + ".tar");
      copyFileSync(tarPath, finalPath);
    } else {
      say("4/4 sealing for " + recipients.length + " key(s) in " + recipientsFile + " ...");
      finalPath = join(outDir, name + ".tar.age");
      run("age", ["--encrypt", "--recipients-file", recipientsFile, "--output", finalPath, tarPath]);
    }
    say("done in " + seconds(started) + " s: " + finalPath);
    say("  " + (manifest.tables.users ?? 0) + " users, " + (manifest.tables.posts ?? 0) + " posts, last migration " + manifest.lastMigration);
    return finalPath;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  process.chdir(ROOT);
  await backup(process.argv.slice(2));
}
