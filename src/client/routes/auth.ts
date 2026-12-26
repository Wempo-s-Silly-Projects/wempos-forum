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

// The auth concern: first-owner setup, the home route's guest door, and (since
// Accounts v2, 2026-12-15) the forum's own sign-in / sign-up page at /signin.
// Members and staff sign in right here again (POST /api/auth/login, then
// /api/auth/totp when 2FA is on; POST /api/auth/register for new accounts).
// Wempo Accounts is employee-only now: the page keeps one small link to it,
// and a `?wt` ticket from it still redeems at boot (sso.js, called from app.js).
import { addText, createForm, createInput, createSelect } from "../forms.ts";
import { api, fieldOf, setCsrfToken } from "../api.ts";
import { createPanel, element, mainContent, setMessage } from "../dom.ts";
import { state } from "../state.ts";
import { renderBannedScreen } from "../banned.ts";
import { focusPageHeading } from "../focus-utils.ts";
import { LOCALES, t } from "../i18n.ts";
import { FORUM_SIGN_IN_PATH, SSO_TOTP_CHALLENGE_KEY, markSsoStarted, wempoAccountsOrigin, wempoAccountsSignInUrl } from "../sso.ts";
import { passkeySignInButton } from "../passkeys.ts";
import { attachStrengthMeter } from "../password-strength.ts";
import { siteSetting } from "../site-settings.ts";
import { readSignupConsentForm, signupConsentSection } from "../signup-consent.ts";
import { birthDateField, readBirthDateForm, signupHoldActive, startSignupHold } from "../age-check.ts";
import { readRegion, signupStateField } from "../member-facts.ts";
import { parentalControlsNote } from "../safety-notices.ts";
import { createKidRequestPanel, isKidConsentError } from "../kid-pages.ts";

type FieldText = (name: string) => string;

interface SignInContext {
  session: { user?: unknown };
}

interface SetupContext {
  setupRequired?: boolean;
  setupLock?: SetupLock | undefined;
  selfHosted?: boolean;
}

// The home route's guest rung: a short door panel that sends people to the
// forum's own sign-in page. A registered passkey signs in right here.
function doorPanel(): void {
  const panel = createPanel(t("auth.doorTitle"), t("auth.signInBody"));
  const button = element("a", "button button-primary", t("common.signIn"));
  button.href = FORUM_SIGN_IN_PATH;
  panel.append(button);
  const passkey = passkeySignInButton();
  if (passkey) panel.append(passkey);
  mainContent().append(panel);
}

// The 2FA step's single-use challenge, held only between the two forms.
let pendingChallenge = "";

function signInPanel(): HTMLElement {
  const panel = createPanel(t("common.signIn"), t("auth.signInBody"));
  panel.append(createForm(document, "signin", [
    createInput(document, {
      id: "signin-username", name: "username", label: t("auth.username"),
      autoComplete: "username", required: true, minLength: 3, maxLength: 24,
    }),
    createInput(document, {
      id: "signin-password", name: "password", label: t("auth.password"),
      type: "password", autoComplete: "current-password", required: true, maxLength: 128,
    }),
  ], t("common.signIn")));
  const passkey = passkeySignInButton();
  if (passkey) panel.append(passkey);
  panel.append(forgotLinkSlot());
  if (siteSetting("kid_accounts_enabled") === true) {
    const parent = element("p", "kid-parent-link");
    const link = document.createElement("a");
    link.href = "/kids/parent";
    link.textContent = t("kids.parentSignInLink");
    parent.append(link);
    panel.append(parent);
  }
  return panel;
}

// --- recovery email (2026-12-20, api/recovery-email.ts) ---------------------
// "forgot your password?" shows only when the forum can send mail. Links in
// the mails land on /signin#reset=<token> or /signin#verify=<token>: the
// token rides the fragment, so it never reaches a server log or a Referer.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;
let pendingResetToken = "";
// #claim=<token>: an old member's link into their imported account
// (api/import/claim.ts). Same form as a reset, another address.
const CLAIM_PATTERN = /^[A-Za-z0-9_.-]{30,400}$/;
let pendingClaimToken = "";

