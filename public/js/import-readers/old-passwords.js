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

// The passwords old Vanilla and WordPress forums stored, named so that a
// sign-in can check them later: { scheme, hash, salt? }. `pw` is what the
// member types, H(a . b) is hex text unless it says raw.
//
//   bcrypt             password_verify(pw, hash); "$2y$", "$2a$", "$2b$"
//   argon2             password_verify(pw, hash); "$argon2i$", "$argon2id$"
//   phpass             "$P$" or "$H$", then one letter c, 8 of salt, 22 of hash.
//                      h = md5(salt . pw, raw); 2^i times h = md5(h . pw, raw),
//                      i being c's place in "./0-9A-Za-z"; then phpass' own base64
//   wp-bcrypt          WordPress 6.8 and later, "$wp$2y$...": bcrypt, after the
//                      first 3 letters, of base64(hmac_sha384(trim(pw), "wp-sha384", raw))
//   md5                md5(pw)
//   crypt              crypt(pw, hash)
//   ipb-md5            md5(md5(salt) . md5(pw))
//   joomla-md5         md5(pw . salt)
//   mybb-as-vanilla    md5(md5(salt) . pw), what Vanilla compared with
//   punbb-sha1         sha1(salt . sha1(pw))
//   sha1               sha1(pw)
//   smf-sha1           sha1(lower(salt) . pw), the salt being the user name
//   vbulletin-md5      md5(md5(pw) . salt)
//   vbulletin5-crypt   crypt(md5(pw), hash)
//   django-md5, -sha1  H(salt . pw)
//   xenforo-md5, -sha1, -sha256   H(H(pw) . salt)
//   drupal-sha512      "$S$": as phpass, with sha512 and 55 letters in all
//   vanilla-<method>   another one Vanilla knew by that name, kept as it was
//
// Sources, read 2026-12-31:
//   https://github.com/WordPress/WordPress wp-includes/pluggable.php
//     (wp_hash_password, wp_check_password), wp-includes/class-phpass.php
//   https://github.com/vanilla/garden-password src/*.php, and Vanilla's
//     library/core/class.passwordhash.php (checkPassword).
// garden-password's own phpass asks md5() for hex text where everyone else
// (class-phpass.php, Vanilla before it) takes raw bytes. `phpass` here means
// the usual one; a sign-in may try the other when that fails.
import { str } from "./common.js";
import { unserialize } from "./php-value.js";

const MD5 = /^[0-9a-f]{32}$/i;
const SHA1 = /^[0-9a-f]{40}$/i;

/** A hash that says itself what it is, or undefined: then it may be the
 *  password itself, which nobody should carry around. */
function byShape(hash) {
  if (/^\$2[abxy]\$/.test(hash)) return { scheme: "bcrypt", hash };
  if (hash.startsWith("$wp$2")) return { scheme: "wp-bcrypt", hash };
  if (hash.startsWith("$argon2")) return { scheme: "argon2", hash };
  if (/^\$[PH]\$/.test(hash)) return { scheme: "phpass", hash };
  if (hash.startsWith("$S$")) return { scheme: "drupal-sha512", hash };
  if (MD5.test(hash)) return { scheme: "md5", hash };
  return /^[$_]\S{12,}$/.test(hash) ? { scheme: "crypt", hash } : undefined;
}

/** wp_users.user_pass, and bbPress 1.x's: both start with MD5 for old ones. */
export const wordpressPasswordHash = (userPass) => byShape(str(userPass));

/** "hash<mark>salt" in one field. */
function salted(scheme, value, mark, otherwise) {
  const at = value.indexOf(mark);
  if (at < 0) return otherwise;
  return { scheme, hash: value.slice(0, at), salt: value.slice(at + mark.length) };
}

function xenforo(value) {
  const parts = unserialize(value);
  const hash = parts instanceof Map ? str(parts.get("hash")) : "";
  if (hash === "") return undefined;
  const salt = str(parts.get("salt"));
  if (salt === "") return byShape(hash);
  const func = { 32: "md5", 40: "sha1", 64: "sha256" }[hash.length];
  return func ? { scheme: `xenforo-${func}`, hash, salt } : undefined;
}

function django(value) {
  const [algo, salt, hash] = value.split("$");
  if (hash === undefined) return byShape(value);
  return algo === "md5" || algo === "sha1" ? { scheme: `django-${algo}`, hash, salt } : { scheme: "vanilla-django", hash: value };
}

/** GDN_User.Password with GDN_User.HashMethod: a forum that moved to Vanilla
 *  before still has the hashes of the one it came from. */
export function vanillaPasswordHash(row) {
  const value = str(row.Password);
  const method = str(row.HashMethod).toLowerCase();
  if (value === "" || method === "reset" || method === "random") return undefined;
  switch (method) {
    case "": case "vanilla": case "phpass": case "phpbb": case "crypt": case "drupal": return byShape(value);
    case "ipb": return salted("ipb-md5", value, "$");
    case "joomla": return salted("joomla-md5", value, ":", byShape(value));
    case "mybb": return salted("mybb-as-vanilla", value, ":");
    case "punbb": return salted("punbb-sha1", value, "$", SHA1.test(value) ? { scheme: "sha1", hash: value } : byShape(value));
    case "smf": return salted("smf-sha1", value, "$");
    case "vbulletin": return MD5.test(value.slice(0, 32)) ? { scheme: "vbulletin-md5", hash: value.slice(0, 32), salt: value.slice(32) } : undefined;
    case "vbulletin5": return { scheme: "vbulletin5-crypt", hash: value };
    case "xenforo": return xenforo(value);
    case "django": return django(value);
    case "md5": return MD5.test(value) ? { scheme: "md5", hash: value } : undefined; // FuseTalk's, from the Porter
    default: return { scheme: `vanilla-${method}`, hash: value };
  }
}
