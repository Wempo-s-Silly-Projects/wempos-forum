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

// A sealed copy of the password pepper, for the owner.
//
//   GET /api/owner/pepper-copy   a download only the keys below can open
//
// Cloudflare never shows a secret again once it's set, so when nobody saved
// the pepper, the running site holds the only copy. This hands the owner that
// copy as a hand-over envelope (handover/SECRETS.md), sealed with age before
// it leaves the server. The value itself is never in a reply or a log.
//
// Who can open it is decided here, in the code, never by the request: someone
// who gets into the owner's account can download the file and still can't read
// it. With no key in the list the address doesn't exist. Once the owner has
// opened a copy and it works, empty the list again.
import { requireAdmin } from "./core/auth.js";
import { HttpError, rateLimit } from "./core/http.js";
import { isValidPasswordPepper } from "./core/passwords.js";
import { routesFrom } from "./core/routes.js";
import { noteStaffAction } from "./core/staff-log.js";

/** Public age keys (age1...). Only the owner's own, not the trustee's. */
export const PEPPER_COPY_KEYS = Object.freeze([]);

/** The envelope `pnpm handover:unseal` opens, sealed for every key given. The notes say which site it came from. */
export async function sealPepper(pepper, keys, site, now = new Date()) {
  // Loaded here, so no other request pays for it.
  const { Encrypter } = await import("age-encryption");
  const sealer = new Encrypter();
  for (const key of keys) sealer.addRecipient(key);
  return sealer.encrypt(JSON.stringify({
    kind: "wempos-forum-envelope",
    version: 1,
    created: now.toISOString(),
    rehearsal: false,
    secrets: { PASSWORD_PEPPER: pepper },
    notes: `The password pepper of ${site}, and nothing else.`,
  }));
}

export const pepperCopyRoutes = (keys) => routesFrom([{
  path: /^\/api\/owner\/pepper-copy$/,
  async GET(request, env) {
    if (keys.length === 0) return null;
    const { user } = await requireAdmin(request, env, false);
    await rateLimit(request, env, "password-change", String(user.id));
    if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) throw new HttpError(503, "this site has no password pepper set, so there's nothing to save.");
    const now = new Date();
    const site = new URL(request.url).hostname;
    const sealed = await sealPepper(env.PASSWORD_PEPPER, keys, site, now);
    noteStaffAction(request, user.id);
    return new Response(sealed, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="pepper-${site}-${now.toISOString().slice(0, 10)}.age"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
}]);

export const handlePepperCopyRoutes = pepperCopyRoutes(PEPPER_COPY_KEYS);
