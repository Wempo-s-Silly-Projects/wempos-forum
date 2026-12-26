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

// Coming back from Wempo Accounts with a one-time ticket (?wt=). It's traded
// for a session before any page is drawn. Only a tab that went there itself
// in the last minutes may: a ticket somebody put in a link is ignored.
import { api, setCsrfToken } from "./api.js";
import { el, panel } from "./dom.js";
import { t } from "./i18n.js";
import { accountsOrigin } from "./site.js";
import { tab } from "./storage.js";

const STARTED_KEY = "wempo-sso-started";
const STARTED_FOR_MS = 10 * 60_000;
const REDEEM_WAIT_MS = 15_000;
const TICKET = /^[0-9a-f]{64}$/i;

export const accountsSignInUrl = () => `${accountsOrigin()}/?return=${encodeURIComponent(location.origin)}`;
/** On a click that goes to Wempo Accounts. */
export const markSignInStarted = () => tab.set(STARTED_KEY, String(Date.now()));

function startedHere() {
  const age = Date.now() - Number(tab.get(STARTED_KEY) || NaN);
  tab.set(STARTED_KEY, "0");
  return age >= 0 && age <= STARTED_FOR_MS;
}

// Out of the address first, so a reload or the back button can't send it again.
function takeTicket() {
  const params = new URLSearchParams(location.search);
  if (!params.has("wt")) return null;
  const ticket = params.get("wt");
  params.delete("wt");
  const query = params.toString();
  history.replaceState(null, "", location.pathname + (query && `?${query}`) + location.hash);
  return TICKET.test(ticket) ? ticket.toLowerCase() : null;
}

const NOTHING = Object.freeze({ outcome: "none" });

/** { outcome: "none" } to carry on, { outcome: "banned" | "refused", error } to stop here. */
export async function redeemTicket() {
  const ticket = takeTicket();
  if (!ticket || !startedHere()) return NOTHING;
  // A guest session comes first: the trade needs its token. When this fails
  // the trade fails too and says why.
  const session = await api("/api/session").catch(() => null);
  setCsrfToken(session?.csrfToken);
  if (session?.user) return NOTHING;
  try {
    const answer = await api("/api/auth/sso/redeem", { method: "POST", body: { wt: ticket }, signal: AbortSignal.timeout(REDEEM_WAIT_MS) });
    // The sign-in page asks for the code. It finds the challenge in this
    // history entry; it's never stored.
    if (answer?.totpRequired === true && typeof answer.challenge === "string") {
      history.replaceState({ ssoTotpChallenge: answer.challenge }, "", "/signin");
    }
    return NOTHING;
  } catch (error) {
    return { outcome: error?.banned === true ? "banned" : "refused", error };
  }
}

/** Going back is a click, never automatic: that could go round in circles. */
export const refusedPanel = () => panel(t("app.signInFailedTitle"), t("app.signInFailedBody"),
  el("a", { class: "button button-secondary sso-entry-button", href: accountsSignInUrl(), text: t("app.signInFailedRetry"), on: { click: markSignInStarted } }));
