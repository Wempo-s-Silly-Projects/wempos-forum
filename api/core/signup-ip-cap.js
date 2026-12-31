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

// New accounts per network (Discourse's max_new_accounts_per_registration_ip),
// off while the setting is 0. This forum never stores an address, so the cap
// is a per-day count under the same peppered network hash IP bans use. Rows
// are "signup_ip.<YYYY-MM-DD>.<hash>" in site_settings; earlier days are
// pruned on every counted sign-up, so nothing outlives a day.
import { db, nowSeconds, wroteRow } from "./db.js";
import { requestIpHash } from "./auth.js";
import { getSetting } from "./settings.js";

export const SIGNUP_IP_PREFIX = "signup_ip.";
const today = () => new Date().toISOString().slice(0, 10);

/**
 * null when the cap is off, the row key when this sign-up fits, or false at
 * the cap. Check-and-count is one statement, so racing sign-ups can't overshoot.
 */
export async function takeSignupSlot(env, request) {
  const cap = await getSetting(env, "max_new_accounts_per_registration_ip", request);
  if (!cap) return null;
  const day = today();
  const key = SIGNUP_IP_PREFIX + day + "." + (await requestIpHash(request, env));
  const result = await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?1, '1', ?2) " +
      "ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(site_settings.value AS INTEGER) + 1 AS TEXT), " +
      "updated_at = ?2 WHERE CAST(site_settings.value AS INTEGER) < ?3",
  ).bind(key, nowSeconds(), cap).run();
  await db(env).prepare("DELETE FROM site_settings WHERE key >= ?1 AND key < ?2").bind(SIGNUP_IP_PREFIX, SIGNUP_IP_PREFIX + day).run();
  return wroteRow(result) ? key : false;
}

/** Gives the slot back when the account couldn't be made after all. A network with none left isn't kept. */
export async function giveSignupSlotBack(env, key) {
  if (!key) return;
  await db(env).batch([
    db(env).prepare("UPDATE site_settings SET value = CAST(MAX(CAST(value AS INTEGER) - 1, 0) AS TEXT) WHERE key = ?").bind(key),
    db(env).prepare("DELETE FROM site_settings WHERE key = ? AND CAST(value AS INTEGER) <= 0").bind(key),
  ]);
}
