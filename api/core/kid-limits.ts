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

// Kid account limits (0132, docs/kid-accounts.md), read by the rest of the
// forum: the publishing gate, DMs, profile edits, AI replies and member
// lists. Routes and the consent flow live in api/kid-accounts.ts.
import { forumDb, type ForumDb } from "./forum-db.ts";
import { HttpError } from "./http.ts";

export const KID_SUSPENDED_MESSAGE = "your grown-up paused this account for now. you can still read.";
export const KID_DM_OFF_MESSAGE = "direct messages are off for this account.";
export const KID_PRIVATE_INFO_MESSAGE = "keep your info private! posts can't have emails, phone numbers, addresses or social media handles.";
export const KID_PROFILE_OFF_MESSAGE = "kid accounts can't change that.";

export interface KidAccount {
  readonly status: "live" | "suspended";
  readonly dmsAllowed: boolean;
}

export async function readKidAccount(db: ForumDb, userId: number | string): Promise<KidAccount | null> {
  const row = await db.prepare(
    "SELECT status, dms_allowed FROM kid_accounts WHERE user_id = ? LIMIT 1",
  ).bind(Number(userId)).first();
  if (!row) return null;
  return { status: row.status === "suspended" ? "suspended" : "live", dmsAllowed: Number(row.dms_allowed) === 1 };
}

// The publishing gate's part (assertCanPublish): a paused kid account reads only.
export async function assertKidCanPublish(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  const kid = await readKidAccount(forumDb(env), userId);
  if (kid?.status === "suspended") throw new HttpError(403, KID_SUSPENDED_MESSAGE);
}

// A backstop, not the safety plan (reports + staff review are): text that
// looks like an email, a phone number, a street address or a social handle.
// One character before the @ is enough to say yes. "One or more" gives the same
// answer but starts over at every letter: 4 seconds for a long post without spaces.
const EMAIL_LIKE = /[^\s@]@[^\s@]+\.[a-z]{2,}/i;
const PHONE_LIKE = /(?:\+?\d[\s().-]*){7,}/;
const ADDRESS_LIKE = /\b\d{1,6}\s+(?:[a-z0-9.'-]+\s+){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl|circle|cir|terrace|parkway|pkwy|highway|hwy)\b/i;
const HANDLE_LIKE = /(?:^|[\s(])@[a-z0-9_.]{3,30}\b|\b(?:instagram|insta|tiktok|snapchat|snap|discord|roblox|twitter|telegram|whatsapp|kik|facebook)\b\s*[:@-]/i;
const SOCIAL_LINK = /\b(?:instagram\.com|tiktok\.com|snapchat\.com|discord\.(?:gg|com)|t\.me|wa\.me|facebook\.com|kik\.me)\b/i;

export function looksLikePersonalInfo(text: unknown): boolean {
  if (typeof text !== "string" || text === "") return false;
  return EMAIL_LIKE.test(text) || PHONE_LIKE.test(text) || ADDRESS_LIKE.test(text) ||
    HANDLE_LIKE.test(text) || SOCIAL_LINK.test(text);
}

export async function assertKidText(env: Pick<Env, "FORUM_DB">, userId: number | string, ...texts: unknown[]): Promise<void> {
  if (!texts.some(looksLikePersonalInfo)) return;
  if (await readKidAccount(forumDb(env), userId)) throw new HttpError(400, KID_PRIVATE_INFO_MESSAGE);
}

export async function assertKidCanDm(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  const kid = await readKidAccount(forumDb(env), userId);
  if (kid && (kid.status === "suspended" || !kid.dmsAllowed)) throw new HttpError(403, KID_DM_OFF_MESSAGE);
}

export async function assertNotKidAccount(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  if (await readKidAccount(forumDb(env), userId)) throw new HttpError(403, KID_PROFILE_OFF_MESSAGE);
}

export async function isKidAccount(db: ForumDb, userId: number | string): Promise<boolean> {
  return (await readKidAccount(db, userId)) !== null;
}

// SQL for lists that must leave kid accounts out (member directory, search).
export const NOT_KID_SQL = (alias: string) => `NOT EXISTS (SELECT 1 FROM kid_accounts k WHERE k.user_id = ${alias}.id)`;

export const KID_DM_RECIPIENT_MESSAGE = "that member can't get direct messages.";

// Both sides of a DM: the sender's own switch, then each recipient's. A kid
// recipient with DMs off gets the neutral message, so nobody learns which
// accounts are kid accounts.
export async function assertKidDmPair(
  env: Pick<Env, "FORUM_DB">,
  senderId: number | string,
  recipientIds: readonly (number | string)[],
): Promise<void> {
  await assertKidCanDm(env, senderId);
  const db = forumDb(env);
  for (const id of recipientIds) {
    if (Number(id) === Number(senderId)) continue;
    const kid = await readKidAccount(db, id);
    if (kid && (kid.status === "suspended" || !kid.dmsAllowed)) throw new HttpError(403, KID_DM_RECIPIENT_MESSAGE);
  }
}

// Group DMs: everyone else in the group counts as a recipient.
export async function assertKidGroupDm(env: Pick<Env, "FORUM_DB">, senderId: number | string, groupId: number | string): Promise<void> {
  const { results } = await forumDb(env).prepare(
    "SELECT user_id FROM dm_group_members WHERE group_id = ? LIMIT 100",
  ).bind(Number(groupId)).all();
  await assertKidDmPair(env, senderId, (results ?? []).map((row) => Number(row.user_id)));
}
