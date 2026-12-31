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

// The forum's captcha for apps: find the number that gives the hash it asks for.
// The forum's side is api/core/altcha.js.
import { createHash } from "node:crypto";
import { Oops } from "./oops.js";

/** More than this and it's not a captcha, it's a bitcoin mine. */
const MOST_TRIES = 20_000_000;
/** The forum's has 24 letters. A huge one makes every try slow. */
const LONGEST_SALT = 1000;

export function solve({ algorithm, challenge, salt, signature, maxnumber }) {
  if (algorithm !== "SHA-256" || !/^[0-9a-f]{64}$/i.test(challenge) || typeof salt !== "string" || salt.length > LONGEST_SALT) {
    throw new Oops("the forum sent a captcha this version doesn't know. update wempos-forum-cli and try again.");
  }
  const target = challenge.toLowerCase();
  const most = Math.min(Number(maxnumber) || 0, MOST_TRIES);
  for (let number = 0; number <= most; number += 1) {
    if (createHash("sha256").update(salt + number).digest("hex") === target) {
      return Buffer.from(JSON.stringify({ algorithm, challenge, number, salt, signature })).toString("base64");
    }
  }
  throw new Oops("the forum's captcha has no answer. try again in a bit.");
}
