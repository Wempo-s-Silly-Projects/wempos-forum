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

// Invite links: /join?ref=<username>. The tab remembers who invited you while
// you sign up, and tells the forum once when you're signed in. The server
// decides if it counts.
import { api } from "./api.js";
import { el } from "./dom.js";
import { t } from "./i18n.js";
import { SIGN_IN_PATH } from "./nav.js";
import { tab } from "./storage.js";

const KEY = "forum-invite-ref";
const USERNAME = /^[A-Za-z0-9_]{3,24}$/;

export const forgetInvite = () => tab.remove(KEY);

/** Tells the forum who invited the new member; answers that name, or null. Asked once, whatever comes back. */
export async function claimInvite() {
  const ref = tab.get(KEY);
  if (!ref) return null;
  forgetInvite();
  if (!USERNAME.test(ref)) return null;
  const answer = await api("/api/me/invite", { method: "POST", body: { ref } }).catch(() => null);
  return USERNAME.test(answer?.inviter ?? "") ? answer.inviter : null;
}

/** The page behind an invite link. */
export async function renderJoinPage({ main, route, user, navigate }) {
  if (route.ref) tab.set(KEY, route.ref);
  if (user) {
    await claimInvite();
    navigate("/", { replace: true });
    return;
  }
  main.append(el("section", { class: "panel join-panel" },
    el("h1", { text: t("join.title") }), el("p", { text: t("join.body") }),
    el("a", { class: "button sso-entry-button", href: SIGN_IN_PATH, text: t("join.signUp") })));
}
