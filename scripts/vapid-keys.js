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

// Makes the key pair phone notifications need (docs/push-notifications.md):
//   pnpm vapid:keys [folder]     (.vapid/ when you name none, git-ignored)
// It writes public.txt and private.txt and prints the commands that hand each
// to the Worker. The private key is never printed.
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OWNER_ONLY_FOLDER = 0o700;
const OWNER_ONLY_FILE = 0o600;

/** Never over keys that are there: with new ones every member has to turn notifications on again. */
export function makeVapidKeys(folder) {
  const files = { publicPath: join(folder, "public.txt"), privatePath: join(folder, "private.txt") };
  const { x, y, d } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]); // 4: both halves follow
  const publicKey = point.toString("base64url");
  mkdirSync(folder, { recursive: true, mode: OWNER_ONLY_FOLDER });
  try {
    writeFileSync(files.privatePath, d, { mode: OWNER_ONLY_FILE, flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error(`${files.privatePath} already exists; move it away first (never overwrite a live key).`, { cause: error });
  }
  writeFileSync(files.publicPath, publicKey);
  return { publicKey, ...files };
}

export const instructions = ({ publicKey, publicPath, privatePath }) => `VAPID keys made. Public key (safe to share): ${publicKey}

Put them on the live Worker (each value goes in on stdin, never as an argument):
  pnpm exec wrangler secret put VAPID_PUBLIC_KEY < ${publicPath}
  pnpm exec wrangler secret put VAPID_PRIVATE_KEY < ${privatePath}
  printf '%s' 'mailto:you@example.com' | pnpm exec wrangler secret put VAPID_SUBJECT
Beta: add --env beta to each. Local dev: copy the three into your local variables file.

Then delete ${privatePath} (keep a copy in your password manager:
a new key pair means every member has to turn notifications on again).
`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(instructions(makeVapidKeys(resolve(process.argv[2] ?? ".vapid"))));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
