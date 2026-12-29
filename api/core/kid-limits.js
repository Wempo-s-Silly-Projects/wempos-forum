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

// Kid account limits (migration 0132, docs/kid-accounts.md), read by the rest
// of the forum: the publishing gate, profile edits, AI replies and member
// lists. Routes and the consent flow live with the kid accounts feature.
import { db } from "./db.js";
import { HttpError } from "./errors.js";

export const KID_SUSPENDED_MESSAGE = "your grown-up paused this account for now. you can still read.";
export const KID_PRIVATE_INFO_MESSAGE = "keep your info private! posts can't have emails, phone numbers, addresses or social media handles.";
export const KID_PROFILE_OFF_MESSAGE = "kid accounts can't change that.";

export async function readKidAccount(database, userId) {
  const row = await database.prepare("SELECT status FROM kid_accounts WHERE user_id = ? LIMIT 1").bind(Number(userId)).first();
  return row && { status: row.status === "suspended" ? "suspended" : "live" };
}

/** The publishing gate's part: a paused kid account reads only. */
export async function assertKidCanPublish(env, userId) {
  if ((await readKidAccount(db(env), userId))?.status === "suspended") throw new HttpError(403, KID_SUSPENDED_MESSAGE);
}

// A backstop, not the safety plan (reports and staff review are): text that
// looks like an email, a phone number, a street address or a social handle.
// Every repeat has an upper bound, so the work grows no faster than the text.
const EMAIL_LIKE = /[^\s@]@[^\s@]{1,255}\.[a-z]{2}/i;
const PHONE_LIKE = /(?:\+?\d[\s().-]{0,20}){7}/;
const ADDRESS_LIKE = /\b\d{1,6}\s{1,10}(?:[a-z0-9.'-]{1,40}\s{1,10}){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl|circle|cir|terrace|parkway|pkwy|highway|hwy)\b/i;
const HANDLE_LIKE = /(?:^|[\s(])@[a-z0-9_.]{3,30}\b|\b(?:instagram|insta|tiktok|snapchat|snap|discord|roblox|twitter|telegram|whatsapp|kik|facebook)\b\s{0,20}[:@-]/i;
const SOCIAL_LINK = /\b(?:instagram\.com|tiktok\.com|snapchat\.com|discord\.(?:gg|com)|t\.me|wa\.me|facebook\.com|kik\.me)\b/i;
const PERSONAL_INFO = Object.freeze([EMAIL_LIKE, PHONE_LIKE, ADDRESS_LIKE, HANDLE_LIKE, SOCIAL_LINK]);

export function looksLikePersonalInfo(text) {
  return typeof text === "string" && text !== "" && PERSONAL_INFO.some((pattern) => pattern.test(text));
}

export async function assertKidText(env, userId, ...texts) {
  if (!texts.some(looksLikePersonalInfo)) return;
  if (await readKidAccount(db(env), userId)) throw new HttpError(400, KID_PRIVATE_INFO_MESSAGE);
}

export async function assertNotKidAccount(env, userId) {
  if (await readKidAccount(db(env), userId)) throw new HttpError(403, KID_PROFILE_OFF_MESSAGE);
}

export const isKidAccount = async (database, userId) => (await readKidAccount(database, userId)) !== null;

/** SQL for lists that leave kid accounts out (member directory, search). */
export const NOT_KID_SQL = (alias) => `NOT EXISTS (SELECT 1 FROM kid_accounts k WHERE k.user_id = ${alias}.id)`;
