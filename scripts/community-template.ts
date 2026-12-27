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

// Builds the tree behind the "Deploy to Cloudflare" button: the forum source
// with deploy/community's settings at its root instead of our own.
// Usage: node scripts/community-template.ts <new or empty output folder>

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { CONFIG, MANIFEST, SETTINGS_FILES, listHashes, type CommunityManifest, type Config } from "./community-rules.ts";

const UPSTREAM = "https://github.com/Wempo-s-Silly-Projects/wempos-forum";
const SOURCE = "deploy/community";

// Files that are ours alone: live-site settings and internal tooling.
const DROPPED = ["wrangler.toml", "wrangler.example.toml", ".team/", ".claude/", ".github/", SOURCE + "/"];

export function isCommunityFile(path: string): boolean {
  return !DROPPED.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry));
}

interface Manifest {
  version?: string;
  scripts?: Record<string, string>;
  [key: string]: unknown;
}

export function mergePackage(base: Manifest, patch: Manifest): Manifest {
  return { ...base, ...patch, scripts: { ...base.scripts, ...patch.scripts } };
}

function fillVar(config: string, name: string, value: string): string {
  const empty = `"${name}": ""`;
  if (!config.includes(empty)) throw new Error(`wrangler.jsonc has no empty ${name} to fill`);
  return config.replace(empty, () => `"${name}": ${JSON.stringify(value)}`);
}

export interface TemplateInput {
  readonly root: string;
  readonly out: string;
  // Tracked files of the checkout, relative to root.
  readonly files: readonly string[];
  // Full commit hash the tree is built from.
  readonly sha: string;
  // The branch it is published as; copies made from it update from it.
  readonly branch?: string | undefined;
}

export function buildCommunityTree({ root, out, files, sha, branch = "community" }: TemplateInput): void {
  if (existsSync(out) && readdirSync(out).length > 0) throw new Error("output folder is not empty: " + out);
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  for (const file of files.filter(isCommunityFile)) {
    mkdirSync(dirname(join(out, file)), { recursive: true });
    cpSync(join(root, file), join(out, file));
  }
  const manifest = JSON.parse(read("package.json")) as Manifest;
  const patch = JSON.parse(read(SOURCE + "/package.patch.json")) as Manifest;
  const packageJson = mergePackage(manifest, patch);
  writeFileSync(join(out, "package.json"), JSON.stringify(packageJson, null, 2) + "\n");

  // The source link must point at a commit that exists upstream: the copy's
  // own commits don't.
  const config = fillVar(
    fillVar(read(SOURCE + "/wrangler.jsonc"), "SOURCE_URL", `${UPSTREAM}/tree/${sha}`),
    "VERSION", manifest.version ?? "",
  );
  writeFileSync(join(out, CONFIG), config);
  // The button reads the secret names from this file name.
  writeFileSync(join(out, ".dev.vars.example"), read(SOURCE + "/dev-vars.example"));
  // The owner's guide is the copy's front page; ours is about this repository.
  writeFileSync(join(out, "README.md"), read(SOURCE + "/README.md"));
  const rewrite = (path: string, change: (text: string) => string) => {
    if (files.includes(path)) writeFileSync(join(out, path), change(read(path)));
  };
  rewrite("docs/self-hosting.md", (text) => text.replaceAll(`../${SOURCE}/README.md`, "../README.md"));
  // With pruning on, every pnpm install drops entries that aged out. In a copy
  // that would look like the owner's own edit and block an update to the file.
  rewrite("pnpm-workspace.yaml", (text) => text.replace(/^(\w+ExcludePrune): true$/gm, "$1: false"));
  packBotCheck(root, out);

  const community: Omit<CommunityManifest, "files"> & { readonly files: readonly string[] } = {
    branch,
    commit: sha,
    version: manifest.version ?? "",
    files: listHashes(hashTree(out)),
    settings: { [CONFIG]: parseTemplateConfig(config), "package.json": packageJson },
  };
  writeFileSync(join(out, MANIFEST), JSON.stringify(community, null, 1) + "\n");
}

// deploy/community/wrangler.jsonc uses whole-line comments only (tested).
const parseTemplateConfig = (text: string): Config => JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")) as Config;

// The compiled bot check rides along, so a copy's build needs no Go and is
// done sooner. Without a local build the copy compiles it itself.
function packBotCheck(root: string, out: string): void {
  const build = join(root, "anubis", "build");
  // Never the binary without its licence notices.
  if (!["stamp", "NOTICES.txt"].every((name) => existsSync(join(build, name)))) return;
  const packed = join(out, "anubis", "prebuilt");
  mkdirSync(packed, { recursive: true });
  writeFileSync(join(packed, "anubis.wasm.gz"), gzipSync(readFileSync(join(build, "anubis.wasm")), { level: 9 }));
  for (const name of ["wasm_exec.js", "stamp", "NOTICES.txt"]) cpSync(join(build, name), join(packed, name));
}

// Every file's SHA-256, except the settings files, which updates merge.
function hashTree(out: string): Record<string, string> {
  return Object.fromEntries(readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(out, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => !SETTINGS_FILES.includes(path))
    .sort()
    .map((path) => [path, createHash("sha256").update(readFileSync(join(out, path))).digest("hex")]));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error("usage: node scripts/community-template.ts <output folder> [branch it is published as]");
    process.exit(1);
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  buildCommunityTree({
    root,
    out: resolve(target),
    files: git("ls-files", "-z").split("\0").filter(Boolean),
    sha: git("rev-parse", "HEAD").trim(),
    branch: process.argv[3],
  });
  console.log("community tree written to " + resolve(target));
}
