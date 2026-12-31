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

// The two steps only wrangler can do: bundle and upload a version, and apply
// crons and routes. Everything else talks to the API directly.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isRecord } from "./api.js";
import { lastLines } from "./scrub.js";
import { requireVersionId } from "./shapes.js";

const UPLOAD_TIMEOUT_MS = 8 * 60_000;
const TRIGGERS_TIMEOUT_MS = 3 * 60_000;
// Cloudflare allows 512 bytes for a version message.
const MAX_MESSAGE_CHARS = 120;
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Called through node, not pnpm: `pnpm exec` can rewrite pnpm-workspace.yaml.
async function wrangler(ctx, args, timeoutMs, outputFile) {
  const command = `wrangler ${args.slice(0, 2).join(" ")}`;
  const token = await ctx.token();
  if (!token) throw new Error(`${command}: there is no API token`);
  ctx.scrubber.add(token);
  const bin = join(ctx.root, "node_modules", "wrangler", "bin", "wrangler.js");
  // An empty --env is wrangler's way to say "the top level".
  const result = await ctx.run(process.execPath, [bin, ...args, `--env=${ctx.env ?? ""}`], {
    cwd: ctx.root,
    timeoutMs,
    env: {
      ...ctx.processEnv,
      CLOUDFLARE_API_TOKEN: token,
      CLOUDFLARE_ACCOUNT_ID: ctx.accountId,
      // Either would quietly point wrangler at another Worker.
      CLOUDFLARE_ENV: undefined,
      WRANGLER_CI_OVERRIDE_NAME: undefined,
      WRANGLER_OUTPUT_FILE_DIRECTORY: undefined,
      WRANGLER_OUTPUT_FILE_PATH: outputFile,
      WRANGLER_SEND_METRICS: "false",
      CI: "true",
      NO_COLOR: "1",
      FORCE_COLOR: undefined,
    },
  });
  if (result.timedOut) throw new Error(`${command} took longer than ${timeoutMs / 1000} s and was stopped`);
  const output = ctx.scrubber.clean(result.output);
  if (result.code !== 0) throw new Error(`${command} failed (exit ${result.code ?? "none"}):\n${lastLines(output)}`);
  return output;
}

// WRANGLER_OUTPUT_FILE_PATH gets one JSON object per line; a dry run writes
// the same entry with version_id null.
export function uploadedVersionId(jsonLines) {
  const ids = [];
  for (const line of jsonLines.split("\n")) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (isRecord(entry) && entry.type === "version-upload" && typeof entry.version_id === "string") ids.push(entry.version_id);
  }
  const [id] = ids;
  if (id === undefined || ids.length > 1) throw new Error(`wrangler reported ${ids.length} uploaded versions instead of one`);
  return requireVersionId(id);
}

async function withOutputFile(use) {
  const folder = await mkdtemp(join(tmpdir(), "release-"));
  try {
    return await use(join(folder, "wrangler.jsonl"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export function uploadArgs({ commit, message, vars }) {
  const names = Object.keys(vars);
  if (names.some((name) => !VAR_NAME.test(name))) throw new Error("a var for this upload has a name wrangler can't take");
  return [
    "versions", "upload",
    // Keeps vars set in the dashboard. Cloudflare copies them, and the
    // secrets, from the newest *uploaded* version, which isn't always the live
    // one: compare version() with the live version before sending traffic.
    // https://developers.cloudflare.com/workers/observability/errors/#inherit-binding-errors-10057
    "--keep-vars",
    `--tag=${commit}`,
    `--message=${message.slice(0, MAX_MESSAGE_CHARS)}`,
    ...names.map((name) => `--var=${name}:${vars[name] ?? ""}`),
  ];
}

export async function uploadVersion(ctx, options) {
  return await withOutputFile(async (path) => {
    await wrangler(ctx, uploadArgs(options), UPLOAD_TIMEOUT_MS, path);
    return uploadedVersionId(await readFile(path, "utf8").catch(() => ""));
  });
}

// Bundles exactly what uploadVersion() would send. Wrangler gets a made-up token
// (it wins over a login on this computer), so even a dry run that isn't one
// couldn't upload. Returns wrangler's line about the size.
export async function buildOnly(ctx, options) {
  const processEnv = { ...ctx.processEnv, CLOUDFLARE_API_KEY: undefined, CLOUDFLARE_EMAIL: undefined };
  const output = await withOutputFile((path) =>
    wrangler({ ...ctx, processEnv, token: () => "a-dry-run-has-no-token" }, [...uploadArgs(options), "--dry-run"], UPLOAD_TIMEOUT_MS, path));
  return output.split("\n").find((line) => line.startsWith("Total Upload:"))?.trim() ?? "bundled";
}

export async function deployTriggers(ctx) {
  await withOutputFile((path) => wrangler(ctx, ["triggers", "deploy"], TRIGGERS_TIMEOUT_MS, path));
}
