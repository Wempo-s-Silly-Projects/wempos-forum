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

// Role tiers. The public words are member / admin / owner, but users.role
// keeps the values from before the v3.1 rename: 'moderator' is the admin tier
// and 'admin' is the owner tier. D1 can't change a CHECK constraint without
// rebuilding every table that points at users, so the stored words are frozen
// (ROLE_*_DB) and publicRole() is the one map every role passes through on
// its way out of SQL. JS compares public values; only SQL literals and role
// writes use the stored ones.
// WARNING: publicRole isn't idempotent (publicRole("admin") === "owner"), so
// only ever feed it raw database values.
export const ROLE_OWNER_DB = "admin";
export const ROLE_ADMIN_DB = "moderator";
export const ROLE_MEMBER_DB = "member";
const PUBLIC_ROLE_BY_STORED = Object.freeze({ member: "member", moderator: "admin", admin: "owner" });

/** @param {string} value a raw users.role value */
export function publicRole(value) {
  return (Object.hasOwn(PUBLIC_ROLE_BY_STORED, value) && PUBLIC_ROLE_BY_STORED[value]) || value;
}

/** Takes a PUBLIC role. Admins and the owner skip their own review queues. */
export function isAdminOrOwner(role) {
  return role === "admin" || role === "owner";
}

// No length limit for staff (owner ask 2026-12-18): this safety cap is the
// only ceiling left. Bodies always go to D1 as bound parameters, so its
// statement limit never applies, and 50,000 characters stays far under its
// row limit even at 4 bytes each.
export const STAFF_BODY_MAX_CHARS = 50_000;
// JSON request bodies for staff text: room for the cap with multi-byte
// characters and escapes. Members keep MAX_JSON_BYTES (16 KiB).
export const STAFF_JSON_BYTES = 512 * 1024;

/** The body cap for a PUBLIC role: members get memberCap, staff the safety cap. */
export function bodyCapFor(role, memberCap) {
  return isAdminOrOwner(role) ? STAFF_BODY_MAX_CHARS : memberCap;
}

/** The JSON byte limit for a body under bodyCapFor (undefined: readJson's default). */
export function jsonBytesFor(role) {
  return isAdminOrOwner(role) ? STAFF_JSON_BYTES : undefined;
}

/** Staff read bypass, for a viewer carrying a PUBLIC role. */
export function isStaffViewer(viewer) {
  return Boolean(viewer && isAdminOrOwner(viewer.role));
}
