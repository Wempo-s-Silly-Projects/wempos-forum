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

// Makes the VAPID key pair phone notifications need (api/push.ts,
// docs/push-notifications.md):
//   pnpm vapid:keys [dir]     (dir defaults to .vapid/, git-ignored)
// Writes public.txt and private.txt (mode 600) and prints the wrangler
// commands that feed each file to `wrangler secret put` on stdin. The
// private key is never printed: keep the folder out of git, chat and logs,
// and delete it once both secrets are in.
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface VapidFiles {
  publicKey: string;
  publicPath: string;
  privatePath: string;
}

const b64url = (buffer: Buffer): string => buffer.toString("base64url");

export function makeVapidKeys(dir: string): VapidFiles {
  const publicPath = join(dir, "public.txt");
  const privatePath = join(dir, "private.txt");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" });
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-65); // 0x04 || x || y
  const publicB64 = b64url(Buffer.from(raw));
  // "wx" refuses an existing file in the same step that makes it.
  try {
    writeFileSync(privatePath, String(jwk.d), { mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(privatePath + " already exists; move it away first (never overwrite a live key).", { cause: error });
  }
  writeFileSync(publicPath, publicB64, { mode: 0o644 });
  return { publicKey: publicB64, publicPath, privatePath };
}

export function instructions(files: VapidFiles): string {
  return [
    "VAPID keys made. Public key (safe to share): " + files.publicKey,
    "",
    "Put them on the live Worker (each value goes in on stdin, never as an argument):",
    "  pnpm exec wrangler secret put VAPID_PUBLIC_KEY < " + files.publicPath,
    "  pnpm exec wrangler secret put VAPID_PRIVATE_KEY < " + files.privatePath,
    "  printf '%s' 'mailto:you@example.com' | pnpm exec wrangler secret put VAPID_SUBJECT",
    "Beta: add --env beta to each. Local dev: copy the three into .dev.vars.",
    "",
    "Then delete " + files.privatePath + " (keep a copy in your password manager:",
    "a new key pair means every member has to turn notifications on again).",
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? ".vapid");
  try {
    process.stdout.write(instructions(makeVapidKeys(dir)) + "\n");
  } catch (error) {
    process.stderr.write(String((error as Error).message ?? error) + "\n");
    process.exitCode = 1;
  }
}
