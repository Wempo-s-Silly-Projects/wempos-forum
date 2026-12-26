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

// Builds the release commit, locally. It never pushes anything.
//
//   node scripts/release/prepare.ts [--version 5.1XTENDED] [--trailer "Key: value"]
//        [--drop <path>] [--no-fetch] [--root <checkout>]
//
// Until 6.0, production gets everything on development under its own version
// name. The commit's parents are production and development; its files are
// development's, except the top-level VERSION in wrangler.toml, the generated
// worker-configuration.d.ts and production's CHANGELOG.md release sections.
// It's made in a throwaway worktree, so the current checkout isn't touched.
//
// Files that were changed on production alone would be undone by a release.
// Bring them to development first, or name each one with --drop.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { REQUIRED_CHECKS } from "./gate/apps.ts";
import { newEntries, releaseChangelog, type Entry } from "./gate/changelog.ts";
import { createGit, filesChanged, isAncestor, mustGit, readAt, type Git } from "./gate/git.ts";
import { lintNew, newMigrations } from "./gate/migrations.ts";
import {
  CHANGELOG, CONFIG, generateTypes, productionOnly, RELEASE_FILES, releaseConfig, topLevelVersion, type GenerateTypes,
} from "./gate/release-files.ts";
import { readToml, type ReadToml } from "./gate/toml.ts";
import { migrationFolders } from "./gate/worker-config.ts";
import { describeFinding, type Finding } from "./migration-rules.ts";

export interface PrepareOptions {
  readonly root: string;
  // Defaults to the version production has now.
  readonly version?: string;
  // Extra last lines for the commit message, like "Reviewed-by: Name".
  readonly trailers?: readonly string[];
  // Production-only changes to give up, by path.
  readonly drop?: readonly string[];
  readonly fetch?: boolean;
}

export interface PrepareDeps {
  readonly git: Git;
  readonly readToml: ReadToml;
  readonly generateTypes: GenerateTypes;
  readonly today: () => string;
}

export interface Prepared {
  readonly commit: string;
  readonly production: string;
  readonly development: string;
  readonly version: string;
  // Compared with development: these files and no others.
  readonly changed: readonly string[];
  // "<short sha> <subject>", newest first, merges left out.
  readonly commits: readonly string[];
  readonly migrations: readonly string[];
  readonly findings: readonly Finding[];
  readonly changelog: readonly Entry[];
  readonly dropped: readonly string[];
  // Required workflows a push to release/** doesn't start by itself.
  readonly dispatch: readonly string[];
}

const PRODUCTION = "refs/remotes/origin/production";
const DEVELOPMENT = "refs/remotes/origin/development";
const TRAILER = /^[A-Za-z][A-Za-z-]*: \S.*$/;
const SHORT = 8;

interface Plan {
  readonly production: string;
  readonly development: string;
  readonly version: string;
  readonly entries: readonly Entry[];
  readonly migrations: readonly string[];
  readonly dropped: readonly string[];
}

