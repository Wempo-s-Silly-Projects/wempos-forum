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

// The parent's page (16 CFR 312.6): see everything the account holds, pause it,
// turn private messages on or off, say the kid is 13 now, or delete it all.
//
//   POST /api/kids/parent/link   { username }        emails the parent a link; it works for 30 minutes
//   GET  /api/kids/parent?token=                     the page
//   POST /api/kids/parent        { token, action, confirm? }   one change, then the link is used up
//
// These keep working while kid accounts are switched off: the accounts that
// exist still have parents.
import { accountDeletionStatements } from "../core/account-deletion.js";
import { requireCsrf } from "../core/auth.js";
import { db, isoTime, nowSeconds, rows, scalar, wroteRow } from "../core/db.js";
import { HttpError, json, rateLimit, readJson } from "../core/http.js";
import { sendMail } from "../core/mailer.js";
import { siteName } from "../branding.js";
import { buildExport } from "../export.js";
import { parentPageLetter } from "./letters.js";
import { linkExpired, makeToken, readToken } from "./links.js";
import { openEmail, userRow } from "./sealed-email.js";

const LINK_SECONDS = 30 * 60;
const LIVE_LINKS = 5;

async function mailLink(request, env, usernameKey) {
  const kid = await db(env).prepare("SELECT u.id, u.username, k.parent_email FROM users u JOIN kid_accounts k ON k.user_id = u.id WHERE u.username_key = ?")
    .bind(usernameKey).first();
  if (!kid) return;
  const userId = Number(kid.id);
  const live = await scalar(db(env).prepare("SELECT COUNT(*) FROM kid_tokens WHERE user_id = ? AND purpose = 'parent' AND expires_at > ?").bind(userId, nowSeconds()));
  if (Number(live) >= LIVE_LINKS) return;
  const to = await openEmail(env, userRow(userId), kid.parent_email);
  if (!to) return;
  const token = await makeToken(env, "parent", { userId }, LINK_SECONDS);
  await sendMail(env, {
    to,
    subject: `your parent page link for ${kid.username}`,
    text: parentPageLetter({ site: await siteName(env), username: kid.username, link: `${new URL(request.url).origin}/kids/parent#token=${token}` }),
  });
}

/** Always the same answer, so it never says which accounts are kid accounts. */
export async function askForLink(request, env) {
  await requireCsrf(request, env);
  await rateLimit(request, env, "register");
  const { username } = await readJson(request);
  const key = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (key) await mailLink(request, env, key);
  return json({ ok: true });
}

const readKid = async (env, userId) => (await db(env).prepare(
  "SELECT u.username, k.status, k.dms_allowed FROM users u JOIN kid_accounts k ON k.user_id = u.id WHERE u.id = ?",
).bind(userId).first()) ?? linkExpired();

export async function showPage(request, env) {
  const { userId } = await readToken(env, "parent", new URL(request.url).searchParams.get("token"));
  const kid = await readKid(env, userId);
  const [consents, changes, data] = await Promise.all([
    rows(db(env).prepare("SELECT method, public_posts_ok, dms_ok, consented_at FROM parental_consents WHERE user_id = ? ORDER BY id DESC LIMIT 5").bind(userId)),
    rows(db(env).prepare("SELECT change, changed_by, created_at FROM kid_limit_log WHERE user_id = ? ORDER BY id DESC LIMIT 50").bind(userId)),
    buildExport(env, userId),
  ]);
  return json({
    username: kid.username,
    status: kid.status,
    dmsAllowed: Number(kid.dms_allowed) === 1,
    consents: consents.map((row) => ({
      method: row.method, publicPostsOk: Number(row.public_posts_ok) === 1, dmsOk: Number(row.dms_ok) === 1, consentedAt: isoTime(row.consented_at),
    })),
    changes: changes.map((row) => ({ change: row.change, by: row.changed_by, at: isoTime(row.created_at) })),
    // The same file the kid gets from "download my data".
    data,
  }, 200, { "Cache-Control": "private, no-store" });
}