function forgotLinkSlot(): HTMLElement {
  const slot = element("p", "forgot-password");
  slot.hidden = true;
  api<{ available?: unknown }>("/api/auth/recovery")
    .then((data) => {
      if (data.available !== true) return;
      const button = element("button", "button button-quiet", t("auth.forgotLink"));
      button.type = "button";
      button.addEventListener("click", () => {
        const step = forgotPanel();
        slot.closest(".panel")?.replaceWith(step);
        step.querySelector<HTMLElement>("#forgot-identity")?.focus?.();
      });
      slot.append(button);
      slot.hidden = false;
    })
    .catch(() => {});
  return slot;
}

function forgotPanel(): HTMLElement {
  const panel = createPanel(t("auth.forgotTitle"), t("auth.forgotBody"));
  panel.append(createForm(document, "password-forgot", [
    createInput(document, {
      id: "forgot-identity", name: "identity", label: t("auth.forgotIdentity"),
      autoComplete: "username", required: true, maxLength: 254,
    }),
  ], t("auth.forgotSend")));
  return panel;
}

function resetPanel(body = t("auth.resetBody")): HTMLElement {
  const panel = createPanel(t("auth.resetTitle"), body);
  panel.append(createForm(document, "password-reset", [
    createInput(document, {
      id: "reset-password", name: "password", label: t("feed.newPassword"),
      type: "password", autoComplete: "new-password", required: true,
      minLength: siteSetting("min_password_length"), maxLength: 128,
    }),
  ], t("auth.resetSave")));
  const input = panel.querySelector<HTMLInputElement>("#reset-password");
  if (input) attachStrengthMeter(document, input);
  return panel;
}

// Reads and clears a #reset= / #verify= / #claim= fragment, once.
function linkFromHash(): { kind: "reset" | "verify" | "claim"; token: string } | null {
  const match = /^#(reset|verify|claim)=(.+)$/.exec(location.hash);
  if (!match) return null;
  history.replaceState(history.state, "", location.pathname + location.search);
  const token = match[2] ?? "";
  if (match[1] === "claim") return CLAIM_PATTERN.test(token) ? { kind: "claim", token } : null;
  return TOKEN_PATTERN.test(token) ? { kind: match[1] === "reset" ? "reset" : "verify", token } : null;
}

async function confirmRecoveryEmail(token: string, signedIn: boolean): Promise<void> {
  try {
    await api("/api/auth/email/verify", { method: "POST", body: { token } });
    if (signedIn) state.router?.navigate("/?settings=security", { replace: true });
    setMessage(t("recoveryEmail.verified"));
  } catch (error) {
    if (signedIn) state.router?.navigate("/", { replace: true });
    throw error;
  }
}

async function submitForgot(_form: HTMLFormElement, text: FieldText): Promise<void> {
  await api("/api/auth/password/forgot", { method: "POST", body: { identity: text("identity") } });
  setMessage(t("auth.forgotSent"));
}

async function submitReset(form: HTMLFormElement, text: FieldText): Promise<void> {
  if (pendingClaimToken) {
    // An imported account's first password: say which name it goes with.
    const claimed = await api<{ username: string }>("/api/auth/claim", { method: "POST", body: { token: pendingClaimToken, password: text("password") } });
    pendingClaimToken = "";
    const panel = signInPanel();
    form.closest?.(".panel")?.replaceWith(panel);
    const name = panel.querySelector<HTMLInputElement>("#signin-username");
    if (name) name.value = claimed.username;
    setMessage(t("auth.resetDone"));
    return;
  }
  await api("/api/auth/password/reset", { method: "POST", body: { token: pendingResetToken, password: text("password") } });
  pendingResetToken = "";
  form.closest?.(".panel")?.replaceWith(signInPanel());
  setMessage(t("auth.resetDone"));
}

function totpPanel(): HTMLElement {
  const panel = createPanel(t("auth.totpTitle"), t("errors.codeRequired"));
  panel.id = "signin-totp-panel";
  panel.append(createForm(document, "signin-totp", [
    createInput(document, {
      id: "signin-totp-code", name: "code", label: t("twofa.codeOrBackup"),
      autoComplete: "one-time-code", required: true, minLength: 6, maxLength: 16,
    }),
  ], t("common.signIn")));
  return panel;
}

