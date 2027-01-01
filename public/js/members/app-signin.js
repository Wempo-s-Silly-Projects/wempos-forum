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

// Signing in to one of the forum's apps through the browser: the page an app
// opens to ask "is this you?", and the list of signed-in apps in settings
// (module app-sign-in). What an app may ask for is in shared/app-signin.js.
import { api } from "../core/api.js";
import { rememberPlace } from "../core/arrive.js";
import { el, heading, panel, setMessage } from "../core/dom.js";
import { form, inputField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";
import { APP_NAMES, appReturnAddress, readAppRequest } from "../shared/app-signin.js";
import { longDate } from "./bits.js";
import { signInDoor } from "./sign-in.js";

const APPS = "/api/me/apps";
const PICTURES = Object.freeze({ cli: "terminal", desktop: "terminal", mobile: "smartphone", admin: "shield-check" });
const isStaff = ({ role }) => role === "owner" || role === "admin";

const warning = (text) => el("p", { class: "app-signin-warning", icon: "triangle-alert", text });

// What the page in front of you is about. Taken from the address each time it's drawn.
let ask = null;

// ---- the page -------------------------------------------------------------------------

/** Swaps what the panel says, and reads it out. */
function show(...parts) {
  const box = document.querySelector(".app-signin-panel");
  setMessage();
  box.replaceChildren(...parts);
  box.tabIndex = -1;
  box.focus();
}

/** Back to the app. Some browsers only follow such a link after a press, so it stays on the page. */
function goBack(to, text) {
  show(el("p", { text }), el("a", { class: "button button-secondary", icon: "arrow-right", href: to, text: t("appSignIn.open") }));
  location.assign(to);
}

async function sayYes(proof = {}) {
  const { app, challenge, state, port, device, wantsDesk } = ask;
  const answer = await api("/api/app-signin/approve", {
    method: "POST", body: { app, challenge, state, port, device, desk: wantsDesk ? "1" : "", ...proof },
  });
  if (answer.to) {
    goBack(answer.to, t("appSignIn.done"));
    return;
  }
  show(el("h2", { text: t("appSignIn.code") }), el("p", {}, el("output", { class: "app-signin-code", text: answer.code })),
    el("p", { text: t("appSignIn.codeNote") }), warning(t("appSignIn.codeCareful")));
}

function sayNo() {
  if (ask.isTyped) show(el("p", { text: t("appSignIn.denied") }));
  else goBack(appReturnAddress(ask, { error: "denied" }), t("appSignIn.denied"));
}

const noButton = () => el("button", { type: "button", class: "button button-secondary", icon: "x", data: { action: "app-signin-no" }, text: t("ownership.decline") });

/** Yes and no. The admin tools take the password and a code as well. */
function answers(user) {
  if (!ask.wantsDesk) {
    return el("div", { class: "form-actions" },
      el("button", { type: "button", class: "button button-primary", icon: "check", data: { action: "app-signin-yes" }, text: t("appSignIn.yes") }), noButton());
  }
  if (!isStaff(user)) return [el("p", { text: t("admin.staffOnly") }), noButton()];
  if (!user.totpEnabled) return [el("p", {}, el("a", { href: "/?settings=twofactor", text: t("ownership.setUpTwoStep") })), noButton()];
  return [form("app-signin-desk", [
    inputField({ id: "app-signin-password", name: "currentPassword", label: t("feed.currentPassword"), type: "password", autocomplete: "current-password", required: true, maxlength: 128 }),
    inputField({ id: "app-signin-code", name: "code", label: t("twofa.codeOrBackup"), autocomplete: "one-time-code", required: true, minlength: 6, maxlength: 16 }),
  ], t("appSignIn.yes")), noButton()];
}

function question(user) {
  const app = APP_NAMES[ask.app];
  const box = panel({ icon: PICTURES[ask.app], text: app }, "",
    el("p", { text: t("appSignIn.asks", { app, name: user.username }) }),
    ask.device && el("p", { class: "muted", text: t("appSignIn.device", { device: ask.device }) }),
    el("p", { text: t("appSignIn.gets") }),
    (ask.wantsDesk || isStaff(user)) && el("p", { text: t(ask.wantsDesk ? "appSignIn.desk" : "appSignIn.noDesk") }),
    warning(t("appSignIn.careful")),
    ask.isTyped && warning(t("appSignIn.codeCareful")),
    ask.port && warning(t("appSignIn.addressCareful")),
    answers(user));
  box.classList.add("app-signin-panel");
  return box;
}

function page({ main, user }) {
  const params = new URLSearchParams(location.search);
  ask = readAppRequest((name) => params.get(name));
  main.append(heading({ icon: "log-in", text: t("appSignIn.title") }));
  if (!ask) main.append(el("p", { class: "error-copy", text: t("appSignIn.broken") }));
  else if (user) main.append(question(user));
  else {
    main.append(el("p", { text: t("appSignIn.guest", { app: APP_NAMES[ask.app] }) }));
    // Signed in or signed up, they come back here to answer.
    rememberPlace(location.pathname + location.search);
    signInDoor(main);
  }
}

// ---- signed-in apps, in settings ----------------------------------------------------------

function appRow({ id, name, device, desk, lastUsedAt }, refresh) {
  const out = el("button", { type: "button", class: "button button-quiet", icon: "logout", text: t("common.signOut") });
  out.addEventListener("click", async () => {
    out.disabled = true;
    try {
      await api(`${APPS}/${id}`, { method: "DELETE" });
      await refresh();
    } catch (error) {
      setMessage(error.message, true);
      out.disabled = false;
    }
  });
  const facts = [device && `"${device}"`, desk && t("appSignIn.withDesk"), t("apiKeys.lastUsed", { when: longDate(lastUsedAt) })];
  return el("li", { class: "api-key" }, el("strong", { text: APP_NAMES[name] ?? name }), " ",
    el("span", { class: "muted", text: facts.filter(Boolean).join(" · ") }), " ", out);
}

/** The panel, or null when the feature is off or the list can't be read. */
export async function appsPanel() {
  if (!moduleOptedIn("app-sign-in")) return null;
  const first = await api(APPS).catch(() => null);
  if (!first) return null;
  const list = el("ul", { class: "api-keys-list" });
  const paint = ({ apps }) => list.replaceChildren(...(apps.length
    ? apps.map((app) => appRow(app, refresh)) : [el("li", { class: "muted", text: t("appSignIn.none") })]));
  const refresh = async () => paint(await api(APPS));
  paint(first);
  const box = panel({ icon: "smartphone", text: t("appSignIn.listTitle") }, t("appSignIn.listNote"), list);
  box.classList.add("apps-panel");
  return box;
}

/** A second press while the first is on its way would be refused as a second yes. */
async function yes(button) {
  button.disabled = true;
  try {
    await sayYes();
  } finally {
    button.disabled = false;
  }
}

export const PAGES = { "app-signin": page };
export const ACTIONS = { "app-signin-yes": yes, "app-signin-no": sayNo };
export const FORMS = { "app-signin-desk": (_sent, text) => sayYes({ currentPassword: text("currentPassword"), code: text("code") }) };
