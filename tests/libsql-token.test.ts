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

import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeKeys, mintToken } from "../scripts/libsql-token.ts";

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "libsql-token-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
}

test("makeKeys writes a PUBLIC KEY pem for sqld and a private key only the owner can read", () => {
  const dir = scratch();
  const { privatePath, publicPath } = makeKeys(dir);
  assert.match(readFileSync(publicPath, "utf8"), /^-----BEGIN PUBLIC KEY-----/);
  assert.match(readFileSync(privatePath, "utf8"), /^-----BEGIN PRIVATE KEY-----/);
  assert.equal(statSync(privatePath).mode & 0o077, 0);
  assert.throws(() => makeKeys(dir), /already exists/);
});

test("mintToken signs an EdDSA JWT that the public key verifies", () => {
  const { privatePath, publicPath } = makeKeys(scratch());
  const token = mintToken(readFileSync(privatePath, "utf8"), { now: 1_700_000_000 });
  const [header = "", payload = "", signature = ""] = token.split(".");
  assert.deepEqual(decode(header), { alg: "EdDSA", typ: "JWT" });
  assert.deepEqual(decode(payload), { a: "rw", iat: 1_700_000_000 });
  const ok = verify(null, Buffer.from(`${header}.${payload}`), createPublicKey(readFileSync(publicPath, "utf8")), Buffer.from(signature, "base64url"));
  assert.equal(ok, true);
});

test("mintToken can make a read-only token that expires", () => {
  const { privatePath } = makeKeys(scratch());
  const token = mintToken(readFileSync(privatePath, "utf8"), { readOnly: true, days: 30, now: 1_700_000_000 });
  assert.deepEqual(decode(token.split(".")[1] ?? ""), { a: "ro", iat: 1_700_000_000, exp: 1_700_000_000 + 30 * 86_400 });
  assert.throws(() => mintToken(readFileSync(privatePath, "utf8"), { days: 0 }), /days/);
});
