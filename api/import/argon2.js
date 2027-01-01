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

// Old passwords kept as argon2: phpBB 3.3's usual kind, some vBulletin 5,
// WoltLab and Flarum. It fills 64 MB and takes the better part of a second, far
// past the 10 ms a free Worker gets. So it runs in the Durable Object class the
// forum already has (30 s, see api/core/anubis.js), in an object of its own.
//
// The settings are PHP's: https://www.php.net/password_hash and phpBB's
// passwords/driver/argon2i.php, read 2026-12-31. A row that asks for more work
// or memory than those can't be checked here.
import { Buffer } from "node:buffer";
import { equalConstantTime } from "../core/crypto.js";
import { HttpError } from "../core/errors.js";

/** The path only our own Worker can ask the object for: visitors' requests always reach it under /.within.website/. */
export const ARGON2_PATH = "/internal/argon2";
export const ARGON2_NAME = "old-passwords";
const MAX_KIB = 65_536;
const MAX_WORK = MAX_KIB * 8;
const MAX_LANES = 8;
// One takes under a second, but they stand in one line.
const WAIT_MS = 10_000;
const ROW = /^\$(argon2id|argon2i)\$v=19\$m=(\d{1,7}),t=(\d{1,3}),p=(\d{1,2})\$([A-Za-z0-9+/]{11,86})\$([A-Za-z0-9+/]{16,86})$/;

function readRow(hash) {
  const [, kind, m, t, p, salt, expected] = ROW.exec(hash) ?? [];
  const row = { kind, m: Number(m), t: Number(t), p: Number(p), salt, expected };
  return kind && row.t >= 1 && row.p >= 1 && row.p <= MAX_LANES && row.m >= 8 * row.p && row.m <= MAX_KIB && row.m * row.t <= MAX_WORK ? row : null;
}

/** Runs inside the object: does one of these inputs (base64) give this hash? */
export async function argon2InObject(request) {
  const { hash, inputs } = await request.json();
  const row = readRow(hash);
  if (!row) return new Response(null, { status: 400 });
  // Loaded here, so no other request pays for it.
  const kinds = await import("@noble/hashes/argon2.js");
  const expected = Buffer.from(row.expected, "base64");
  const salt = Buffer.from(row.salt, "base64");
  const ok = inputs.some((input) => {
    const made = kinds[row.kind](Buffer.from(input, "base64"), salt, { m: row.m, t: row.t, p: row.p, dkLen: expected.length });
    return equalConstantTime(Buffer.from(made).toString("hex"), expected.toString("hex"));
  });
  return Response.json({ ok });
}

/** Is one of these passwords (bytes) behind this row? Null when that can't be checked here: a broken row, one that asks too much, or no object. */
export async function checkArgon2(env, hash, inputs) {
  const object = readRow(hash) && env?.ANUBIS?.getByName(ARGON2_NAME);
  if (!object) return null;
  try {
    const reply = await object.fetch(new Request(`http://forum${ARGON2_PATH}`, {
      method: "POST", signal: AbortSignal.timeout(WAIT_MS), body: JSON.stringify({ hash, inputs: inputs.map((input) => Buffer.from(input).toString("base64")) }),
    }));
    if (reply.ok) return (await reply.json()).ok === true;
  } catch (error) {
    // Only the kind of error: no password may reach a log.
    console.warn("an old argon2 password could not be checked:", error instanceof Error ? error.name : "error");
  }
  throw new HttpError(503, "we couldn't check your old password just now. try again in a minute?");
}
