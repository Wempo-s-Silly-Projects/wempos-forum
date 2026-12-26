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

// Keys and tokens for a self-hosted libSQL server (sqld), docs/self-host-libsql.md.
//   pnpm libsql:keys <dir>                       make jwt-private.pem + jwt-public.pem
//   pnpm libsql:token <jwt-private.pem> [--ro] [--days N]   print a client token
// sqld only gets the PUBLIC key (--auth-jwt-key-file). The private key and the
// tokens it signs are secrets: keep them out of git, chat and logs.
import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DAY_SECONDS = 86_400;

export interface KeyPaths {
  privatePath: string;
  publicPath: string;
}

export function makeKeys(dir: string): KeyPaths {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const privatePath = join(dir, "jwt-private.pem");
  const publicPath = join(dir, "jwt-public.pem");
  for (const path of [privatePath, publicPath]) {
    if (existsSync(path)) throw new Error(`${path} already exists; not overwriting a key`);
  }
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(privatePath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(publicPath, publicKey.export({ type: "spki", format: "pem" }), { mode: 0o644 });
  return { privatePath, publicPath };
}

export interface TokenOptions {
  readOnly?: boolean;
  days?: number;
  now?: number;
}

function part(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

// sqld reads `a` ("rw" or "ro") and an optional `exp`; no `a` would mean "rw".
export function mintToken(privatePem: string, options: TokenOptions = {}): string {
  if (options.days !== undefined && !(Number.isInteger(options.days) && options.days > 0)) {
    throw new Error("--days must be a whole number above 0");
  }
  const iat = options.now ?? Math.floor(Date.now() / 1000);
  const claims = {
    a: options.readOnly ? "ro" : "rw",
    iat,
    ...(options.days ? { exp: iat + options.days * DAY_SECONDS } : {}),
  };
  const input = `${part({ alg: "EdDSA", typ: "JWT" })}.${part(claims)}`;
  const signature = sign(null, Buffer.from(input), createPrivateKey(privatePem));
  return `${input}.${signature.toString("base64url")}`;
}

function main(argv: string[]): number {
  const [command, target, ...rest] = argv;
  if (command === "keys" && target) {
    const { publicPath } = makeKeys(resolve(target));
    process.stdout.write(`wrote ${publicPath} (give this one to sqld) and jwt-private.pem next to it (keep it secret)\n`);
    return 0;
  }
  if (command === "token" && target) {
    const daysAt = rest.indexOf("--days");
    const options: TokenOptions = { readOnly: rest.includes("--ro"), ...(daysAt >= 0 ? { days: Number(rest[daysAt + 1]) } : {}) };
    process.stdout.write(`${mintToken(readFileSync(target, "utf8"), options)}\n`);
    return 0;
  }
  process.stderr.write("usage: libsql-token.ts keys <dir> | token <jwt-private.pem> [--ro] [--days N]\n");
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
