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

// Role tiers (v3.1 rename): the PUBLIC vocabulary is member / admin / owner,
// but users.role stores the PRE-RENAME values — 'moderator' is the admin tier
// and 'admin' is the owner tier. D1 cannot alter a CHECK constraint short of
// rebuilding every table that references users, so the stored vocabulary is
// FROZEN (ROLE_*_DB below) and publicRole() is the single map every role
// value passes through on its way out of SQL. All JS comparisons use the
// public values; only SQL literals and role WRITES use the stored constants.
// WARNING: publicRole is NOT idempotent — publicRole('admin') === 'owner' —
// so only ever feed it raw DB values.
export const ROLE_OWNER_DB = "admin";
export const ROLE_ADMIN_DB = "moderator";
export const ROLE_MEMBER_DB = "member";
const PUBLIC_ROLE_BY_STORED: Readonly<Record<string, string>> = { member: "member", moderator: "admin", admin: "owner" };
export function publicRole(value: string): string {
  return (Object.hasOwn(PUBLIC_ROLE_BY_STORED, value) ? PUBLIC_ROLE_BY_STORED[value] : undefined) || value;
}

// Auto-approve (2026-12-16 owner ask): an admin or the owner never waits on
// another admin. Content they submit to a review queue (their avatar, custom
// CSS, GIF library uploads, post/reply attachments) goes live at intake.
// Takes a PUBLIC role (session.user.role), never a raw users.role value.
export function isAdminOrOwner(role: unknown): boolean {
  return role === "admin" || role === "owner";
}

// No length limit for staff (2026-12-18 owner ask): admins and the owner skip
// the member caps on posts, replies, edits, drafts and chat. This safety cap is
// the only ceiling left. Bodies always travel to D1 as bound parameters, so
// D1's 100 KB statement limit never applies to them, and even at 4 UTF-8 bytes
// per character 50,000 stays far under its 2 MB row limit. The DB CHECKs were
// lifted to "not empty" in migrations 0125 and 0126.
export const STAFF_BODY_MAX_CHARS = 50_000;
// JSON request bodies for staff text: room for STAFF_BODY_MAX_CHARS with
// multi-byte characters and escapes. Members keep MAX_JSON_BYTES (16 KB).
export const STAFF_JSON_BYTES = 512 * 1024;

// The body cap for a PUBLIC role: members get `memberCap`, staff the safety cap.
export function bodyCapFor(role: unknown, memberCap: number): number {
  return isAdminOrOwner(role) ? STAFF_BODY_MAX_CHARS : memberCap;
}

// The JSON byte limit for a request carrying a body under bodyCapFor
// (undefined = readJson's default).
export function jsonBytesFor(role: unknown): number | undefined {
  return isAdminOrOwner(role) ? STAFF_JSON_BYTES : undefined;
}
