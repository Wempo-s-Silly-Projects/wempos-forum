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

// An old member signing in with the password of their old forum. Until then
// they have no account here, only a line in a pack and a sealed hash
// (packed_secrets). The right password makes them an ordinary account with our
// own kind of hash, and the old one is never looked at again.
//
// The old hash can be a slow one, and a request on the free plan has 10 ms. So
// the check runs over several requests: each answers `keepGoing`, and the
// browser sends that back with the same name and password (old-passwords.js).
import { db, wroteRow } from "../core/db.js";
import { HttpError } from "../core/errors.js";
import { hashPassword } from "../core/passwords.js";
import { userById } from "../core/shapers.js";
import { checkOldPassword } from "../import/old-passwords.js";
import { NO_PASSWORD } from "../import/writer.js";
import { openLines } from "../../public/js/shared/thread-pack.js";
import { openSecrets } from "./secrets.js";
import { rangeWith } from "./store.js";
import { packedMemberIds, wakeMembers } from "./wake.js";

export const MAX_OLD_LOGIN = 200;
const MAX_SAME_LOGIN = 3; // one name on several old forums

/** The old hash of this member, while it is still the only password they have. */
async function oldHashOf(env, id) {
  const database = db(env);
  const [{ results: [account] }, { results: [erased] }] = await database.batch([
    database.prepare("SELECT password_hash FROM users WHERE id = ?").bind(id),
    database.prepare("SELECT 1 FROM packed_erased WHERE member_id = ?").bind(id),
  ]);
  if (erased || (account && account.password_hash !== NO_PASSWORD)) return null;
  const row = await rangeWith(env, "packed_secrets", id);
  return row && ((await openLines(await openSecrets(env, row))).line(id)?.value ?? null);
}

/** What `keepGoing` says before any work was done: "<which member>.<sealed work>". */
export const FIRST_OLD_STEP = "0.";
const PLACE = /^([0-2])\.([\s\S]{0,9000})$/;
const parsePlace = (text) => {
  const [, turn = "0", sealed = ""] = PLACE.exec(text) ?? [];
  return { turn: Number(turn), sealed: sealed || undefined };
};
export const hasSealedWork = (keepGoing) => parsePlace(keepGoing).sealed !== undefined;

/** Gives this old member their account, with the password they just typed. */
export async function takeOver(env, id, password) {
  await wakeMembers(env, [id]);
  const { salt, hash, version } = await hashPassword(password, env.PASSWORD_PEPPER);
  const saved = await db(env).prepare("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ? AND role = 'member' AND password_hash = ?")
    .bind(salt, hash, version, id, NO_PASSWORD).run();
  return wroteRow(saved) ? userById(env, id) : null;
}

/**
 * Checks a sign-in against the old forums. Answers { user } when it is right,
 * { keepGoing } when it takes another request, and null when it's wrong.
 */
export async function oldMemberSignIn(env, { login, password, keepGoing }) {
  const { turn: first, sealed } = parsePlace(keepGoing);
  const ids = (await packedMemberIds(env, login)).slice(0, MAX_SAME_LOGIN);
  const tooLate = () => { throw new HttpError(409, "that took too long. try signing in again?"); };
  let needsLink = false;
  for (let turn = first; turn < ids.length; turn += 1) {
    const stored = await oldHashOf(env, ids[turn]);
    const work = turn === first ? sealed : undefined;
    // Work that belongs to nothing isn't a step, and only real steps get past
    // the limit on tries (session.js). So it ends here.
    if (!stored && work !== undefined) tooLate();
    if (!stored) continue;
    const answer = await checkOldPassword(stored, password, work, env);
    if (!answer.done) return { keepGoing: `${turn}.${answer.sealed}` };
    if (answer.ok) return { user: await takeOver(env, ids[turn], password) };
    if (answer.expired) tooLate();
    needsLink ||= answer.needsLink === true;
    // The last step can be sent again and isn't counted as a try, so it may not
    // start on another account's hash. The next request does, and is counted.
    if (work !== undefined && turn + 1 < ids.length) return { keepGoing: `${turn + 1}.` };
  }
  if (needsLink) {
    throw new HttpError(409, "we found your old account, but its password is stored in a way we can't check. ask the owner for a link to pick a new one.", { code: "old_password_needs_link" });
  }
  return null;
}
