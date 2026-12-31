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

// Kid accounts with a parent's ok (docs/kid-accounts.md): asking for a
// grown-up while signing up, the parent's consent page, the kid's setup page,
// the parent's page and the owner's review list. The links in the mails carry
// their key behind the #, so it never reaches a server log.
import { api, setCsrfToken } from "../core/api.js";
import { el, heading, panel, setMessage } from "../core/dom.js";
import { inputField, submitButton } from "../core/forms.js";
import { t, tPlain } from "../core/i18n.js";

const KEY = /^[A-Za-z0-9_-]{20,200}$/;

export function keyFromHash(hash) {
  const key = new URLSearchParams(hash.replace(/^#/, "")).get("token") ?? "";
  return KEY.test(key) ? key : "";
}

const line = (text, options = {}) => el("p", { text, ...options });

const tickBox = (id, label) => el("div", { class: "form-field form-check" },
  el("input", { type: "checkbox", id, name: id }), el("label", { for: id, text: label }));

/** A form that looks after itself: send(text, ticked) runs once at a time and its trouble goes on the message line. */
function ownForm(fields, label, send) {
  const form = el("form", {}, ...fields, submitButton(label));
  let busy = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    setMessage(t("app.saving"));
    const values = new FormData(form);
    try {
      setMessage(await send((name) => String(values.get(name) ?? "").trim(), (name) => values.has(name)) ?? "");
    } catch (error) {
      setMessage(error.message, true);
    } finally {
      busy = false;
    }
  });
  return form;
}

// ---- signing up: ask a grown-up ----------------------------------------------------

/** Instead of the sign-up form. facts: { age, country, region }, and only the parent's email is kept. */
export function askParentPanel(facts) {
  const box = panel({ icon: "cake", text: t("kids.askParentTitle") }, t("kids.askParentIntro"), ownForm([
    inputField({ id: "kid-parent-email", name: "parentEmail", label: t("kids.parentEmail"), type: "email", autocomplete: "off", required: true, maxlength: 254 }),
  ], t("kids.sendToParent"), async (text) => {
    const { code = "", days = "" } = await api("/api/auth/kid-request", { method: "POST", body: { ...facts, parentEmail: text("parentEmail") } });
    box.replaceWith(panel({ icon: "mail", text: t("kids.sentTitle") }, tPlain("kids.sentBody", { code, days: String(days) })));
  }));
  return box;
}

// ---- the parent's consent page ------------------------------------------------------

const letter = (text, name) => {
  const box = el("pre", { class: name, text });
  box.style.whiteSpace = "pre-wrap";
  return box;
};

const formToPrint = ({ inbox = "", code = "", form = "" }) => panel({ icon: "scroll", text: t("kids.formTitle") }, tPlain("kids.formBody", { inbox, code }),
  letter(form, "kid-form"),
  el("button", { type: "button", class: "button button-secondary", icon: "scroll", text: t("kids.print"), on: { click: () => print() } }));

async function consentPage({ main, signal }) {
  main.append(heading({ icon: "shield-check", text: t("kids.consentTitle") }));
  const token = keyFromHash(location.hash);
  if (!token) {
    main.append(line(t("kids.linkMissing")));
    return;
  }
  const info = await api(`/api/kids/consent?token=${encodeURIComponent(token)}`, { signal });
  if (info.status === "approved") {
    main.append(line(t("kids.alreadyApproved")));
    return;
  }
  const form = ownForm([
    tickBox("kid-agree", t("kids.consentAgree")), tickBox("kid-public", t("kids.consentPublicPosts")), tickBox("kid-dms", t("kids.consentDms")),
  ], t("kids.consentNext"), async (_text, ticked) => {
    const answer = await api("/api/kids/consent", {
      method: "POST", body: { token, agree: ticked("kid-agree"), publicPosts: ticked("kid-public"), dms: ticked("kid-dms") },
    });
    form.replaceWith(formToPrint(answer));
  });
  main.append(line(t("kids.consentIntro")), letter(info.notice ?? "", "kid-notice"), form);
}

// ---- the kid's setup page -------------------------------------------------------------

function setupPage({ main }) {
  const token = keyFromHash(location.hash);
  if (!token) {
    main.append(heading({ icon: "users", text: t("kids.setupTitle") }), line(t("kids.linkMissing")));
    return;
  }
  main.append(panel({ icon: "users", text: t("kids.setupTitle") }, t("kids.setupIntro"), ownForm([
    inputField({ id: "kid-username", name: "username", label: t("auth.username"), autocomplete: "username", required: true, minlength: 3, maxlength: 24 }),
    inputField({
      id: "kid-password", name: "password", label: t("auth.password"), type: "password", autocomplete: "new-password", required: true, minlength: 12, maxlength: 128,
    }),
  ], t("kids.setupSubmit"), async (text) => {
    const answer = await api("/api/auth/kid-setup", { method: "POST", body: { token, username: text("username"), password: text("password") } });
    setCsrfToken(answer?.csrfToken);
    location.assign("/");
  })));
}

