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

// The way in: signing in and up, a forgotten password, the code of two-step
// sign-in, and the very first owner.
import { api, setCsrfToken } from "../core/api.js";
import { el, panel, setMessage } from "../core/dom.js";
import { form, inputField, selectField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { SIGN_IN_PATH } from "../core/nav.js";
import { navigate } from "../core/router.js";
import { deskHref, setting } from "../core/site.js";
import { safeLegalUrl } from "../shared/legal-url.js";
import { LOCALES } from "../shared/locales.js";
import { showBanned } from "./banned.js";
import { passkeySignIn } from "./passkeys.js";
import { addStrengthMeter } from "./strength.js";

const MAX_PASSWORD = 128;
const PARENTAL_CONTROLS_URL = "https://consumer.ftc.gov/articles/how-use-parental-controls-keep-your-kid-safer-online";

// The questions about you are only for signing up, so they're not in the first download.
const aboutYou = () => import("./about-you.js");

const newPassword = (id, label, minlength) => inputField({
  id, name: "password", label, type: "password", autocomplete: "new-password", required: true, minlength, maxlength: MAX_PASSWORD,
});

// A full page load, so everything on the page belongs to the new member.
function arrive(answer) {
  setCsrfToken(answer?.csrfToken);
  location.assign("/");
}

/** Puts another panel where this one was, with the keyboard in its first field. */
function swap(from, to) {
  from.closest(".panel").replaceWith(to);
  to.querySelector("input")?.focus();
}

// ---- signing in --------------------------------------------------------------------

function signInPanel() {
  return panel({ icon: "log-in", text: t("common.signIn") }, t("auth.signInBody"),
    form("signin", [
      inputField({ id: "signin-username", name: "username", label: t("auth.username"), autocomplete: "username", required: true, minlength: 3, maxlength: 24 }),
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

async function signIn(sent, text) {
  const [username, password] = [text("username"), text("password")];
  let answer;
  try {
    answer = await api("/api/auth/login", { method: "POST", body: { username, password } });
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
  newPassword("reset-password", t("feed.newPassword"), setting("min_password_length")),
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

// ---- signing up ------------------------------------------------------------------------

// Most people tick one box. Where the law wants every item agreed to by itself
// there's a box for each, and one that ticks them all. The server's own list
// of those countries replaces this one as soon as it's here.
let itemized = ["CN", "KR"];
const ITEMS = Object.freeze([["terms", "tos_url"], ["privacy", "privacy_policy_url"], ["overseas", "privacy_policy_url"]]);
const READ = Object.freeze({ tos_url: "consent.readTerms", privacy_policy_url: "consent.readPolicy" });

const legalLink = (key) => {
  const href = safeLegalUrl(setting(key));
  return href && el("a", { href, target: "_blank", rel: "noopener noreferrer", text: t(READ[key]) });
};

const tickBox = (name, required = true) => el("input", { type: "checkbox", name, id: `signup-consent-${name}`, required });
const tickLine = (box, text, ...links) => el("div", { class: "consent-row" },
  el("label", { for: box.id }, box, ` ${text}`), links.filter(Boolean).flatMap((link) => [" ", link]));

function boxesFor(mode) {
  if (mode === "combined") return [tickLine(tickBox("agree"), t("consent.agreeCombined"), legalLink("tos_url"), legalLink("privacy_policy_url"))];
  const [all, items] = [tickBox("agreeAll", false), ITEMS.map(([name, link]) => ({ name, link, box: tickBox(name) }))];
  all.addEventListener("change", () => items.forEach(({ box }) => { box.checked = all.checked; }));
  for (const { box } of items) box.addEventListener("change", () => { all.checked = items.every((item) => item.box.checked); });
  const first = tickLine(all, t("consent.agreeAll"));
  first.classList.add("consent-all");
  return [first, ...items.map(({ name, link, box }) => tickLine(box, t("consent.required", { item: t(`consent.${name}`) }), legalLink(link)))];
}

export const consentMode = (country, list = itemized) => (list.includes(country) ? "itemized" : "combined");

function consentFields({ askWhere, COUNTRY_CODES }) {
  const group = el("fieldset", { class: "signup-consent" }, el("legend", { text: t("consent.title") }));
  const country = askWhere(group, { id: "signup-consent-country", name: "consentCountry", regionId: "signup-region", help: t("consent.countryHelp") });
  const boxes = el("div", { class: "consent-boxes" });
  const paint = () => {
    const mode = consentMode(country.value);
    if (boxes.dataset.mode === mode) return;
    boxes.dataset.mode = mode;
    boxes.replaceChildren(...boxesFor(mode));
  };
  country.addEventListener("change", paint);
  group.append(boxes);
  paint();
  // The server's guess from the connection, unless somebody picked already.
  api("/api/auth/consent").then((answer) => {
    if (Array.isArray(answer?.itemizedCountries)) itemized = answer.itemizedCountries;
    if (!country.value && COUNTRY_CODES.includes(answer?.country)) {
      country.value = answer.country;
      country.dispatchEvent(new Event("change"));
    }
    paint();
  }, () => {});
  return group;
}

export function readConsent(text, ticked) {
  const country = text("consentCountry");
  if (consentMode(country) === "combined") return { country, agree: ticked("agree") };
  return { country, ...Object.fromEntries(ITEMS.map(([name]) => [name, ticked(name)])) };
}

const INVITE_CODE = /^[A-Za-z0-9_-]{16,64}$/;
const invitedWith = () => {
  const code = new URLSearchParams(location.search).get("invite") ?? "";
  return INVITE_CODE.test(code) ? code : "";
};

const parentalControls = () => el("p", { class: "muted parental-controls" }, `${t("signupSafety.parentalControls")} `,
  el("a", { href: PARENTAL_CONTROLS_URL, rel: "noopener noreferrer", text: t("signupSafety.parentalControlsLink") }));

const heldNotice = () => el("p", { class: "empty-state signup-held", text: t("errors.ageBlocked") });

function signUpPanel(questions, setup) {
  if (setup?.needsOwnerDetails) return panel({ icon: "user-plus", text: t("auth.signUpTitle") }, t("auth.notOpenYet"));
  if (questions.signUpHeld()) return panel({ icon: "user-plus", text: t("auth.signUpTitle") }, "", heldNotice());
  const shortest = setting("min_username_length");
  return addStrengthMeter(panel({ icon: "user-plus", text: t("auth.signUpTitle") }, "", form("signup", [
    setting("invite_only") && inputField({
      id: "signup-invite", name: "inviteCode", label: t("auth.inviteCode"), autocomplete: "off", required: true,
      minlength: 16, maxlength: 64, value: invitedWith(), description: t("auth.inviteCodeHelp"),
    }),
    inputField({
      id: "signup-username", name: "username", label: t("auth.username"), autocomplete: "username", required: true,
      minlength: shortest, maxlength: Math.max(shortest, setting("max_username_length")),
    }),
    newPassword("signup-password", t("auth.password"), setting("min_password_length")),
    questions.askBirth(), consentFields(questions), parentalControls(),
  ], t("join.signUp"))), "#signup-password");
}

const signUpFailed = () => panel({ icon: "user-plus", text: t("auth.signUpTitle") }, t("common.unknownError"),
  el("button", { type: "button", class: "button button-secondary", icon: "refresh-cw", text: t("app.reload"), on: { click: () => location.reload() } }));

async function signUp(sent, text, values) {
  const { holdSignUp, readBirth } = await aboutYou();
  const age = readBirth(text);
  const consent = readConsent(text, (name) => values.has(name));
  const region = text("region");
  let answer;
  try {
    answer = await api("/api/auth/register", {
      method: "POST",
      body: {
        username: text("username"), password: text("password"),
        ...(setting("invite_only") ? { inviteCode: text("inviteCode") } : {}),
        age, consent, region,
      },
    });
  } catch (error) {
    // Young enough to need a parent's ok, on a forum that takes kids: ask for the grown-up instead.
    if (error.code === "kid_consent_needed") {
      const { askParentPanel } = await import("./kids.js");
      sent.replaceWith(askParentPanel({ age, country: consent.country, region }));
      setMessage();
      return;
    }
    if (error.code === "age_blocked") {
      holdSignUp();
      sent.replaceWith(heldNotice());
    }
    throw error;
  }
  // The account is there, but an admin lets it in first.
  if (answer?.approval === "pending") {
    sent.reset();
    setMessage(t("auth.pendingApproval"));
    return;
  }
  arrive(answer);
}

// ---- the page ------------------------------------------------------------------------------

async function signInPage({ main: root, user, setup, signal }) {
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
  root.append(signInPanel());
  // Signing in has to work without the sign-up form.
  const signUpPart = await aboutYou().then((questions) => signUpPanel(questions, setup), signUpFailed);
  if (!signal.aborted) root.append(signUpPart);
}

// ---- the first owner --------------------------------------------------------------------------

function setupPanel(selfHosted) {
  return addStrengthMeter(panel({ icon: "settings", text: t("auth.setupTitle") }, t("auth.setupIntro"), form("setup", [
    inputField({ id: "setup-site-name", name: "siteName", label: t("desk.branding.nameLabel"), autocomplete: "off", maxlength: 60 }),
    selectField({
      id: "setup-locale", name: "locale", label: t("auth.forumLanguage"), description: t("auth.forumLanguageHelp"),
      options: [{ value: "", label: t("auth.forumLanguageAuto") }, ...LOCALES.map(({ code, name }) => ({ value: code, label: name }))],
    }),
    inputField({
      id: "setup-owner-name", name: "ownerName", label: t("auth.ownerName"), description: t("auth.ownerNameHelp"), autocomplete: "off", required: true, maxlength: 80,
    }),
    inputField({
      id: "setup-owner-contact", name: "ownerContact", type: "email", label: t("auth.ownerContact"), description: t("auth.ownerContactHelp"), autocomplete: "off", required: true, maxlength: 254,
    }),
    inputField({ id: "setup-username", name: "username", label: t("auth.ownerUsername"), autocomplete: "username", required: true, minlength: 3, maxlength: 24 }),
    newPassword("setup-password", t("auth.password"), 12),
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
  const fields = ["username", "password", "setupKey", "siteName", "locale", "ownerName", "ownerContact"];
  const answer = await api("/api/setup", { method: "POST", body: Object.fromEntries(fields.map((name) => [name, text(name)])) });
  // The forum's name and language come with the page, so those need a full load.
  if (text("siteName").trim() || text("locale")) {
    arrive(answer);
    return;
  }
  setCsrfToken(answer?.csrfToken);
  await navigate("/");
  setMessage(t("auth.ownerCreated"));
}

const missingDetails = () => panel({ icon: "user-plus", text: t("auth.ownerName") }, t("auth.detailsNeeded"),
  el("a", { class: "button button-primary", icon: "settings", href: deskHref("/admin/settings"), text: t("admin.section.siteSettings") }));

/** On home: how a guest comes in, the first-run form when there's no owner yet, or what a new copy's owner still has to do. */
export function homeAccess(setup, user) {
  if (setup?.required) return firstRun(setup);
  if (setup?.needsOwnerDetails && user?.role === "owner") return missingDetails();
  return user ? null : panel({ icon: "log-in", text: t("auth.doorTitle") }, t("auth.signInBody"),
    el("a", { class: "button button-primary", icon: "log-in", href: SIGN_IN_PATH, text: t("common.signIn") }), passkeySignIn());
}

export const PAGES = {
  signin: signInPage,
  setup: ({ main: root, setup }) => { root.append(setup?.required ? firstRun(setup) : el("p", { class: "empty-state", text: t("auth.setupDone") })); },
};
export const ACTIONS = {};
export const FORMS = {
  signin: signIn, "signin-totp": sendCode, signup: signUp, "password-forgot": askForReset, "password-reset": resetPassword, setup: setUp,
};
