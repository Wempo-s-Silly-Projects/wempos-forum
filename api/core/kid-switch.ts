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

// Is the kids-with-parent-consent path switched on (0132, docs/kid-accounts.md)?
// All three must hold, or the forum behaves exactly as before (13+ only):
// the owner switch kid_accounts_enabled (OFF by default), outgoing mail
// configured (every step talks to the parent by email), and an inbox for the
// signed forms. Kept apart from api/kid-accounts.ts so sign-up can ask
// without an import cycle.
import { mailConfigured } from "./mailer.ts";
import { getSetting } from "./site-settings.ts";

export async function kidConsentInbox(env: Env, request: Request | null = null): Promise<string> {
  const inbox = await getSetting(env, "kid_consent_inbox", request);
  return typeof inbox === "string" ? inbox.trim() : "";
}

export async function kidAccountsActive(env: Env, request: Request | null = null): Promise<boolean> {
  if ((await getSetting(env, "kid_accounts_enabled", request)) !== true) return false;
  if (!mailConfigured(env)) return false;
  return (await kidConsentInbox(env, request)) !== "";
}
