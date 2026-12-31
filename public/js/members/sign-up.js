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

// Making an account. What stands in somebody's way is said where they can see
// it, in their own language, and what they typed is never lost.
import { api, setCsrfToken } from "../core/api.js";
import { arrive } from "../core/arrive.js";
import { el, panel, setMessage } from "../core/dom.js";
import { form, inputField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { haveAccount } from "../core/join-panel.js";
import { navigate } from "../core/router.js";
import { setting } from "../core/site.js";
import { safeLegalUrl } from "../shared/legal-url.js";
import { signUpFields } from "./sign-up-fields.js";
import { addStrengthMeter } from "./strength.js";

const PARENTAL_CONTROLS_URL = "https://consumer.ftc.gov/articles/how-use-parental-controls-keep-your-kid-safer-online";

// The questions about you are only for signing up, so they're not in the first download.
const aboutYou = () => import("./about-you.js");

// ---- when it can't be here at all ------------------------------------------------

// The door in front of the forum (Cloudflare) turns some networks away from
// signing up. Its answer is a page, not one of the forum's own, so it has no reason in it.
const isClosedHere = ({ status, isUnreadable }) => status === 403 && isUnreadable === true;
const closedNotice = () => el("p", { class: "empty-state signup-held", role: "alert", text: t("auth.signupClosedHere") });

// ---- the name and the password ------------------------------------------------------

// Latin letters that aren't a plain one with a mark on it.
const PLAIN = Object.freeze({ ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ħ: "h", ı: "i", ŋ: "n", ə: "e", ɔ: "o", ɛ: "e", ƙ: "k", ɗ: "d", ɓ: "b" });
const plainLetter = (letter) => {
  const plain = PLAIN[letter.toLowerCase()];
  if (!plain) return letter;
  return letter === letter.toLowerCase() ? plain : plain[0].toUpperCase() + plain.slice(1);
};

/**
 * What somebody types, as a name that fits: "José Peña" becomes "Jose_Pena".
 * Other alphabets stay as they are, and then the rule says what to do.
 */
export const tidyName = (typed) => [...typed.normalize("NFD").replace(/(?<=\p{Script=Latin})\p{M}+/gu, "").normalize("NFC")].map(plainLetter).join("")
  .replace(/['’ʻ]/g, "").replace(/[\s.-]+/g, "_");

/** The browser's own bubble with the rule in it, in the reader's language. */
function explain(field) {
  const input = field.querySelector("input");
  const rule = field.querySelector(".form-note").textContent;
  const check = () => {
    input.removeAttribute("aria-invalid");
    input.setCustomValidity("");
    const { tooShort, tooLong, patternMismatch } = input.validity;
    if (tooShort || tooLong || patternMismatch) input.setCustomValidity(rule);
  };
  const read = () => {
    const [tidy, at] = [input.name === "username" ? tidyName(input.value) : input.value, input.selectionStart];
    if (tidy !== input.value) {
      input.value = tidy;
      input.setSelectionRange(at, at);
    }
    check();
  };
  input.addEventListener("input", (event) => (event.isComposing ? check() : read()));
  // An accent typed with two keys, or letters picked from a list (Japanese, Chinese), are only there now.
  input.addEventListener("compositionend", read);
  if (input.type === "password") input.after(showButton(input));
  return field;
}

function showButton(input) {
  const button = el("button", { type: "button", class: "button button-quiet password-show", icon: "eye", text: t("auth.showPassword") });
  button.addEventListener("click", () => {
    const isShown = input.type === "password";
    input.type = isShown ? "text" : "password";
    button.textContent = t(isShown ? "auth.hidePassword" : "auth.showPassword");
  });
  return button;
}

// ---- the boxes the law asks for ---------------------------------------------------------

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
  }, (error) => {
    // Better to know now than after filling in the whole form.
    if (isClosedHere(error)) group.closest("form")?.replaceWith(closedNotice());
  });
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

const box = (...parts) => panel({ icon: "user-plus", text: t("auth.signUpTitle") }, "", ...parts);

/** Who needs a code to join. While an experiment runs, the forum lets some visitors in without one. */
async function readDoor() {
  if (!setting("invite_only")) return { needsCode: false };
  // No answer is the closed door: the forum checks again when the form is sent.
  const { arms } = await api("/api/experiments").catch(() => ({ arms: {} }));
  const group = arms["open-signups"];
  return { needsCode: group !== "b", isLimited: group === "a" };
}

const inviteField = () => inputField({
  id: "signup-invite", name: "inviteCode", label: t("auth.inviteCode"), autocomplete: "off", required: true,
  minlength: 16, maxlength: 64, value: invitedWith(), description: t("auth.inviteCodeHelp"),
});

function signUpPanel(questions, { needsCode, isLimited }) {
  if (questions.signUpHeld()) return box(heldNotice());
  return addStrengthMeter(box(isLimited && el("p", { class: "notice", text: t("auth.signupsLimited") }), form("signup", [
    needsCode && inviteField(),
    ...signUpFields().map(explain), questions.askBirth(), consentFields(questions), parentalControls(),
  ], t("join.signUp"))), "#signup-password");
}

const signUpFailed = () => box(el("p", { class: "muted", text: t("common.unknownError") }),
  el("button", { type: "button", class: "button button-secondary", icon: "refresh-cw", text: t("app.reload"), on: { click: () => location.reload() } }));

// ---- sending it ---------------------------------------------------------------------

// Which box each reason is about.
const ABOUT = Object.freeze({
  username_shape: "signup-username", username_length: "signup-username", username_taken: "signup-username", username_not_allowed: "signup-username",
  password_length: "signup-password", password_short: "signup-password", password_variety: "signup-password", invite_needed: "signup-invite", age_required: "signup-birth-month",
  country_required: "signup-consent-country", state_required: "signup-region",
});

/** Puts them in the box that needs another look. */
function pointAt(code, sent) {
  const input = Object.hasOwn(ABOUT, code) && sent.querySelector(`#${ABOUT[code]}`);
  if (!input) return;
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-errormessage", "error-message");
  input.addEventListener("input", () => input.removeAttribute("aria-invalid"), { once: true });
  input.focus();
  if (input.type === "text") input.select();
}

const STALE = ["session_expired", "csrf_stale"];

/** Sends it. Somebody who took their time gets a new session and never notices. */
async function register(body) {
  const send = (path) => api(path, { method: "POST", body });
  try {
    return await send("/api/auth/register");
  } catch (error) {
    if (!STALE.includes(error.code)) throw error;
    setCsrfToken((await api("/api/session"))?.csrfToken);
    return send("/api/auth/register?again=1");
  }
}

async function signUp(sent, text, values) {
  const { holdSignUp, readBirth } = await aboutYou();
  const age = readBirth(text);
  const consent = readConsent(text, (name) => values.has(name));
  const region = text("region");
  let answer;
  try {
    answer = await register({
      username: text("username"), password: text("password"),
      ...(sent.querySelector("#signup-invite") ? { inviteCode: text("inviteCode") } : {}),
      age, consent, region,
    });
  } catch (error) {
    // Young enough to need a parent's ok, on a forum that takes kids: ask for the grown-up instead.
    if (error.code === "kid_consent_needed") {
      const { askParentPanel } = await import("./kids.js");
      sent.replaceWith(askParentPanel({ age, country: consent.country, region }));
      setMessage();
      return;
    }
    if (isClosedHere(error)) {
      sent.replaceWith(closedNotice());
      setMessage();
      return;
    }
    if (error.code === "age_blocked") {
      holdSignUp();
      sent.replaceWith(heldNotice());
    }
    // The door closed while they were typing: now there's a box for a code.
    if (error.code === "invite_needed" && !sent.querySelector("#signup-invite")) sent.prepend(inviteField());
    pointAt(error.code, sent);
    throw error;
  }
  // The account is there, but an admin lets it in first.
  if (answer?.approval === "pending") {
    sent.reset();
    setMessage(t("auth.pendingApproval"));
    return;
  }
  arrive(answer, true);
}

// ---- the page ----------------------------------------------------------------------------

async function signUpPage({ main: root, user, signal }) {
  if (user) {
    navigate("/", { replace: true });
    return;
  }
  const signUpPart = await Promise.all([aboutYou(), readDoor()]).then(([questions, door]) => signUpPanel(questions, door), signUpFailed);
  if (!signal.aborted) root.append(signUpPart, haveAccount());
}

export const PAGES = { register: signUpPage };
export const FORMS = { signup: signUp };