// ---- changes ---------------------------------------------------------------
// Each one is a list of statements for a single batch: (run, userId, now) => [...].

const logged = (run, userId, now, change) =>
  run("INSERT INTO kid_limit_log (user_id, change, changed_by, created_at) VALUES (?, ?, 'parent', ?)", userId, change, now);

const setStatus = (status, change) => (run, userId, now) => [
  run("UPDATE kid_accounts SET status = ?, updated_at = ? WHERE user_id = ?", status, now, userId),
  logged(run, userId, now, change),
];

const allowMessages = (run, userId, now) => [
  run("UPDATE kid_accounts SET dms_allowed = 1, updated_at = ? WHERE user_id = ?", now, userId),
  run("UPDATE parental_consents SET dms_ok = 1 WHERE user_id = ? AND closed_at IS NULL", userId),
  logged(run, userId, now, "allow_dms"),
];

const blockMessages = (run, userId, now) => [
  run("UPDATE kid_accounts SET dms_allowed = 0, updated_at = ? WHERE user_id = ?", now, userId),
  logged(run, userId, now, "block_dms"),
];

// We never keep a birthday, so a parent tells us. The limits, the links and the
// parent's address all go with the kid_accounts row.
const turnedThirteen = (run, userId, now) => [
  run("UPDATE member_facts SET age_bracket = '13-15', updated_at = ? WHERE user_id = ?", now, userId),
  run("UPDATE parental_consents SET closed_at = ? WHERE user_id = ? AND closed_at IS NULL", now, userId),
  logged(run, userId, now, "turned_13"),
  run("DELETE FROM kid_tokens WHERE user_id = ?", userId),
  run("DELETE FROM kid_accounts WHERE user_id = ?", userId),
];

// Other people's replies under the kid's posts stay in the private archive; the
// kid's own words don't. The account goes last, so the last result tells.
const eraseEverything = (run, userId, now, database) => {
  const erase = accountDeletionStatements(database, userId, { at: now, archive: { reason: "account-delete", byId: userId } });
  return [
    run("UPDATE parental_consents SET revoked_at = ?, closed_at = ? WHERE user_id = ? AND closed_at IS NULL", now, now, userId),
    ...erase.slice(0, -1),
    run("DELETE FROM post_archive WHERE author_id = ?", userId),
    erase.at(-1),
  ];
};

const ACTIONS = Object.freeze({
  suspend: { statements: setStatus("suspended", "suspend") },
  resume: { statements: setStatus("live", "resume") },
  allow_dms: { statements: allowMessages, confirm: "tick the box to confirm you're ok with direct messages." },
  block_dms: { statements: blockMessages },
  turned_13: { statements: turnedThirteen, confirm: "tick the box to confirm your child is 13 now." },
  delete: { statements: eraseEverything, confirm: "tick the box to confirm you want everything deleted." },
});

/** The link is used up first, so even a change that's refused needs a fresh one. */
export async function makeChange(request, env) {
  await requireCsrf(request, env);
  await rateLimit(request, env, "write");
  const body = await readJson(request);
  const { hash, userId } = await readToken(env, "parent", body.token);
  await readKid(env, userId);
  const database = db(env);
  const run = (sql, ...binds) => database.prepare(sql).bind(...binds);
  await run("DELETE FROM kid_tokens WHERE token_hash = ?", hash).run();
  const action = typeof body.action === "string" && Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!action) throw new HttpError(400, "pick one of the parent page's actions.");
  if (action.confirm && body.confirm !== true) throw new HttpError(400, action.confirm);
  const results = await database.batch(action.statements(run, userId, nowSeconds(), database));
  if (body.action === "delete" && !wroteRow(results.at(-1))) linkExpired();
  return json({ ok: true, done: body.action });
}
