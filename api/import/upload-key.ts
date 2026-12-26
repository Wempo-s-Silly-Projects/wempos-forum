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

// The one-time key behind `pnpm import:run`. The owner makes it on the import
// page (after ticking the same agreements); the command sends it in the
// X-Import-Key header instead of a sign-in. It opens exactly one job, only to
// send that job's pieces, finish and start it. It stops working when the
// import starts, after a day, when the sign-in it was made with ends (sign
// out, sign out everywhere, a new password), or when its maker is banned or
// no longer the owner. The job keeps the key's SHA-256, never the key.
import { assertNotBanned } from "../core/auth.ts";
import { randomToken, sha256Hex } from "../core/crypto.ts";
import { forumDb } from "../core/forum-db.ts";
import { HttpError, rateLimit } from "../core/http.ts";
import { isStagedSource, loadLatestJob, type JobRow } from "./jobs-store.ts";

export const IMPORT_KEY_HEADER = "X-Import-Key";
const KEY_SECONDS = 24 * 60 * 60;
const KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export interface NewKey { readonly key: string; readonly settings: { readonly keyHash: string; readonly keyUntil: number; readonly keySession: string } }

export async function newImportKey(nowS: number, sessionHash: string): Promise<NewKey> {
  const key = randomToken();
  return { key, settings: { keyHash: await sha256Hex(key), keyUntil: nowS + KEY_SECONDS, keySession: sessionHash } };
}

export const hasImportKey = (request: Request): boolean => request.headers.has(IMPORT_KEY_HEADER);

/** The job this request's key opens. Every refusal reads the same. */
export async function jobForKey(request: Request, env: Env): Promise<JobRow> {
  await rateLimit(request, env, "write", "");
  const refused = (): HttpError => {
    const message = "that key doesn't work (anymore). sign in, cancel this import on the import page and make a new command.";
    return new HttpError(401, message, {}, { error: message, code: "import_key" });
  };
  const key = request.headers.get(IMPORT_KEY_HEADER) ?? "";
  if (!KEY_SHAPE.test(key)) throw refused();
  const db = forumDb(env);
  const job = await loadLatestJob(db);
  const open = job && isStagedSource(job.source) && (job.status === "scanning" || job.status === "scanned");
  const now = Math.floor(Date.now() / 1000);
  if (!open || !job.settings.keyHash || job.settings.keyUntil <= now) throw refused();
  if ((await sha256Hex(key)) !== job.settings.keyHash) throw refused();
  const maker = await db.prepare(
    "SELECT u.role FROM sessions AS s JOIN users AS u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.id = ?",
  ).bind(job.settings.keySession, now, job.settings.createdBy).first<{ role: unknown }>();
  // 'admin' in the table is the owner (publicRole in core/auth.ts).
  if (maker?.role !== "admin") throw refused();
  await assertNotBanned(env, job.settings.createdBy);
  return job;
}