// ---- the parent's page ------------------------------------------------------------------

const askForLink = () => panel({ icon: "users", text: t("kids.parentTitle") }, t("kids.parentAskIntro"), ownForm([
  inputField({ id: "kid-parent-username", name: "username", label: t("kids.username"), autocomplete: "off", required: true, maxlength: 24 }),
], t("kids.parentSendLink"), async (text) => {
  await api("/api/kids/parent/link", { method: "POST", body: { username: text("username") } });
  document.querySelector("#kid-parent-username").value = "";
  return t("kids.parentLinkSent");
}));

const CHOICES = Object.freeze([
  { action: "suspend", label: "kids.actionSuspend", fits: (kid) => kid.status !== "suspended" },
  { action: "resume", label: "kids.actionResume", fits: (kid) => kid.status === "suspended" },
  { action: "turned_13", label: "kids.actionTurned13", confirm: "kids.confirmTurned13", fits: () => true },
  { action: "delete", label: "kids.actionDelete", confirm: "kids.confirmDelete", fits: () => true },
]);

function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function overview(token, kid) {
  const choice = ({ action, label, confirm }) => ownForm(confirm ? [tickBox(`kid-confirm-${action}`, t(confirm))] : [], t(label), async (_text, ticked) => {
    await api("/api/kids/parent", { method: "POST", body: { token, action, ...(confirm ? { confirm: ticked(`kid-confirm-${action}`) } : {}) } });
    // The link worked once and is used up now.
    box.replaceChildren(line(t("kids.actionDone")), askForLink());
  });
  const list = (rows = []) => el("ul", {}, rows.map((parts) => el("li", { text: parts.filter(Boolean).join(" · ") })));
  const box = el("div", { class: "kid-parent" },
    heading(kid.username, 2),
    line(t("kids.parentStatus", { status: t(kid.status === "suspended" ? "kids.statusSuspended" : "kids.statusLive") })),
    el("div", { class: "kid-parent-actions" }, CHOICES.filter(({ fits }) => fits(kid)).map(choice)),
    heading({ icon: "shield-check", text: t("kids.parentConsents") }, 3),
    list(kid.consents?.map((row) => [row.method, row.consentedAt, row.revokedAt])),
    heading({ icon: "pen", text: t("kids.parentChanges") }, 3),
    list(kid.changes?.map((row) => [row.at, row.change, row.by])),
    heading({ icon: "download", text: t("kids.parentData") }, 3),
    el("button", {
      type: "button", class: "button button-secondary", icon: "download", text: t("kids.parentDownload"),
      on: { click: () => download(`${kid.username || "account"}-data.json`, kid.data ?? {}) },
    }));
  return box;
}

async function parentPage({ main, signal }) {
  main.append(heading({ icon: "users", text: t("kids.parentTitle") }));
  const token = keyFromHash(location.hash);
  main.append(token ? overview(token, await api(`/api/kids/parent?token=${encodeURIComponent(token)}`, { signal })) : askForLink());
}

// ---- the owner's review list ---------------------------------------------------------------

const STATUS = Object.freeze({ waiting: "kids.statusWaiting", parent_ticked: "kids.statusTicked", approved: "kids.statusApproved" });
const VERDICTS = Object.freeze([
  { verb: "approve", label: "kids.approve", done: "kids.statusApproved" },
  { verb: "refuse", label: "kids.refuse", done: "kids.refused" },
]);

function request({ id, code, parentEmail, region, status }) {
  const answer = ({ verb, label, done }) => ownForm([
    inputField({ id: `kid-review-${verb}-${Number(id)}`, name: "code", label: t("kids.reviewCode"), autocomplete: "off", required: true, maxlength: 16 }),
  ], t(label), async (text) => {
    await api(`/api/admin/kid-requests/${Number(id)}/${verb}`, { method: "POST", body: { code: text("code") } });
    row.replaceChildren(line(`${code} · ${t(done)}`));
  });
  const row = el("li", {}, line([code, parentEmail, region, t(STATUS[status] ?? STATUS.waiting)].join(" · ")),
    status === "approved" ? null : VERDICTS.map(answer));
  return row;
}

async function reviewPage({ main, signal }) {
  main.append(heading({ icon: "scroll", text: t("kids.reviewTitle") }));
  const { active, requests = [] } = await api("/api/admin/kid-requests", { signal });
  if (active !== true) main.append(line(t("kids.reviewOff"), { class: "muted" }));
  if (requests.length === 0) main.append(line(t("kids.reviewEmpty")));
  else main.append(line(t("kids.reviewIntro")), el("ul", { class: "kid-review" }, requests.map(request)));
}

export const PAGES = { "kids-consent": consentPage, "kids-setup": setupPage, "kids-parent": parentPage, "kids-review": reviewPage };
export const ACTIONS = {};
export const FORMS = {};