// invite_only (Discourse-parity E2): the code a staff member shared, from
// the form or a /signin?invite=<code> link. Shape only; the server decides.
const INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const inviteOnly = () => siteSetting("invite_only") === true;

function inviteFromLink(): string {
  const code = new URLSearchParams(location.search).get("invite") || "";
  return INVITE_CODE_PATTERN.test(code) ? code : "";
}

// After the server refused an age, this browser shows the refusal instead of
// the form for a day (age-check.ts), so a new answer can't be tried at once.
function signUpHeldNotice(): HTMLParagraphElement {
  const notice = document.createElement("p");
  notice.className = "empty-state signup-held";
  notice.textContent = t("errors.ageBlocked");
  return notice;
}

function signUpPanel(): HTMLElement {
  const panel = createPanel(t("auth.signUpTitle"));
  if (signupHoldActive()) {
    panel.append(signUpHeldNotice());
    return panel;
  }
  const inviteField = inviteOnly()
    ? [createInput(document, {
      id: "signup-invite", name: "inviteCode", label: t("auth.inviteCode"),
      autoComplete: "off", required: true, minLength: 16, maxLength: 64, value: inviteFromLink(),
      description: t("auth.inviteCodeHelp"),
    })]
    : [];
  panel.append(createForm(document, "signup", [
    ...inviteField,
    createInput(document, {
      id: "signup-username", name: "username", label: t("auth.username"),
      autoComplete: "username", required: true, minLength: siteSetting("min_username_length"),
      maxLength: Math.max(siteSetting("min_username_length"), siteSetting("max_username_length")),
    }),
    createInput(document, {
      id: "signup-password", name: "password", label: t("auth.password"),
      type: "password", autoComplete: "new-password", required: true,
      minLength: siteSetting("min_password_length"), maxLength: 128,
    }),
  ], t("join.signUp")));
  // Neutral age screen (age-check.js), then the consent boxes, split by
  // visitor country (signup-consent.js).
  const signUpForm = panel.querySelector('form[data-form="signup"]');
  const consentSection = signupConsentSection(document);
  signUpForm?.querySelector('button[type="submit"]')?.before(birthDateField(document), consentSection, parentalControlsNote(document));
  // Member facts (0131): the U.S. state picker sits right under the country.
  consentSection.querySelector("#signup-consent-country")?.closest(".form-field")?.after(signupStateField(document, consentSection));
  const passwordInput = panel.querySelector<HTMLInputElement>("#signup-password");
  if (passwordInput) attachStrengthMeter(document, passwordInput);
  return panel;
}

// Employees still have Wempo Accounts; everyone else never needs it. A
// cross-origin link, so the SPA router leaves it alone.
function employeeLink(): HTMLElement | "" {
  // No Accounts origin configured (beta, a self-hosted copy): no link.
  if (!wempoAccountsOrigin()) return "";
  const note = element("p", "muted employee-sign-in");
  const link = element("a", "", t("auth.employeeLink"));
  link.href = wempoAccountsSignInUrl(location.origin);
  link.addEventListener("click", () => markSsoStarted(window));
  note.append(link);
  return note;
}

function renderSignInRoute(context: SignInContext): void {
  const link = linkFromHash();
  if (link) {
    // One link at a time: a claim left open in this tab must never take the
    // password typed for a later reset link, or the other way round.
    pendingClaimToken = "";
    pendingResetToken = "";
  }
  if (link?.kind === "verify") {
    // Works signed in or out: the token alone proves the inbox.
    const signedIn = Boolean(context.session.user);
    void confirmRecoveryEmail(link.token, signedIn).catch((error: unknown) => {
      setMessage(String(fieldOf(error, "message") || t("errors.emailLinkInvalid")), true);
    });
    if (signedIn) return;
  }
  if (link?.kind === "claim" && !context.session.user) {
    pendingClaimToken = link.token;
    mainContent().append(resetPanel(""));
    return;
  }
  if (link?.kind === "reset" && !context.session.user) {
    pendingResetToken = link.token;
    mainContent().append(resetPanel());
    return;
  }
  if (context.session.user) {
    state.router?.navigate("/", { replace: true });
    return;
  }
  // A Wempo Accounts sign-in for a 2FA member lands here with a challenge
  // (sso.js): show only the code step, and read the challenge once.
  const stateChallenge = fieldOf(history.state, SSO_TOTP_CHALLENGE_KEY);
  const ssoChallenge = typeof stateChallenge === "string" ? stateChallenge : "";
  if (ssoChallenge) {
    history.replaceState({}, "", location.pathname);
    pendingChallenge = ssoChallenge;
    mainContent().append(totpPanel());
    return;
  }
  pendingChallenge = "";
  mainContent().append(signInPanel(), signUpPanel(), employeeLink());
}

