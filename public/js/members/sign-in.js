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

// The way in: signing in, a forgotten password, the code of two-step sign-in,
// and the very first owner. Making an account is sign-up.js.
import { api } from "../core/api.js";
import { arrive } from "../core/arrive.js";
import { el, panel, setMessage } from "../core/dom.js";
import { form, inputField, selectField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { SIGN_UP_PATH, guestDoor, newHere } from "../core/join-panel.js";
import { navigate } from "../core/router.js";
import { setting } from "../core/site.js";
import { LOCALES } from "../shared/locales.js";
import { showBanned } from "./banned.js";
import { passkeySignIn } from "./passkeys.js";
import { MAX_PASSWORD, newPassword } from "./sign-up-fields.js";
import { addStrengthMeter } from "./strength.js";

/** Puts another panel where this one was, with the keyboard in its first field. */
function swap(from, to) {
  from.closest(".panel").replaceWith(to);
  to.querySelector("input")?.focus();
}

// ---- signing in --------------------------------------------------------------------

function signInPanel() {
  return panel({ icon: "log-in", text: t("common.signIn") }, t("auth.signInBody"),
    form("signin", [
      inputField({ id: "signin-username", name: "username", label: t("auth.username"), autocomplete: "username", required: true, maxlength: 200 }),
      inputField({
        id: "signin-password", name: "password", label: t("auth.password"), type: "password",
        autocomplete: "current-password", required: true, maxlength: MAX_PASSWORD,
      }),
    ], t("common.signIn")),
    passkeySignIn(),
    forgotLine(),
    setting("kid_accounts_enabled") && el("p", { class: "kid-parent-link" }, el("a", { href: "/kids/parent", text: t("kids.parentSignInLink") })));
}

// The code step's key works once and lives only between the two forms.
let challenge = "";

function codePanel() {
  const box = panel({ icon: "shield-check", text: t("auth.totpTitle") }, t("errors.codeRequired"), form("signin-totp", [
    inputField({
      id: "signin-totp-code", name: "code", label: t("twofa.codeOrBackup"), autocomplete: "one-time-code", required: true, minlength: 6, maxlength: 16,
    }),
  ], t("common.signIn")));
  box.id = "signin-totp-panel";
  return box;
}

// Somebody from an old forum may have a password that takes the server many
// small steps to check. Each answer says how to go on.
async function signInSteps(body) {
  let answer = await api("/api/auth/login", { method: "POST", body });
  while (typeof answer?.keepGoing === "string") {
    answer = await api("/api/auth/login", { method: "POST", body: { ...body, keepGoing: answer.keepGoing } });
  }
  return answer;
}

async function signIn(sent, text) {
  const [username, password] = [text("username"), text("password")];
  let answer;
  try {
    answer = await signInSteps({ username, password });
  } catch (error) {
    // Someone who went to another page meanwhile keeps that page.
    if (error.banned !== true || !sent.isConnected) throw error;
    const { reason, expiresAt, caseId } = error;
    setMessage();
    showBanned({ reason, expiresAt, caseId, username, password });
    return;
  }
  if (answer?.totpRequired && typeof answer.challenge === "string") {
    challenge = answer.challenge;
    setMessage();
    swap(sent, codePanel());
    return;
  }
  arrive(answer);
}

async function sendCode(_sent, text) {
  const answer = await api("/api/auth/totp", { method: "POST", body: { challenge, code: text("code") } });
  challenge = "";
  arrive(answer);
}

// ---- a forgotten password -------------------------------------------------------------

// Mails lead to /signin#reset=<key> or #verify=<key>. What's behind the #
// never reaches a server log.
const MAIL_KEY = /^[A-Za-z0-9_-]{20,128}$/;
let resetKey = "";

/** The key from a mail's link, taken out of the address. */
function mailLink() {
  const [, kind, key] = /^#(reset|verify)=(.+)$/.exec(location.hash) ?? [];
  if (!kind) return null;
  history.replaceState(history.state, "", location.pathname + location.search);
  return MAIL_KEY.test(key) ? { kind, key } : null;
}

// Only there when this forum can send mail.
function forgotLine() {
  const line = el("p", { class: "forgot-password", hidden: true });
  api("/api/auth/recovery").then((answer) => {
    if (answer?.available !== true) return;
    line.append(el("button", { type: "button", class: "button button-quiet", icon: "key-round", text: t("auth.forgotLink"), on: { click: () => swap(line, forgotPanel()) } }));
    line.hidden = false;
  }, () => {});
  return line;
}

const forgotPanel = () => panel({ icon: "key-round", text: t("auth.forgotTitle") }, t("auth.forgotBody"), form("password-forgot", [
  inputField({ id: "forgot-identity", name: "identity", label: t("auth.forgotIdentity"), autocomplete: "username", required: true, maxlength: 254 }),
], t("auth.forgotSend")));

const resetPanel = () => addStrengthMeter(panel({ icon: "key-round", text: t("auth.resetTitle") }, t("auth.resetBody"), form("password-reset", [
  newPassword("reset-password", t("feed.newPassword")),
], t("auth.resetSave"))), "#reset-password");

async function askForReset(_sent, text) {
  await api("/api/auth/password/forgot", { method: "POST", body: { identity: text("identity") } });
  setMessage(t("auth.forgotSent"));
}

async function resetPassword(sent, text) {
  await api("/api/auth/password/reset", { method: "POST", body: { token: resetKey, password: text("password") } });
  resetKey = "";
  swap(sent, signInPanel());
  setMessage(t("auth.resetDone"));
}

async function confirmEmail(key, user) {
  try {
    await api("/api/auth/email/verify", { method: "POST", body: { token: key } });
    if (user) await navigate("/?settings=security", { replace: true });
    setMessage(t("recoveryEmail.verified"));
  } catch (error) {
    if (user) await navigate("/", { replace: true });
    setMessage(error.message || t("errors.emailLinkInvalid"), true);
  }
}

// ---- the page ------------------------------------------------------------------------------

async function signInPage({ main: root, user }) {
  const mail = mailLink();
  if (mail?.kind === "verify") {
    // The key alone proves whose mailbox it is, signed in or not.
    confirmEmail(mail.key, user);
    if (user) return;
  }
  if (user) {
    navigate("/", { replace: true });
    return;
  }
  if (mail?.kind === "reset") {
    resetKey = mail.key;
    root.append(resetPanel());
    return;
  }
  // Links with an invite code from before sign-up had its own page.
  if (new URLSearchParams(location.search).has("invite")) {
    navigate(SIGN_UP_PATH + location.search, { replace: true });
    return;
  }
  signInDoor(root);
}

/** Signing in, with the way to an account over it for somebody who has none. */
export const signInDoor = (root) => root.append(newHere(), signInPanel());

// ---- the first owner --------------------------------------------------------------------------

function setupPanel(selfHosted) {
  return addStrengthMeter(panel({ icon: "settings", text: t("auth.setupTitle") }, t("auth.setupIntro"), form("setup", [
    inputField({ id: "setup-site-name", name: "siteName", label: t("desk.branding.nameLabel"), autocomplete: "off", maxlength: 60 }),
    selectField({
      id: "setup-locale", name: "locale", label: t("auth.forumLanguage"), description: t("auth.forumLanguageHelp"),
      options: [{ value: "", label: t("auth.forumLanguageAuto") }, ...LOCALES.map(({ code, name }) => ({ value: code, label: name }))],
    }),
    inputField({ id: "setup-username", name: "username", label: t("auth.ownerUsername"), autocomplete: "username", required: true, minlength: 3, maxlength: 24 }),
    newPassword("setup-password", t("auth.password")),
    inputField({
      id: "setup-key", name: "setupKey", label: t("auth.setupSecret"), type: "password", autocomplete: "off", required: true, minlength: 32, maxlength: 4096,
      // A copy on its own server gets this from forumctl, not from Cloudflare.
      description: t(selfHosted ? "auth.setupSecretHelpServer" : "auth.setupSecretHelp"),
    }),
  ], t("auth.createOwner"))), "#setup-password");
}

/** Why there's no first-run form yet, as a text key; null when nothing is in the way. */
export function setupLock({ passwordSecurityConfigured, secretConfigured, selfHosted }) {
  if (passwordSecurityConfigured && secretConfigured) return null;
  if (selfHosted === true) return "auth.lockedBodyServer";
  return passwordSecurityConfigured ? "auth.lockedCode" : "auth.lockedBody";
}

function firstRun(setup) {
  const locked = setupLock(setup);
  return locked ? panel({ icon: "lock", text: t("auth.lockedTitle") }, t(locked)) : setupPanel(setup.selfHosted === true);
}

async function setUp(_sent, text) {
  const fields = ["username", "password", "setupKey", "siteName", "locale"];
  const answer = await api("/api/setup", { method: "POST", body: Object.fromEntries(fields.map((name) => [name, text(name)])) });
  // The forum's name, its language and what's switched on come with the page, so it's loaded again.
  arrive(answer);
}

/** On home: how a guest comes in, or the first-run form when there's no owner yet. */
export function homeAccess(setup, user) {
  if (setup?.required) return firstRun(setup);
  return user ? null : guestDoor(passkeySignIn());
}

export const PAGES = {
  signin: signInPage,
  setup: ({ main: root, setup }) => { root.append(setup?.required ? firstRun(setup) : el("p", { class: "empty-state", text: t("auth.setupDone") })); },
};
export const ACTIONS = {};
export const FORMS = {
  signin: signIn, "signin-totp": sendCode, "password-forgot": askForReset, "password-reset": resetPassword, setup: setUp,
};
