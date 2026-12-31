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

// Puts this branch on its own Preview URL under the BETA Worker:
//
//   pnpm run preview:beta
//
// Cloudflare gives every Preview its own Durable Object namespaces as soon as
// the config has Durable Object migrations, and the free plan stops at 100 for
// the whole account. On 2026-12-26 the Previews had 98 of them, so nothing new
// could deploy. Previews therefore go up without Durable Objects: no Anubis
// (they sit behind Cloudflare Access) and no live connection (the pages poll).
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { experimental_readRawConfig } from "wrangler";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// Next to wrangler.toml, because the paths in it are relative to the file.
const CONFIG = ".wrangler-preview.json";
const DURABLE = new Set(["migrations", "durable_objects"]);

const isSettings = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const withoutDurable = (settings) =>
  Object.fromEntries(Object.entries(settings).filter(([key]) => !DURABLE.has(key)));

// The config without Durable Objects, at the top and in every environment.
export function previewConfig(config) {
  const environments = isSettings(config["env"]) ? Object.entries(config["env"]) : [];
  return {
    ...withoutDurable(config),
    env: Object.fromEntries(environments.map(([name, value]) => {
      if (!isSettings(value)) return [name, value];
      const previews = value["previews"];
      return [name, { ...withoutDurable(value), ...(isSettings(previews) ? { previews: withoutDurable(previews) } : {}) }];
    })),
  };
}

function main() {
  // This branch has its own site, beta2. A Preview would share beta's database.
  if (process.env["WORKERS_CI_BRANCH"] === "pnpm-13") {
    process.stdout.write("no Preview for pnpm-13: it goes to beta2.wempos-forum.com\n");
    return;
  }
  const run = (command, args) => { execFileSync(command, args, { cwd: ROOT, stdio: "inherit" }); };
  // The Worker still imports Anubis, so the bundle needs the file, but no
  // Preview ever starts it: a placeholder saves a minute of compiling.
  run(process.execPath, [join("scripts", "build-anubis.js"), "--placeholder"]);
  const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  const { rawConfig } = experimental_readRawConfig({ config: join(ROOT, "wrangler.toml") });
  const file = join(ROOT, CONFIG);
  writeFileSync(file, JSON.stringify(previewConfig({ ...rawConfig })));
  try {
    run("pnpm", ["exec", "wrangler", "preview", "--env", "beta", "--config", CONFIG, "--var", `COMMIT_SHA:${commit}`, ...process.argv.slice(2)]);
  } finally {
    rmSync(file, { force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