// A signed-in answer: a full load so the header, tabs and session all pick
// up the new account in one go.
function finishSignIn(result: unknown): void {
  const token = fieldOf(result, "csrfToken");
  if (token) setCsrfToken(token);
  window.location.assign("/");
}

async function submitSignIn(form: HTMLFormElement, text: FieldText): Promise<void> {
  const username = text("username");
  const password = text("password");
  let result;
  try {
    result = await api("/api/auth/login", { method: "POST", body: { username, password } });
  } catch (error) {
    // The right password on a banned account: show why, until when, and the
    // appeal form. This is the only way in to it for a password sign-in.
    if (fieldOf(error, "banned") !== true) throw error;
    const main = mainContent();
    main.replaceChildren();
    renderBannedScreen(main, {
      reason: fieldOf(error, "reason"), expiresAt: fieldOf(error, "expiresAt"), caseId: fieldOf(error, "caseId"),
      username, password,
    });
    setMessage();
    focusPageHeading(main);
    return;
  }
  const challenge = fieldOf(result, "challenge");
  if (fieldOf(result, "totpRequired") && typeof challenge === "string") {
    pendingChallenge = challenge;
    setMessage();
    const step = totpPanel();
    form.closest?.(".panel")?.replaceWith(step);
    step.querySelector<HTMLElement>("#signin-totp-code")?.focus?.();
    return;
  }
  finishSignIn(result);
}

async function submitSignInTotp(_form: HTMLFormElement, text: FieldText): Promise<void> {
  const result = await api("/api/auth/totp", {
    method: "POST",
    body: { challenge: pendingChallenge, code: text("code") },
  });
  pendingChallenge = "";
  finishSignIn(result);
}

async function submitSignUp(form: HTMLFormElement, text: FieldText): Promise<void> {
  let result;
  const age = readBirthDateForm(form);
  const consent = readSignupConsentForm(form);
  const region = readRegion(form);
  try {
    result = await api("/api/auth/register", {
      method: "POST",
      body: {
        username: text("username"), password: text("password"),
        ...(inviteOnly() ? { inviteCode: text("inviteCode") } : {}),
        age, consent, region,
      },
    });
  } catch (error) {
    // Kid accounts (docs/kid-accounts.md): 9 to 12 in the US with the switch
    // on. No account yet: the form turns into the "ask a grown-up" step,
    // which sends only the parent's email (the facts below are not stored).
    if (isKidConsentError(error)) {
      const country = fieldOf(consent, "country");
      form.replaceWith(createKidRequestPanel(document, {
        age, country: typeof country === "string" ? country : "", region: typeof region === "string" ? region : "",
      }));
      setMessage();
      return;
    }
    // Refused age: start the one-day hold and take the form away. The error
    // still goes on to the normal message line.
    if (fieldOf(error, "code") === "age_blocked") {
      startSignupHold();
      form.replaceWith(signUpHeldNotice());
    }
    throw error;
  }
  // Member approval (must-approve-users): the account exists but has no
  // session until an admin approves it (202, no cookie). Say so and stay put.
  if (fieldOf(result, "approval") === "pending") {
    form.reset?.();
    setMessage(t("auth.pendingApproval"));
    return;
  }
  finishSignIn(result);
}

