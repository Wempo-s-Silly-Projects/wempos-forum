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

// The ways in for a guest: on the front page, under a post and behind an invite
// link. A file of its own because the server paints them before the app is up
// (api/first-screen.js).
import { el, heading } from "./dom.js";
import { t } from "./i18n.js";

export const SIGN_IN_PATH = "/signin";
export const SIGN_UP_PATH = "/register";

export const signUpLink = ({ icon = "user-plus" } = {}) => el("a", { class: "button button-primary", icon, href: SIGN_UP_PATH, text: t("join.signUp") });
export const signInLink = ({ icon = "log-in" } = {}) => el("a", { class: "button button-secondary", icon, href: SIGN_IN_PATH, text: t("common.signIn") });
/** Both, for somebody new first. */
export const joinLinks = (...more) => el("div", { class: "join-links" }, signUpLink(), signInLink(), more);

export const guestDoor = (...more) => el("section", { class: "panel guest-door" },
  heading({ icon: "user-plus", text: t("auth.doorTitle") }, 2), el("p", { class: "muted", text: t("auth.signInBody") }), joinLinks(...more));

/** On the sign-in page, for somebody who has no account yet. */
export const newHere = () => el("p", { class: "other-door" }, el("a", { class: "button button-primary", icon: "user-plus", href: SIGN_UP_PATH, text: t("auth.signUpTitle") }));
/** And on the sign-up page, for somebody who does. */
export const haveAccount = () => el("p", { class: "other-door" }, `${t("auth.haveAccount")} `, signInLink());

export const joinPanel = () => el("section", { class: "panel join-panel" },
  el("h1", { icon: "person", text: t("join.title") }), el("p", { text: t("join.body") }), signUpLink());
