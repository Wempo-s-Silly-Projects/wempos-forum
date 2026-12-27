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

// The one-time key of `pnpm import:run`. The owner makes it on the import page,
// after agreeing to the same things, and the command sends it instead of
// signing in. It only sends one job's pieces, finishes that upload and starts
// it. It ends when the import starts, after a day, with the sign-in it was made
// in, and when its maker is banned or no longer the owner. The job keeps the
// key's hash, never the key.
import { assertNotBanned } from "../core/auth.js";
import { equalConstantTime, randomToken, sha256Hex } from "../core/crypto.js";
import { db, nowSeconds } from "../core/db.js";
import { rateLimit } from "../core/http.js";
import { isUploaded, latestJob } from "./jobs.js";
import { refuse } from "./refusals.js";

export const IMPORT_KEY_HEADER = "X-Import-Key";
const DAY_SECONDS = 86_400;

export async function newImportKey(sessionHash) {
  const key = randomToken();
  return { key, settings: { keyHash: await sha256Hex(key), keyUntil: nowSeconds() + DAY_SECONDS, keySession: sessionHash } };
}

export const hasImportKey = (request) => request.headers.has(IMPORT_KEY_HEADER);

async function opens(database, job, key) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(key) || !job || !isUploaded(job.source) || !["scanning", "scanned"].includes(job.status)) return false;
  const { keyHash, keyUntil, keySession, createdBy } = job.settings;
  if (keyUntil <= nowSeconds() || !equalConstantTime(await sha256Hex(key), keyHash)) return false;
  const maker = await database.prepare(
    "SELECT u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.id = ?",
  ).bind(keySession, nowSeconds(), createdBy).first();
  return maker?.role === "admin"; // what the table calls the owner
}

/** The job this request's key opens. Every no is the same no. */
export async function jobForKey(request, env) {
  await rateLimit(request, env, "write");
  const job = await latestJob(db(env));
  if (!(await opens(db(env), job, request.headers.get(IMPORT_KEY_HEADER) ?? ""))) {
    refuse(401, "import_key", "that key doesn't work (anymore). sign in, cancel this import on the import page and make a new command.");
  }
  await assertNotBanned(env, job.settings.createdBy);
  return job;
}
