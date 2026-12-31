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

// Which scheme an old forum's stored password hash is. The readers use it in
// the owner's browser, and api/import/old-passwords.js, which checks the hash
// when the member signs in, takes the names given here.

/** The longest hash, salt or name anybody looks at. */
export const MAX_STORED = 512;
export const isHex = (text, length) => text.length === length && /^[0-9a-f]+$/i.test(text);

const BCRYPT_OF = {
  phpbb: "phpbb-bcrypt", smf: "smf-bcrypt", nodebb: "nodebb-bcrypt", vbulletin: "vbulletin-bcrypt", woltlab: "woltlab-bcrypt",
};
const MD5_OF = { phpbb: "phpbb-md5", mybb: "mybb-md5", vbulletin: "vbulletin", invision: "invision", smf: "smf-md5", vanilla: "md5", wordpress: "md5" };
const SHA1_OF = { smf: "smf-sha1", xenforo: "xenforo-sha1" };
const HEX64_OF = { xenforo: "xenforo-sha256", discourse: "pbkdf2" };

/**
 * The scheme name of a stored hash, for engines that keep several kinds in one
 * column, or null when it's none we know. Two things the hash can't tell:
 * - NodeBB rows without `password:shaWrapped` are plain "bcrypt"
 * - phpBB 3.0 rows with `user_pass_convert` = 1 are "phpbb2-phpass"
 */
export function schemeFrom(hash, engine) {
  if (typeof hash !== "string" || hash.length > MAX_STORED) return null;
  const of = (names) => (Object.hasOwn(names, engine) ? names[engine] : null);
  if (/^\$argon2(id|i|d)\$/.test(hash)) return engine === "vbulletin" ? "vbulletin-argon2" : "argon2";
  if (engine === "phpbb" && hash.startsWith("$CP$")) return isHex(hash.slice(4), 32) ? "phpbb-md5" : "phpbb2-phpass";
  if (engine === "phpbb" && /^\$H\\2[ay]\$/.test(hash)) return "phpbb-phpass-bcrypt";
  if (/^\$2[abxy]\$/.test(hash)) return of(BCRYPT_OF) ?? "bcrypt";
  if (hash.startsWith("$wp$2")) return "wordpress-bcrypt";
  if (/^\$[HP]\$/.test(hash)) return engine === "phpbb" ? "phpbb-phpass" : "phpass";
  if (hash.startsWith("$pbkdf2-")) return "pbkdf2";
  if (isHex(hash, 32) || (engine === "vbulletin" && hash[32] === " " && isHex(hash.slice(0, 32), 32))) return of(MD5_OF);
  if (isHex(hash, 40)) return of(SHA1_OF);
  if (isHex(hash, 64)) return of(HEX64_OF);
  return null;
}

/**
 * { passwordHash } for a member record, or {} when the hash is none we know.
 * `scheme` is for the rows whose hash can't tell (see schemeFrom).
 */
export function withPasswordHash(hash, engine, { salt = "", scheme } = {}) {
  const known = schemeFrom(hash, engine);
  if (known === null || salt.length > MAX_STORED) return {};
  return { passwordHash: { scheme: scheme ?? known, hash, ...(salt !== "" ? { salt } : {}) } };
}
