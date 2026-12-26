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

// Expand, then contract. Old and new code share one D1 database during a
// release and after a rollback, and moving traffic back can't undo a
// migration. So a new migration may only add things the old code can live
// with. Taking something away is its own later release.
//
// A migration that takes something away says which commit stopped using it:
//   -- release: contract after 1a2b3c4d
// That commit (or a tag, for a version) has to be live already. The comment
// covers its whole file, so keep a contract step in a file of its own.
//
//   node scripts/release/migration-rules.ts            every file, as if new
//   node scripts/release/migration-rules.ts 0151 0152  only these
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { classify, schemaAfter } from "./gate/sql-classify.ts";
import type { Level } from "./gate/sql-ruling.ts";
import { asShipped, EMPTY_SCHEMA, type Schema } from "./gate/sql-schema.ts";
import { statements, tokenize } from "./gate/sql-tokens.ts";

export interface MigrationFile {
  readonly name: string;
  readonly sql: string;
}

export interface Finding {
  readonly file: string;
  readonly line: number;
  // "contract": unsafe on its own, allowed by the file's release comment.
  readonly level: Level | "contract";
  readonly rule: string;
  readonly detail: string;
  readonly statement: string;
}

export interface LintOptions {
  // Migrations the live site already has, in order.
  readonly shipped: readonly MigrationFile[];
  // Is this commit or version part of what's live? Only a clear yes counts.
  readonly isLive: (ref: string) => Promise<boolean>;
}

const COMMENT = /^--\s*release:\s*(.*?)\s*$/i;
const CONTRACT = /^contract after ([0-9A-Za-z][\w.+-]*)(?=$|[\s,;:(])/i;
// No comment makes these fine: they'd fail, or nobody knows what they do.
const NEVER_ALLOWED = ["unreadable", "unknown", "table-exists", "unique-column"];

interface Marker {
  readonly line: number;
  readonly text: string;
  readonly ref: string | null;
}

function markers(sql: string): readonly Marker[] {
  return tokenize(sql).flatMap((token) => {
    const text = token.kind === "comment" ? COMMENT.exec(token.value)?.[1] : undefined;
    return text === undefined ? [] : [{ line: token.line, text, ref: CONTRACT.exec(text)?.[1] ?? null }];
  });
}

async function markerFindings(file: MigrationFile, isLive: LintOptions["isLive"]): Promise<readonly Finding[]> {
  const checked = await Promise.all(markers(file.sql).map(async ({ line, text, ref }) => {
    const base = { file: file.name, line, level: "unsafe" as const, statement: `-- release: ${text}` };
    if (ref === null) return [{ ...base, rule: "release-comment", detail: "not a release comment the rules know; write \"-- release: contract after <commit>\"" }];
    if (await isLive(ref)) return [];
    return [{ ...base, rule: "contract-too-early", detail: `${ref} isn't live yet, so the running code may still use what this takes away` }];
  }));
  return checked.flat();
}

async function lintFile(file: MigrationFile, before: Schema, isLive: LintOptions["isLive"]): Promise<{ findings: readonly Finding[]; schema: Schema }> {
  const problems = await markerFindings(file, isLive);
  const contract = problems.length === 0 && markers(file.sql).length > 0;
  const list = statements(file.sql);
  let schema = before;
  const findings = list.map((statement, at): Finding => {
    const { schema: after, level, rule, detail } = classify(statement, schema, list.slice(at + 1));
    schema = after;
    const allowed = contract && level === "unsafe" && !NEVER_ALLOWED.includes(rule);
    return { file: file.name, line: statement.line, level: allowed ? "contract" : level, rule, detail, statement: statement.text };
  });
  return { findings: [...problems, ...findings], schema };
}

// One finding per statement, the safe ones too, so nothing is skipped quietly.
export async function lintMigrations(files: readonly MigrationFile[], options: LintOptions): Promise<readonly Finding[]> {
  let schema = asShipped(schemaAfter(options.shipped.map(({ sql }) => sql), EMPTY_SCHEMA));
  const all: Finding[] = [];
  for (const file of files) {
    const result = await lintFile(file, schema, options.isLive);
    all.push(...result.findings);
    schema = result.schema;
  }
  return all;
}

export function isBlocking(finding: Finding): boolean {
  return finding.level === "unsafe";
}

export function describeFinding({ file, line, level, rule, detail }: Finding): string {
  return `${file}:${line} ${level} [${rule}] ${detail}`;
}

// Each file as if it were the only new one, on top of the files before it.
async function main(wanted: readonly string[]): Promise<void> {
  const folder = join(resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."), "migrations");
  const files = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort()
    .map((name) => ({ name, sql: readFileSync(join(folder, name), "utf8") }));
  let blocked = false;
  for (const [at, file] of files.entries()) {
    if (wanted.length && !wanted.some((part) => file.name.startsWith(part))) continue;
    const findings = await lintMigrations([file], { shipped: files.slice(0, at), isLive: () => Promise.resolve(false) });
    blocked ||= findings.some(isBlocking);
    const shown = findings.filter(({ level }) => level !== "safe").map((finding) => `${describeFinding(finding)}\n    ${finding.statement}\n`);
    process.stdout.write(shown.join("") || `${file.name}: ${findings.length} statements, all safe\n`);
  }
  process.exitCode = blocked ? 1 : 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