async function branches(git: Git, fetch: boolean): Promise<{ production: string; development: string }> {
  if (fetch) await mustGit(git, ["fetch", "--quiet", "origin", `+refs/heads/production:${PRODUCTION}`, `+refs/heads/development:${DEVELOPMENT}`]);
  const tip = async (ref: string): Promise<string> => (await mustGit(git, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();
  const [production, development] = [await tip(PRODUCTION), await tip(DEVELOPMENT)];
  if (await isAncestor(git, development, production)) throw new Error("production already has everything on development");
  return { production, development };
}

async function checkDropped(git: Git, production: string, development: string, drop: readonly string[]): Promise<readonly string[]> {
  const lost = await productionOnly(git, production, development);
  const kept = lost.filter((path) => !drop.includes(path));
  if (kept.length) {
    throw new Error(`these were changed on production alone, and this release would undo it: ${kept.join(", ")}. `
      + "Bring the changes to development first, or give one up with --drop <path>");
  }
  const strays = drop.filter((path) => !lost.includes(path));
  if (strays.length) throw new Error(`--drop ${strays.join(", ")}: nothing to give up there`);
  return lost;
}

async function plan(options: PrepareOptions, deps: PrepareDeps): Promise<Plan> {
  const { git } = deps;
  const { production, development } = await branches(git, options.fetch ?? true);
  const dropped = await checkDropped(git, production, development, options.drop ?? []);
  const base = (await mustGit(git, ["merge-base", production, development])).trim();
  const version = options.version ?? topLevelVersion(await deps.readToml(await readAt(git, production, CONFIG)));
  const [ours, released, live] = await Promise.all([development, base, production].map((at) => readAt(git, at, CHANGELOG)));
  const folders = migrationFolders(await deps.readToml(await readAt(git, development, CONFIG)));
  const migrations = (await Promise.all(folders.map((folder) => newMigrations(git, development, production, folder)))).flat();
  return { production, development, version, dropped, migrations, entries: newEntries(ours ?? "", released ?? "", live ?? "") };
}

function message({ version, development, migrations, dropped }: Plan, trailers: readonly string[]): string {
  const bad = trailers.find((trailer) => !TRAILER.test(trailer));
  if (bad !== undefined) throw new Error(`"${bad}" isn't a trailer; write it as "Key: value"`);
  const body = [
    "Everything on development, under production's version name.",
    migrations.length ? `New migrations: ${migrations.join(", ")}.` : "No new migrations.",
    ...(dropped.length ? [`Production-only changes given up: ${dropped.join(", ")}.`] : []),
  ];
  const parts = [`release: ${version} (development ${development.slice(0, SHORT)})`, body.join("\n"), ...(trailers.length ? [trailers.join("\n")] : [])];
  return `${parts.join("\n\n")}\n`;
}

async function writeRelease(folder: string, { production, version, entries }: Plan, deps: PrepareDeps): Promise<void> {
  const config = await readFile(join(folder, CONFIG), "utf8");
  await writeFile(join(folder, CONFIG), await releaseConfig(deps.readToml, config, version));
  const live = await readAt(deps.git, production, CHANGELOG);
  await writeFile(join(folder, CHANGELOG), releaseChangelog(live, version, deps.today(), entries));
  await deps.generateTypes(folder);
}

// In a worktree of its own, which is gone afterwards, whatever happens.
async function commitRelease(chosen: Plan, text: string, deps: PrepareDeps): Promise<string> {
  const { git } = deps;
  const { production, development } = chosen;
  const parent = await mkdtemp(join(tmpdir(), "release-prepare-"));
  const folder = join(parent, "worktree");
  try {
    await mustGit(git, ["-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", folder, development]);
    await writeRelease(folder, chosen, deps);
    await mustGit(git, ["-C", folder, "add", "--", ...RELEASE_FILES]);
    const tree = (await mustGit(git, ["-C", folder, "write-tree"])).trim();
    return (await mustGit(git, ["commit-tree", tree, "-p", production, "-p", development, "-F", "-"], { input: text })).trim();
  } finally {
    await git(["worktree", "remove", "--force", folder]);
    await rm(parent, { recursive: true, force: true });
    await git(["worktree", "prune"]);
  }
}

async function notStartedByPush(git: Git, commit: string): Promise<readonly string[]> {
  const workflows = REQUIRED_CHECKS.forum.map(({ workflow }) => workflow);
  const starts = await Promise.all(workflows.map(async (path) => (await git(["cat-file", "blob", `${commit}:${path}`])).stdout.includes("release/**")));
  return workflows.filter((_, at) => !starts[at]);
}

export async function prepareRelease(options: PrepareOptions, overrides: Partial<PrepareDeps> = {}): Promise<Prepared> {
  const deps: PrepareDeps = {
    git: createGit(options.root), readToml, generateTypes: generateTypes(options.root),
    today: () => new Date().toISOString().slice(0, 10), ...overrides,
  };
  const { git } = deps;
  const chosen = await plan(options, deps);
  const { production, development } = chosen;
  const commit = await commitRelease(chosen, message(chosen, options.trailers ?? []), deps);
  const changed = await filesChanged(git, development, commit);
  const strays = changed.filter((path) => !RELEASE_FILES.includes(path));
  if (strays.length || !changed.includes(CONFIG)) throw new Error(`the release commit came out wrong; changed files: ${changed.join(", ") || "none"}`);
  const log = await mustGit(git, ["log", "--no-merges", `--abbrev=${SHORT}`, "--format=%h %s", `${production}..${development}`]);
  const folders = migrationFolders(await deps.readToml(await readAt(git, commit, CONFIG)));
  const findings = (await Promise.all(folders.map((folder) => lintNew(git, commit, production, folder)))).flat();
  const { version, migrations, entries, dropped } = chosen;
  return {
    commit, production, development, version, changed, migrations, findings, dropped, changelog: entries,
    commits: log.split("\n").filter(Boolean), dispatch: await notStartedByPush(git, commit),
  };
}

function block(title: string, lines: readonly string[]): string {
  return `${title} (${lines.length})\n${lines.map((line) => `  ${line}\n`).join("") || "  none\n"}`;
}

export function nextSteps({ commit, migrations, dispatch }: Prepared): string {
  const short = commit.slice(0, SHORT);
  const folder = `../release-${short}`;
  return `Next, in this order:

  # 1. let GitHub check this exact commit (a release/ branch ships nothing)
  git push origin ${commit}:refs/heads/release/${short}
${dispatch.map((workflow) => `  gh workflow run ${basename(workflow)} --ref release/${short}\n`).join("")}
  # 2. a clean checkout of it, and the gate
  git worktree add --detach ${folder} ${commit}
  cd ${folder} && pnpm install --frozen-lockfile
  node scripts/release/gate.ts ${commit} --wait 45

STOP. Everything from here changes the live site and needs Wempo's OK in his
own words. A green gate isn't that OK.
${migrations.length ? "\n  # 3. the new migrations, checked by name before and after (docs/release-checklist.md)\n" : ""}
  # ${migrations.length ? 4 : 3}. Workers Builds ships whatever production points at, right after this push
  git push origin ${commit}:refs/heads/production
`;
}

export function formatPrepared(prepared: Prepared): string {
  const { commit, version, production, development, commits, migrations, findings, changelog, dropped, changed } = prepared;
  const rulings = findings.filter(({ level }) => level !== "safe").map(describeFinding);
  const notes = changelog.map(({ heading, text }) => `${heading || "-"}: ${text.replace(/\s+/g, " ")}`);
  return [
    `release commit ${commit}\n  ${version}: production ${production.slice(0, SHORT)} + development ${development.slice(0, SHORT)}\n`
      + `  differs from development in: ${changed.join(", ")}\n  not pushed anywhere\n`,
    block("New commits", commits),
    block("New migrations", migrations),
    block("Migration rules: warnings and stops", rulings),
    block("New changelog entries", notes),
    ...(dropped.length ? [block("Production-only changes this release undoes", dropped)] : []),
    nextSteps(prepared),
  ].join("\n");
}

async function runCli(args: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...args], allowNegative: true,
    options: {
      version: { type: "string" }, root: { type: "string" }, fetch: { type: "boolean", default: true },
      trailer: { type: "string", multiple: true, default: [] }, drop: { type: "string", multiple: true, default: [] },
    },
  });
  const root = resolve(values.root ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."));
  const prepared = await prepareRelease({
    root, trailers: values.trailer, drop: values.drop, fetch: values.fetch, ...(values.version === undefined ? {} : { version: values.version }),
  });
  process.stdout.write(formatPrepared(prepared));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await runCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`no release commit: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