// A copy on its own server gets its key from forumctl, not from Cloudflare.
function setupForm(selfHosted = false): HTMLElement {
  const panel = createPanel(t("auth.setupTitle"), t("auth.setupIntro"));
  panel.append(createForm(document, "setup", [
    createInput(document, {
      id: "setup-site-name", name: "siteName", label: t("desk.branding.nameLabel"), autoComplete: "off", maxLength: 60,
    }),
    createSelect(document, {
      id: "setup-locale", name: "locale", label: t("auth.forumLanguage"), description: t("auth.forumLanguageHelp"),
      options: [{ value: "", label: t("auth.forumLanguageAuto") }, ...LOCALES.map(({ code, name }) => ({ value: code, label: name }))],
    }),
    createInput(document, {
      id: "setup-username", name: "username", label: t("auth.ownerUsername"),
      autoComplete: "username", required: true, minLength: 3, maxLength: 24,
    }),
    createInput(document, {
      id: "setup-password", name: "password", label: t("auth.password"),
      type: "password", autoComplete: "new-password", required: true, minLength: 12, maxLength: 128,
    }),
    createInput(document, {
      id: "setup-key", name: "setupKey", label: t("auth.setupSecret"), type: "password",
      autoComplete: "off", required: true, minLength: 32, maxLength: 4096,
      description: t(selfHosted ? "auth.setupSecretHelpServer" : "auth.setupSecretHelp"),
    }),
  ], t("auth.createOwner")));
  // Batch F: client-only strength meter on the new password; it never
  // sends the password anywhere, no new rule beyond 12.
  const passwordInput = panel.querySelector<HTMLInputElement>("#setup-password");
  if (passwordInput) attachStrengthMeter(document, passwordInput);
  return panel;
}

// What keeps the setup form shut: "open" means nothing does, "code" means only
// the SETUP_SECRET does (missing, short or easy to guess).
export type SetupLock = "open" | "code" | "secrets";

function lockedReason({ setupLock, selfHosted }: SetupContext): string {
  if (selfHosted) return t("auth.lockedBodyServer");
  return setupLock === "code" ? t("auth.lockedCode") : t("auth.lockedBody");
}

function renderSetupLocked(setup: SetupContext): void {
  const panel = createPanel(
    t("auth.lockedTitle"),
    lockedReason(setup),
  );
  mainContent().append(panel);
}

// The first-run form, or what is missing before it can open.
function renderFirstRun(setup: SetupContext): void {
  if (setup.setupLock === "open") mainContent().append(setupForm(setup.selfHosted));
  else renderSetupLocked(setup);
}

function renderHomeAccess(session: { user?: unknown }, setup: SetupContext): void {
  if (setup.setupRequired) {
    renderFirstRun(setup);
    return;
  }
  if (!session.user) doorPanel();
}

function renderSetupRoute(context: SetupContext): void {
  if (context.setupRequired) {
    renderFirstRun(context);
    return;
  }
  addText(document, mainContent(), "p", t("auth.setupDone"), "empty-state");
}

async function submitSetupForm(_form: HTMLFormElement, text: FieldText): Promise<void> {
  const result = await api<{ csrfToken?: unknown }>("/api/setup", {
    method: "POST",
    body: {
      username: text("username"),
      password: text("password"),
      setupKey: text("setupKey"),
      siteName: text("siteName"),
      locale: text("locale"),
    },
  });
  setCsrfToken(result.csrfToken);
  // The forum's name and language are stamped into the page by the worker, so
  // a full load shows them.
  if (text("siteName").trim() || text("locale")) {
    location.assign("/");
    return;
  }
  state.router?.navigate("/");
  setMessage(t("auth.ownerCreated"));
}

// The registration seam: FORM_HANDLERS merges into submitForm's dispatch map;
// renderSetupRoute takes the setup entry of renderRoute's renderer table and
// renderHomeAccess stays the home route's access gate (called from feed.js's
// renderHome until the feed task moves it).
export const FORM_HANDLERS = {
  setup: (form: HTMLFormElement, text: FieldText) => submitSetupForm(form, text),
  signin: (form: HTMLFormElement, text: FieldText) => submitSignIn(form, text),
  "signin-totp": (form: HTMLFormElement, text: FieldText) => submitSignInTotp(form, text),
  signup: (form: HTMLFormElement, text: FieldText) => submitSignUp(form, text),
  "password-forgot": (form: HTMLFormElement, text: FieldText) => submitForgot(form, text),
  "password-reset": (form: HTMLFormElement, text: FieldText) => submitReset(form, text),
};

export { renderHomeAccess, renderSetupRoute, renderSignInRoute };
