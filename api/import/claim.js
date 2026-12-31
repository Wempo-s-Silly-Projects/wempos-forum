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

// Old members getting their account back. The owner makes a link for one
// imported account, and whoever opens it picks a password. It works for every
// kind of import, and needs nothing from the old password.
//
//   GET  /api/admin/import/members?q=                       accounts nobody claimed yet
//   POST /api/admin/import/claim-link { jobId, sourceId }   a link, good for 14 days, once
//   POST /api/auth/claim { token, password }                the member's side
//
// The token is <job>.<old id>.<end>.<random>. The database keeps only its hash,
// which covers the end date too, and a new link replaces the last one. Bots, the
// shared "former member" and anyone made staff since can't be claimed. Claiming
// signs nobody in: the sign-in after it checks bans and 2FA, as always.
//
// Members of a packed forum (api/packed) have no import job. Their job is 0 and
// their old id is the one kept for them here.
import { assertNetworkNotBanned, requireAdmin, requireCsrf } from "../core/auth.js";
import { base64Url, fromBase64Url, randomToken, sha256Hex } from "../core/crypto.js";
import { db, nowSeconds, rows, wroteRow } from "../core/db.js";
import { fail, HttpError, json, rateLimit, readJson } from "../core/http.js";
import { assertPasswordPolicy } from "../core/password-policy.js";
import { hashPassword, isValidPassword } from "../core/passwords.js";
import { routesFrom } from "../core/routes.js";
import { siteOrigin } from "../core/site.js";
import { claimPacked, findUnclaimed, packedClaimant, savePackedLink } from "../packed/members.js";
import { startOwnerWrite } from "./owner.js";
import { FORMER_MEMBER, NO_PASSWORD } from "./writer.js";

const LINK_SECONDS = 14 * 86_400;
const MAX_FOUND = 20;
const PACKED_JOB = 0;
const TOKEN = /^(\d{1,12})\.([A-Za-z0-9_-]{1,300})\.(\d{10,11})\.[A-Za-z0-9_-]{20,64}$/;

// Someone who was anonymised has a row of their own, but it leads to the shared
// account. So this looks at the account, not at the row.
const CLAIMABLE = `m.is_bot = 0 AND u.role = 'member' AND u.password_hash = '${NO_PASSWORD}' AND NOT EXISTS (` +
  `SELECT 1 FROM import_members f WHERE f.job_id = m.job_id AND f.source_id = '${FORMER_MEMBER}' AND f.user_id = m.user_id)`;

const badLink = () => { throw new HttpError(400, "that link expired or was already used. ask for a new one."); };

/** { jobId, sourceId, expiresAt }, or null. */
export function parseClaimToken(token) {
  const [, jobId, id, expiresAt] = typeof token === "string" && token.length <= 400 ? TOKEN.exec(token) ?? [] : [];
  try {
    const sourceId = id && new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(id));
    return sourceId ? { jobId: Number(jobId), sourceId, expiresAt: Number(expiresAt) } : null;
  } catch {
    return null;
  }
}

async function unclaimed(request, env) {
  await requireAdmin(request, env, false);
  const wanted = (new URL(request.url).searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 24);
  const found = wanted ? await rows(db(env).prepare(
    "SELECT m.job_id, m.source_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id " +
      `WHERE ${CLAIMABLE} AND instr(u.username_key, ?) > 0 ORDER BY u.username_key LIMIT ${MAX_FOUND}`,
  ).bind(wanted)) : [];
  const packed = await findUnclaimed(env, wanted);
  return json({ members: [
    ...found.map((row) => ({ jobId: Number(row.job_id), sourceId: String(row.source_id), username: String(row.username) })),
    ...packed.map(({ id, username }) => ({ jobId: PACKED_JOB, sourceId: String(id), username })),
  ] });
}

async function saveLink(env, { jobId, sourceId, codeHash, expiresAt }) {
  if (jobId === PACKED_JOB) return savePackedLink(env, { sourceId, codeHash, expiresAt });
  return wroteRow(await db(env).prepare(
    "UPDATE import_members AS m SET claim_code_hash = ? WHERE m.job_id = ? AND m.source_id = ? AND " +
      `EXISTS (SELECT 1 FROM users u WHERE u.id = m.user_id AND ${CLAIMABLE})`,
  ).bind(codeHash, jobId, sourceId).run());
}

async function makeLink(request, env) {
  await startOwnerWrite(request, env, "import-claim");
  const { jobId: typedJob, sourceId } = await readJson(request);
  const jobId = Number(typedJob ?? NaN);
  if (!Number.isSafeInteger(jobId) || jobId < PACKED_JOB || typeof sourceId !== "string" || !sourceId || sourceId.length > 200) fail(404, "not_found");
  const expiresAt = nowSeconds() + LINK_SECONDS;
  const token = [jobId, base64Url(new TextEncoder().encode(sourceId)), expiresAt, randomToken()].join(".");
  if (!(await saveLink(env, { jobId, sourceId, codeHash: await sha256Hex(token), expiresAt }))) fail(404, "not_found");
  // This is asked on the admin panel's own address. The link needs the forum's.
  return json({ link: `${siteOrigin(env, request)}/signin#claim=${token}`, expiresAt }, 201);
}

async function assertGoodPassword(env, request, typed) {
  if (!isValidPassword(typed)) throw new HttpError(400, "password must be 12–128 characters long.");
  await assertPasswordPolicy(env, request, typed);
}

async function claim(request, env) {
  await assertNetworkNotBanned(request, env);
  await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const { token, password: typed } = await readJson(request);
  const { jobId, sourceId, expiresAt } = parseClaimToken(token) ?? badLink();
  if (expiresAt <= nowSeconds()) badLink();
  const codeHash = await sha256Hex(token);
  if (jobId === PACKED_JOB) {
    const id = await packedClaimant(env, { sourceId, codeHash }) ?? badLink();
    await assertGoodPassword(env, request, typed);
    const user = await claimPacked(env, id, typed) ?? badLink();
    return json({ username: String(user.username) });
  }
  const database = db(env);
  const link = [jobId, sourceId, codeHash];
  const account = await database.prepare(
    "SELECT u.id, u.username FROM import_members m JOIN users u ON u.id = m.user_id " +
      `WHERE m.job_id = ? AND m.source_id = ? AND m.claim_code_hash = ? AND ${CLAIMABLE} LIMIT 1`,
  ).bind(...link).first() ?? badLink();
  // The link is still good after a password that isn't.
  await assertGoodPassword(env, request, typed);
  const { salt, hash, version } = await hashPassword(typed, env.PASSWORD_PEPPER);
  // Two tabs at once: the second finds a password there, and changes nothing.
  const [saved] = await database.batch([
    database.prepare(
      `UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ? AND role = 'member' AND password_hash = '${NO_PASSWORD}' ` +
        "AND EXISTS (SELECT 1 FROM import_members WHERE job_id = ? AND source_id = ? AND claim_code_hash = ?)",
    ).bind(salt, hash, version, Number(account.id), ...link),
    database.prepare("UPDATE import_members SET claim_code_hash = NULL WHERE job_id = ? AND source_id = ? AND claim_code_hash = ?").bind(...link),
  ]);
  if (!wroteRow(saved)) badLink();
  return json({ username: String(account.username) });
}

export const handleClaimRoutes = routesFrom([
  { path: /^\/api\/admin\/import\/members$/, GET: unclaimed },
  { path: /^\/api\/admin\/import\/claim-link$/, POST: makeLink },
  { path: /^\/api\/auth\/claim$/, POST: claim },
]);
