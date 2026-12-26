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

// `pnpm import:check <source> <backup file>`: the dry run for an old-forum
// backup. It runs the same reader as the owner's import page
// (api/import/forums/upload-run.ts) and says how much would come over, what
// can't and why, and how many days it takes on the free plan. Everything
// happens on this computer: nothing is uploaded, and post text, email
// addresses and passwords are never printed.
//
//   pnpm import:check phpbb backup.sql
//   pnpm import:check discourse backup.tar.gz --old-site https://forum.example.com
//   pnpm import:check mybb backup.sql --list missing.tsv     every missing item
import { openAsBlob, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import type { MissingItem } from "../api/import/bundle.ts";
import { estimateImport, type ImportEstimate } from "../api/import/jobs-estimate.ts";
import { type Addon, UnknownAddonsError } from "../api/import/forums/addons.ts";
import { BackupUnreadableError, runUpload, type UploadFile, type UploadIo, type UploadSource } from "../api/import/forums/upload-run.ts";

const SOURCES: readonly UploadSource[] = ["phpbb", "xenforo", "discourse", "mybb", "flarum"];
const USAGE = `usage: pnpm import:check <${SOURCES.join("|")}> <backup file> [--old-site https://...] [--list missing.tsv]`;
type Summary = Parameters<typeof estimateImport>[0];

export interface DryRun {
  readonly summary: Summary;
  readonly estimate: ImportEstimate;
  readonly missing: readonly MissingItem[];
  /** What the real import asks the owner about first. */
  readonly addons: readonly Addon[];
}

function missingIn(piece: Uint8Array): MissingItem[] {
  return gunzipSync(piece).toString("utf8").split("\n").filter((line) => line.startsWith('{"t":"missing"'))
    .map((line) => (JSON.parse(line) as { v: MissingItem }).v);
}

/** Reads the whole backup the way the import would, sending it nowhere. */
export async function dryRun(source: UploadSource, file: UploadFile, oldSiteUrl = ""): Promise<DryRun> {
  try {
    return await readAll(source, file, oldSiteUrl, []);
  } catch (error) {
    if (!(error instanceof UnknownAddonsError)) throw error;
    return readAll(source, file, oldSiteUrl, error.addons);
  }
}

async function readAll(source: UploadSource, file: UploadFile, oldSiteUrl: string, addons: readonly Addon[]): Promise<DryRun> {
  const missing: MissingItem[] = [];
  let summary: Summary | null = null;
  const io: UploadIo = {
    json: (path, body) => {
      if (path.endsWith("/done")) summary = body.summary as Summary;
      return Promise.resolve({ jobId: 1 });
    },
    put: (path, bytes) => {
      if (path.endsWith("kind=records")) missing.push(...missingIn(bytes));
      return Promise.resolve({});
    },
  };
  await runUpload(file, { source, communityName: "dry run", oldSiteUrl, consent: { ownerOfForum: true, membersTold: true }, harmlessAddons: addons.map(({ id }) => id) }, io);
  if (!summary) throw new Error("the reader stopped before the end");
  return { summary, missing, addons, estimate: estimateImport(summary, { searchOn: false, dbBytes: null }) };
}

const cell = (value: string | undefined): string => (value ?? "").replace(/[\t\r\n]+/g, " ");

export function missingTsv(items: readonly MissingItem[]): string {
  const rows = items.map((item) => [item.kind, item.reason, item.sourceId, item.place, item.detail].map(cell).join("\t"));
  return ["kind\treason\told id\twhere\tdetail", ...rows].join("\n") + "\n";
}

/** The add-ons nobody here has read, and why that matters. */
export function addonLines(addons: readonly Addon[]): string[] {
  if (addons.length === 0) return [];
  return ["", "check this first. a backup doesn't say what an add-on kept from visitors, and these could have hidden posts, links or pictures:",
    ...addons.map(({ name }) => `  ${name || "the backup has no list of its add-ons, so think back: did any of them hide things?"}`),
    "if one of them did, don't bring this backup in: what it hid would show. the import asks you about them before it sends anything."];
}

export function reportText({ summary, estimate, missing, addons }: DryRun): string {
  const reasons = new Map<string, number>();
  for (const item of missing) reasons.set(item.reason, (reasons.get(item.reason) ?? 0) + 1);
  const lines = [
    "dry run done. nothing was sent anywhere.", "",
    `would come over: ${summary.posts} posts and replies, ${summary.members} members, ${summary.places.length} boards, ${summary.images} pictures (${estimate.imageMb} MB)`,
    `time on the free plan: about ${estimate.days} day${estimate.days === 1 ? "" : "s"}, if the forum does nothing else heavy`,
    estimate.fits ? "size: fits in a new, empty forum" : `size: too big for the free database. about ${estimate.leftOutMb} MB of pictures would stay out, and they'd be listed`,
    `can't come over: ${missing.length} thing${missing.length === 1 ? "" : "s"}`,
    ...[...reasons].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `  ${count} x ${reason.replaceAll("_", " ")}`),
    ...addonLines(addons),
  ];
  return lines.join("\n") + "\n";
}

async function main(): Promise<number> {
  let args;
  try {
    args = parseArgs({ allowPositionals: true, options: { "old-site": { type: "string" }, list: { type: "string" } } });
  } catch {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  const [source, path, extra] = args.positionals;
  const known = SOURCES.find((name) => name === source);
  if (!known || !path || extra !== undefined) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  try {
    const run = await dryRun(known, await openAsBlob(path), args.values["old-site"]);
    process.stdout.write(reportText(run));
    if (args.values.list) {
      writeFileSync(args.values.list, missingTsv(run.missing));
      process.stdout.write(`the full list is in ${args.values.list}\n`);
    }
    return 0;
  } catch (error) {
    const cause = error instanceof BackupUnreadableError ? error.cause : error;
    process.stderr.write(`couldn't read that as a ${known} backup: ${cause instanceof Error ? cause.message : "unknown problem"}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
