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
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
}

export function buildCommunityTree({ root, out, files, sha }: TemplateInput): void {
  if (existsSync(out) && readdirSync(out).length > 0) throw new Error("output folder is not empty: " + out);
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  for (const file of files.filter(isCommunityFile)) {
    mkdirSync(dirname(join(out, file)), { recursive: true });
    cpSync(join(root, file), join(out, file));
  }
  const manifest = JSON.parse(read("package.json")) as Manifest;
  const patch = JSON.parse(read(SOURCE + "/package.patch.json")) as Manifest;
  writeFileSync(join(out, "package.json"), JSON.stringify(mergePackage(manifest, patch), null, 2) + "\n");

  // The source link must point at a commit that exists upstream: the copy's
  // own commits don't.
  const config = fillVar(
    fillVar(read(SOURCE + "/wrangler.jsonc"), "SOURCE_URL", `${UPSTREAM}/tree/${sha}`),
    "VERSION", manifest.version ?? "",
  );
  writeFileSync(join(out, "wrangler.jsonc"), config);
  // The button reads the secret names from this file name.
  writeFileSync(join(out, ".dev.vars.example"), read(SOURCE + "/dev-vars.example"));
  writeFileSync(join(out, "COMMUNITY-README.md"), read(SOURCE + "/README.md"));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error("usage: node scripts/community-template.ts <output folder>");
    process.exit(1);
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  buildCommunityTree({
    root,
    out: resolve(target),
    files: git("ls-files", "-z").split("\0").filter(Boolean),
    sha: git("rev-parse", "HEAD").trim(),
  });
  console.log("community tree written to " + resolve(target));
}
