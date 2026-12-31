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

// Handing the forum to somebody else, and getting the owner account back with
// the server's recovery key. The server decides; this only asks.
import { api } from "../core/api.js";
import { el, heading, panel, setMessage } from "../core/dom.js";
import { form, inputField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { SIGN_IN_PATH } from "../core/nav.js";
import { rerender } from "../core/router.js";
import { actionButton, longDate } from "./bits.js";

const OWNERSHIP = "/api/ownership";
const MAX_PASSWORD = 128;

const note = (text) => el("p", { class: "muted", text });
const twoStepLink = () => el("p", { class: "ownership-two-step" },
  el("a", { href: "/?settings=twofactor", text: t("ownership.setUpTwoStep") }));

const proofFields = (id) => [
  inputField({ id: `${id}-password`, name: "currentPassword", label: t("feed.currentPassword"), type: "password", autocomplete: "current-password", required: true, maxlength: MAX_PASSWORD }),
  inputField({ id: `${id}-code`, name: "code", label: t("twofa.codeOrBackup"), autocomplete: "one-time-code", required: true, maxlength: 11 }),
];

const offerForm = () => [
  note(t("ownership.offerNote")),
  form("ownership-offer", [
    inputField({ id: "ownership-heir", name: "username", label: t("ownership.heir"), autocomplete: "off", required: true, maxlength: 24 }),
    ...proofFields("ownership-offer"),
  ], t("ownership.offer")),
];

const waitingOffer = ({ to, expiresAt }) => [
  note(t("ownership.waiting", { name: to.username, date: longDate(expiresAt) })),
  actionButton("ownership-cancel", t("ownership.takeBack"), "button button-secondary", { icon: "undo-2" }),
];

const invitation = ({ from, expiresAt }) => [
  note(t("ownership.invited", { name: from.username, date: longDate(expiresAt) })),
  form("ownership-accept", proofFields("ownership-accept"), t("ownership.accept")),
  actionButton("ownership-cancel", t("ownership.decline"), "button button-secondary", { icon: "x" }),
];

async function content(user) {
  const isOwner = user.role === "owner";
  // Without two-factor sign-in the server won't even say if there's an offer.
  if (!user.totpEnabled) return isOwner ? [note(t("ownership.needsTwoStep")), twoStepLink()] : null;
  try {
    const { offer } = await api(OWNERSHIP);
    if (isOwner) return offer ? waitingOffer(offer) : offerForm();
    return offer ? invitation(offer) : null;
  } catch (error) {
    return isOwner ? [note(error.message)] : null;
  }
}

/** For the owner, and for an admin with an offer. Null for everybody else. */
export async function ownershipPanel(user) {
  if (user.role !== "owner" && user.role !== "admin") return null;
  const inside = await content(user);
  if (!inside) return null;
  const box = panel({ icon: "crown", text: t("ownership.title") }, "", inside);
  box.classList.add("ownership-panel");
  return box;
}

async function send(sent, path, body, done) {
  try {
    await api(`${OWNERSHIP}/${path}`, { method: "POST", body });
  } catch (error) {
    if (error.code === "staff_2fa_required" && !sent.querySelector(".ownership-two-step")) sent.append(twoStepLink());
    throw error;
  }
  await rerender();
  setMessage(done);
}

const proof = (text) => ({ currentPassword: text("currentPassword"), code: text("code") });

async function offer(sent, text) {
  const username = text("username").trim();
  await send(sent, "offer", { username, ...proof(text) }, t("ownership.offered", { name: username }));
}

// ---- getting back in --------------------------------------------------------------------

// Says the same whether or not this server has a key, and never whose the
// owner account is. The key only ever goes into the request.
function recoverPage({ main }) {
  main.append(heading({ icon: "key-round", text: t("ownership.recoverTitle") }), panel({ icon: "key-round", text: t("ownership.recoverWhat") }, t("ownership.recoverNote"),
    el("p", { text: t("ownership.recoverWarning") }),
    form("owner-recovery", [
      inputField({ id: "recovery-key", name: "key", label: t("ownership.recoveryKey"), type: "password", autocomplete: "off", required: true, maxlength: 512 }),
      inputField({ id: "recovery-username", name: "username", label: t("ownership.recoverUsername"), autocomplete: "username", required: true, maxlength: 24 }),
      inputField({ id: "recovery-password", name: "password", label: t("feed.newPassword"), type: "password", autocomplete: "new-password", required: true, minlength: 12, maxlength: MAX_PASSWORD }),
    ], t("ownership.recover"))));
}

async function recover(sent, text) {
  const { username } = await api("/api/auth/owner-recovery", {
    method: "POST", body: { key: text("key").trim(), username: text("username").trim(), password: text("password") },
  });
  sent.replaceWith(el("p", { text: t("ownership.recoverNext") }), el("a", { class: "button button-primary", icon: "log-in", href: SIGN_IN_PATH, text: t("common.signIn") }));
  setMessage(t("ownership.recovered", { name: username }));
}

export const PAGES = { "recover-owner": recoverPage };
export const ACTIONS = { "ownership-cancel": (button) => send(button.parentElement, "cancel", {}, t("ownership.gone")) };
export const FORMS = {
  "ownership-offer": offer,
  "ownership-accept": (sent, text) => send(sent, "accept", proof(text), t("ownership.accepted")),
  "owner-recovery": recover,
};
