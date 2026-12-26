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
// of the forum: the publishing gate, DMs, profile edits, AI replies and member
// lists. Routes and the consent flow live with the kid accounts feature.
import { db } from "./db.js";
import { HttpError } from "./errors.js";

export const KID_SUSPENDED_MESSAGE = "your grown-up paused this account for now. you can still read.";
export const KID_DM_OFF_MESSAGE = "direct messages are off for this account.";
export const KID_PRIVATE_INFO_MESSAGE = "keep your info private! posts can't have emails, phone numbers, addresses or social media handles.";
export const KID_PROFILE_OFF_MESSAGE = "kid accounts can't change that.";
export const KID_DM_RECIPIENT_MESSAGE = "that member can't get direct messages.";

export async function readKidAccount(database, userId) {
  const row = await database.prepare("SELECT status, dms_allowed FROM kid_accounts WHERE user_id = ? LIMIT 1").bind(Number(userId)).first();
  if (!row) return null;
  return { status: row.status === "suspended" ? "suspended" : "live", dmsAllowed: Number(row.dms_allowed) === 1 };
}

const dmsOff = (kid) => kid && (kid.status === "suspended" || !kid.dmsAllowed);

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

export async function assertKidCanDm(env, userId) {
  if (dmsOff(await readKidAccount(db(env), userId))) throw new HttpError(403, KID_DM_OFF_MESSAGE);
}

export async function assertNotKidAccount(env, userId) {
  if (await readKidAccount(db(env), userId)) throw new HttpError(403, KID_PROFILE_OFF_MESSAGE);
}

export const isKidAccount = async (database, userId) => (await readKidAccount(database, userId)) !== null;

/** SQL for lists that leave kid accounts out (member directory, search). */
export const NOT_KID_SQL = (alias) => `NOT EXISTS (SELECT 1 FROM kid_accounts k WHERE k.user_id = ${alias}.id)`;

// Both sides of a DM. A kid recipient with DMs off gets the neutral message,
// so nobody learns which accounts are kid accounts.
export async function assertKidDmPair(env, senderId, recipientIds) {
  await assertKidCanDm(env, senderId);
  const others = recipientIds.map(Number).filter((id) => id !== Number(senderId));
  const refuses = others.length && await db(env).prepare(
    "SELECT 1 FROM kid_accounts WHERE user_id IN (SELECT value FROM json_each(?)) AND (status = 'suspended' OR dms_allowed <> 1) LIMIT 1",
  ).bind(JSON.stringify(others)).first();
  if (refuses) throw new HttpError(403, KID_DM_RECIPIENT_MESSAGE);
}

/** Group DMs: everyone else in the group counts as a recipient. */
export async function assertKidGroupDm(env, senderId, groupId) {
  const { results } = await db(env).prepare("SELECT user_id FROM dm_group_members WHERE group_id = ? LIMIT 100").bind(Number(groupId)).all();
  await assertKidDmPair(env, senderId, (results ?? []).map((row) => Number(row.user_id)));
}
