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

// Password hashes as old forums store them, made while the test runs (a
// literal one trips secret scanners), and the sign-in check that reads them.
import { createHash } from "node:crypto";
import { finishBcrypt, keyWords, runBcrypt, startBcrypt } from "../../api/import/bcrypt-steps.js";
import { checkOldPassword } from "../../api/import/old-passwords.js";

const env = { PASSWORD_PEPPER: "test-pepper-".repeat(4) };
const BCRYPT_64 = "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const PHPASS_64 = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE_64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export const hex = (name, data) => createHash(name).update(data).digest("hex");

/** bcrypt at its lowest cost, 4. */
export function bcrypt(password, version = "2y") {
  const text = (bytes) => Array.from(Buffer.from(bytes).toString("base64").replace(/=/g, ""), (char) => BCRYPT_64[BASE_64.indexOf(char)]).join("");
  const salt = Buffer.from("sixteen byte salt").subarray(0, 16);
  const key = keyWords(Buffer.from(password));
  const state = startBcrypt(key, salt);
  runBcrypt(state, key, salt, 16);
  return ["", version, "04", text(salt) + text(finishBcrypt(state))].join("$");
}

/** phpass with 2^7 rounds. */
export function phpass(password) {
  const salt = "saltsalt";
  let bytes = createHash("md5").update(salt + password).digest();
  for (let i = 0; i < 128; i += 1) bytes = createHash("md5").update(bytes).update(password).digest();
  let text = "";
  for (let i = 0; i < 16; i += 3) {
    const value = bytes[i] | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16);
    for (let j = 0; j < (i === 15 ? 2 : 4); j += 1) text += PHPASS_64[(value >> (6 * j)) & 63];
  }
  return ["", "H", PHPASS_64[7] + salt + text].join("$");
}

/** Does this member get in with that password? */
export async function signsIn(member, password) {
  for (let sealed; ;) {
    const answer = await checkOldPassword(member?.passwordHash, password, sealed, env);
    if (answer.done) return answer.ok;
    sealed = answer.sealed;
  }
}
