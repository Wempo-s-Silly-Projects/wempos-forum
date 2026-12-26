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

// Signing in through Wempo Accounts (staff SSO). The accounts Worker hands
// the browser a one-time code; we redeem it over the service binding with the
// relay token, then finish like a password sign-in (bans, maintenance, 2FA).
import { assertNetworkNotBanned, requireCsrf } from "./core/auth.js";
import { assertMaintenanceLoginAllowed } from "./core/maintenance-state.js";
import { HttpError } from "./core/errors.js";
import { rateLimit, readJson } from "./core/http.js";
import { userById } from "./core/shapers.js";
import { relayWorkerName } from "./core/site.js";
import { assertNoActiveBan, sessionOrTotpChallenge } from "./session.js";

const SSO_CODE_PATTERN = /^[0-9a-f]{64}$/i;
// One answer for every refusal, so a failed redeem says nothing about why.
const SSO_REFUSED = "That sign-in link has expired. Sign in again.";

function readRedeemed(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { userId, username, role } = body;
  if (typeof userId !== "number" || !Number.isSafeInteger(userId) || userId < 1) return null;
  if (typeof username !== "string" || typeof role !== "string") return null;
  return { userId, username, role };
}

/** The member the code belongs to, or null when the accounts Worker says no (or isn't wired up). */
export async function redeemCode(env, code) {
  const binding = env.ACCOUNTS_WORKER;
  const token = env.RELAY_TOKEN;
  if (typeof binding?.fetch !== "function" || !token || typeof token !== "string") return null;
  try {
    const response = await binding.fetch(new Request("https://sso.internal/api/sso/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Relay-Token": token, "X-Relay-Worker": relayWorkerName(env) },
      body: JSON.stringify({ code }),
    }));
    return response.ok ? readRedeemed(await response.json()) : null;
  } catch {
    return null;
  }
}

async function redeem(request, env) {
  await assertNetworkNotBanned(request, env);
  const guest = await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const body = await readJson(request);
  const code = typeof body.wt === "string" ? body.wt.trim() : "";
  if (!SSO_CODE_PATTERN.test(code)) throw new HttpError(400, "that sign-in link is incomplete. sign in again?");
  const redeemed = await redeemCode(env, code);
  const user = redeemed ? await userById(env, redeemed.userId) : null;
  if (!user) throw new HttpError(401, SSO_REFUSED);
  await assertMaintenanceLoginAllowed(env, Number(user.id));
  await assertNoActiveBan(env, Number(user.id));
  return sessionOrTotpChallenge(request, env, user, guest.tokenHash);
}

/** POST /api/auth/sso/redeem. */
export function handleAccountsRoutes(request, env, url, path, method) {
  return path === "/api/auth/sso/redeem" && method === "POST" ? redeem(request, env) : null;
}
