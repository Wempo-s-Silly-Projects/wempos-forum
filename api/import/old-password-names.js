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

// Forums keep the hashes of the forum they came from, and each reader names
// them after its own software. Here they get the one name old-passwords.js
// checks them under. A name that isn't here goes on as it is.
//
// WoltLab's types: https://github.com/WoltLab/WCF
// lib/system/user/authentication/password/algorithm/, Vanilla's:
// https://github.com/vanilla/garden-password src/, both read 2026-12-31.
const SAME = new Map(Object.entries({
  "vbulletin-md5": "vbulletin", "vbulletin-argon2": "argon2", "vbulletin5-crypt": "vbulletin-bcrypt",
  "ipb-md5": "invision", "flarum-bcrypt": "bcrypt", "wp-bcrypt": "wordpress-bcrypt", "smf-md5-hmac": "smf-md5",
  wcf1: "wcf1es1b1", wcf2: "woltlab-bcrypt",
  "wcf-argon2": "argon2", "wcf-phpass": "phpass", "wcf-phpbb3": "phpbb-phpass", "wcf-xf12": "bcrypt",
  "wcf-vb3": "vbulletin", "wcf-ipb2": "vbulletin", "wcf-ipb3": "invision", "wcf-mybb1": "mybb-md5",
  "wcf-joomla1": "joomla-md5", "wcf-joomla2": "joomla-md5", "wcf-joomla3": "joomla-md5",
  "wcf-smf1": "smf-sha1", "wcf-smf2": "smf-sha1", "wcf-smf21": "smf-bcrypt",
}));
const BY_LENGTH = {
  "wcf-wbb2": { 32: "md5", 40: "sha1" },
  "wcf-xf1": { 40: "xenforo-sha1", 64: "xenforo-sha256" },
};
// SMF mixes the user name in; a hash that moved on has it where the salt goes.
const SALTED_BY_NAME = new Set(["smf-sha1", "smf-md5", "smf-bcrypt"]);

/** The same stored row, under the name old-passwords.js knows it by. */
export function withKnownName(row) {
  const byLength = Object.hasOwn(BY_LENGTH, row.scheme) ? BY_LENGTH[row.scheme][row.hash.length] : undefined;
  const scheme = byLength ?? SAME.get(row.scheme) ?? row.scheme;
  return { ...row, scheme, ...(SALTED_BY_NAME.has(scheme) && row.salt !== "" ? { name: row.salt } : {}) };
}
