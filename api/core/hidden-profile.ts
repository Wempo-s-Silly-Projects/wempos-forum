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

// Hide my profile (Discourse-parity D8): Discourse's allow_users_to_hide_profile
// and the member's own hide_profile choice, rebuilt for this forum (no
// Discourse code). While staff allow it, a member can hide their profile:
// everyone but staff and the member then gets only the name, avatar and
// role. Turning the setting off shows every profile again; the members'
// choices stay stored for next time.
//
// Storage: one site_settings row per member, "hide_profile.<userId>", so no
// migration. The read gate is plain SQL that also checks the setting, so a
// call site needs no async lookup.
//
// Advisories this is built against (every side door shares the one gate):
//   - GHSA-jwww-46gv-564m: a hidden bio still sat in the page's <meta> tags.
//     Our page head never carries a bio (api/seo.ts).
//   - GHSA-q83g-cj26-j4x5: a hidden profile leaked through the user onebox.
//     There's no member onebox here; the JSON, recent posts, wall and theme
//     stylesheet all check the gate, and the cakeday chip on posts drops.
// Presence is separate, as in Discourse since 2024 (PR 29632): Who's Online
// has its own invisible switch, and default_hide_presence sets its default.
import { forumDb } from "./forum-db.ts";
import { dropGuestCopiesStatement } from "./edge-cache.ts";
import { requireSignedInRead, requireUser } from "./auth.ts";
import { HttpError, json, rateLimit, readJson } from "./http.ts";
import { nowSeconds } from "./crypto.ts";
import { getSetting } from "./site-settings.ts";

export const HIDE_PROFILE_PREFIX = "hide_profile.";
export const HIDE_PROFILE_PATH = "/api/me/hide-profile";

type ProfileViewer = { readonly id?: unknown; readonly role?: unknown } | null | undefined;

const isStaff = (viewer: ProfileViewer): boolean => Boolean(viewer && (viewer.role === "owner" || viewer.role === "admin"));

// EXISTS(...) for the member whose id is `userIdSql`: true only while staff
// allow hiding AND the member chose it. Bind-free. A hoisted function with
// only literals inside: shapers.mjs builds its SELECT with it at load time,
// before an import cycle could have run this module's own consts.
export function hiddenProfileSql(userIdSql: string): string {
  return "(EXISTS (SELECT 1 FROM site_settings hs WHERE hs.key = 'setting.allow_users_to_hide_profile' " +
    "AND hs.value = 'true') AND EXISTS (SELECT 1 FROM site_settings hp WHERE hp.key = " +
    "'hide_profile.' || " + userIdSql + "))";
}

// Is this member's profile hidden from this viewer? Staff and the member
// themselves always see it.
export async function profileHiddenFrom(env: Pick<Env, "FORUM_DB">, viewer: ProfileViewer, userId: unknown): Promise<boolean> {
  if (isStaff(viewer) || (viewer && Number(viewer.id) === Number(userId))) return false;
  const row = await forumDb(env).prepare("SELECT " + hiddenProfileSql("?") + " AS hidden")
    .bind(String(Number(userId))).first();
  return Number(row?.hidden) === 1;
}

async function readChoice(env: Pick<Env, "FORUM_DB">, userId: number): Promise<boolean> {
  const row = await forumDb(env).prepare("SELECT 1 AS hidden FROM site_settings WHERE key = ? LIMIT 1")
    .bind(HIDE_PROFILE_PREFIX + userId).first();
  return Boolean(row);
}

// GET/PUT /api/me/hide-profile. GET says whether hiding is allowed and the
// member's choice; PUT { hidden: true|false } stores it (signed in, CSRF,
// write-rate-limited). Banned members may still hide.
// Discourse default_hide_profile (G15): a new member starts with the same
// row the Hide my profile toggle writes. Never fatal: a failed write just
// means the profile starts shown, and the member can still hide it.
export async function applyDefaultHideProfile(
  env: Env, userId: unknown, request: Request | null = null,
): Promise<boolean> {
  try {
    if (!(await getSetting(env, "default_hide_profile", request))) return false;
    await forumDb(env).prepare("INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
      .bind(HIDE_PROFILE_PREFIX + Number(userId), String(nowSeconds()), nowSeconds()).run();
    return true;
  } catch {
    return false;
  }
}

export async function handleHideProfileRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== HIDE_PROFILE_PATH || (method !== "GET" && method !== "PUT")) return null;
  // Reads skip the CSRF check like every signed-in GET; the write keeps it.
  const session = method === "GET" ? await requireSignedInRead(request, env) : await requireUser(request, env);
  const userId = Number(session.user.id);
  const allowed = await getSetting(env, "allow_users_to_hide_profile", request);
  if (method === "GET") return json({ allowed, hidden: await readChoice(env, userId) });
  await rateLimit(request, env, "write", String(userId));
  const body = await readJson(request);
  if (typeof body.hidden !== "boolean") throw new HttpError(400, "send hidden as true or false.");
  if (body.hidden && !allowed) throw new HttpError(403, "hiding profiles isn't turned on here.");
  const db = forumDb(env);
  const choice = body.hidden
    ? db.prepare(
      "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).bind(HIDE_PROFILE_PREFIX + userId, String(nowSeconds()), nowSeconds())
    : db.prepare("DELETE FROM site_settings WHERE key = ?").bind(HIDE_PROFILE_PREFIX + userId);
  // The shared member list drops out of every cache at once, or nothing is
  // saved: nobody is told they're hidden while an old copy still shows them.
  await db.batch([choice, dropGuestCopiesStatement(db)]);
  return json({ allowed, hidden: body.hidden });
}
