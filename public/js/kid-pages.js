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

// Kid accounts with a parent's ok (docs/kid-accounts.md, api/kid-accounts.ts):
// the sign-up step that asks for a grown-up's email, the parent's consent
// page, the kid's setup page, the parent dashboard and the owner's review
// queue. Every form here handles its own submit (no data-form), and all text
// goes in through textContent.
import { api, fieldOf } from "./api.js";
import { addHeading, createPanel, mainContent, setMessage } from "./dom.js";
import { createInput } from "./forms.js";
import { t, tPlain } from "./i18n.js";
import { tokenFromHash } from "./kid-token.js";

                                    

                                  
                        
                           
                          
 

const text = (doc          , tag        , value        , className = "")              => {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  node.textContent = value;
  return node;
};

const str = (value         )         => (typeof value === "string" ? value : "");

function checkbox(doc          , id        , label        )                 {
  const wrap = doc.createElement("div");
  wrap.className = "form-field form-check";
  const input = doc.createElement("input");
  input.type = "checkbox";
  input.id = id;
  input.name = id;
  const tag = doc.createElement("label");
  tag.htmlFor = id;
  tag.textContent = label;
  wrap.append(input, tag);
  return wrap;
}

const ticked = (form                 , id        )          =>
  form.querySelector                  (`#${id}`)?.checked === true;

const valueOf = (form                 , name        )         =>
  String((form.elements.namedItem(name)                           )?.value ?? "").trim();

// A form that submits itself once at a time and shows errors on the status line.
function selfForm(doc          , fields        , label        , onSubmit                                          )                  {
  const form = doc.createElement("form");
  form.append(...fields);
  const submit = doc.createElement("button");
  submit.type = "submit";
  submit.className = "button button-primary";
  submit.textContent = label;
  form.append(submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (form.dataset.kidBusy === "true") return;
    form.dataset.kidBusy = "true";
    setMessage(t("app.saving"));
    onSubmit(form).then(() => undefined, (error         ) => {
      setMessage((error                        )?.message ?? String(error), true);
    }).finally(() => { delete form.dataset.kidBusy; });
  });
  return form;
}


// ---- sign-up: ask for a grown-up ---------------------------------------------

export function createKidRequestPanel(doc          , facts                 )              {
  const panel = createPanel(t("kids.askParentTitle"), t("kids.askParentIntro"));
  const form = selfForm(doc, [
    createInput(doc, { id: "kid-parent-email", name: "parentEmail", label: t("kids.parentEmail"), type: "email", autoComplete: "off", required: true, maxLength: 254 }),
  ], t("kids.sendToParent"), async (node) => {
    const reply = await api      ("/api/auth/kid-request", {
      method: "POST",
      body: { age: facts.age, country: facts.country, region: facts.region, parentEmail: valueOf(node, "parentEmail") },
    });
    setMessage("");
    const done = createPanel(t("kids.sentTitle"), tPlain("kids.sentBody", { code: str(reply.code), days: String(reply.days ?? "") }));
    panel.replaceWith(done);
  });
  panel.append(form);
  return panel;
}

// ---- the parent's consent page (/kids/consent#token=...) ----------------------

export async function renderKidConsentPage(doc          , hash        )                {
  const main = mainContent();
  addHeading(main, t("kids.consentTitle"));
  const token = tokenFromHash(hash);
  if (!token) { main.append(text(doc, "p", t("kids.linkMissing"))); return; }
  const info = await api      (`/api/kids/consent?token=${encodeURIComponent(token)}`);
  if (info.status === "approved") { main.append(text(doc, "p", t("kids.alreadyApproved"))); return; }
  main.append(text(doc, "p", t("kids.consentIntro")));
  const notice = text(doc, "pre", str(info.notice), "kid-notice");
  notice.style.whiteSpace = "pre-wrap";
  main.append(notice);
  const form = selfForm(doc, [
    checkbox(doc, "kid-agree", t("kids.consentAgree")),
    checkbox(doc, "kid-public", t("kids.consentPublicPosts")),
    checkbox(doc, "kid-dms", t("kids.consentDms")),
  ], t("kids.consentNext"), async (node) => {
    const reply = await api      ("/api/kids/consent", {
      method: "POST",
      body: { token, agree: ticked(node, "kid-agree"), publicPosts: ticked(node, "kid-public"), dms: ticked(node, "kid-dms") },
    });
    setMessage("");
    node.replaceWith(consentFormPanel(doc, reply));
  });
  main.append(form);
}

function consentFormPanel(doc          , reply      )              {
  const panel = createPanel(t("kids.formTitle"), tPlain("kids.formBody", { inbox: str(reply.inbox), code: str(reply.code) }));
  const form = text(doc, "pre", str(reply.form), "kid-form");
  form.style.whiteSpace = "pre-wrap";
  const print = text(doc, "button", t("kids.print"), "button");
  (print                     ).type = "button";
  print.addEventListener("click", () => doc.defaultView?.print());
  panel.append(form, print);
  return panel;
}

// ---- the kid's setup page (/kids/setup#token=...) ------------------------------

export function renderKidSetupPage(doc          , hash        , onSignedIn                          )       {
  const main = mainContent();
  const token = tokenFromHash(hash);
  if (!token) { addHeading(main, t("kids.setupTitle")); main.append(text(doc, "p", t("kids.linkMissing"))); return; }
  const panel = createPanel(t("kids.setupTitle"), t("kids.setupIntro"));
  panel.append(selfForm(doc, [
    createInput(doc, { id: "kid-username", name: "username", label: t("auth.username"), autoComplete: "username", required: true, minLength: 3, maxLength: 24 }),
    createInput(doc, { id: "kid-password", name: "password", label: t("auth.password"), type: "password", autoComplete: "new-password", required: true, minLength: 12, maxLength: 128 }),
  ], t("kids.setupSubmit"), async (node) => {
    const reply = await api("/api/auth/kid-setup", {
      method: "POST", body: { token, username: valueOf(node, "username"), password: valueOf(node, "password") },
    });
    setMessage("");
    onSignedIn(reply);
  }));
  main.append(panel);
}

// ---- the parent dashboard (/kids/parent, #token=... after the email link) -----

export async function renderKidParentPage(doc          , hash        )                {
  const main = mainContent();
  addHeading(main, t("kids.parentTitle"));
  const token = tokenFromHash(hash);
  if (!token) { main.append(parentLinkForm(doc)); return; }
  const data = await api      (`/api/kids/parent?token=${encodeURIComponent(token)}`);
  main.append(parentDashboard(doc, token, data));
}

function parentLinkForm(doc          )              {
  const panel = createPanel(t("kids.parentTitle"), t("kids.parentAskIntro"));
  panel.append(selfForm(doc, [
    createInput(doc, { id: "kid-parent-username", name: "username", label: t("kids.username"), autoComplete: "off", required: true, maxLength: 24 }),
  ], t("kids.parentSendLink"), async (node) => {
    await api("/api/kids/parent/link", { method: "POST", body: { username: valueOf(node, "username") } });
    setMessage(t("kids.parentLinkSent"));
    node.reset();
  }));
  return panel;
}

const PARENT_ACTIONS                                                                                                = [
  { action: "suspend", label: "kids.actionSuspend", show: (d) => d.status !== "suspended" },
  { action: "resume", label: "kids.actionResume", show: (d) => d.status === "suspended" },
  { action: "allow_dms", label: "kids.actionAllowDms", confirm: "kids.confirmAllowDms", show: (d) => d.dmsAllowed !== true },
  { action: "block_dms", label: "kids.actionBlockDms", show: (d) => d.dmsAllowed === true },
  { action: "turned_13", label: "kids.actionTurned13", confirm: "kids.confirmTurned13", show: () => true },
  { action: "delete", label: "kids.actionDelete", confirm: "kids.confirmDelete", show: () => true },
];

export function parentDashboard(doc          , token        , data      )              {
  const wrap = doc.createElement("div");
  wrap.className = "kid-parent";
  wrap.append(text(doc, "h2", str(data.username)));
  wrap.append(text(doc, "p", t("kids.parentStatus", { status: t(data.status === "suspended" ? "kids.statusSuspended" : "kids.statusLive") })));
  wrap.append(text(doc, "p", t("kids.parentDms", { state: t(data.dmsAllowed === true ? "kids.on" : "kids.off") })));
  const actions = doc.createElement("div");
  actions.className = "kid-parent-actions";
  for (const entry of PARENT_ACTIONS.filter((item) => item.show(data))) {
    const fields = entry.confirm ? [checkbox(doc, `kid-confirm-${entry.action}`, t(entry.confirm))] : [];
    actions.append(selfForm(doc, fields, t(entry.label), async (node) => {
      await api("/api/kids/parent", {
        method: "POST",
        body: { token, action: entry.action, ...(entry.confirm ? { confirm: ticked(node, `kid-confirm-${entry.action}`) } : {}) },
      });
      // The link is used up now: swap the whole dashboard for the done note.
      setMessage("");
      wrap.replaceChildren(text(doc, "p", t("kids.actionDone")), parentLinkForm(doc));
    }));
  }
  wrap.append(actions);
  wrap.append(text(doc, "h3", t("kids.parentConsents")));
  const consents = doc.createElement("ul");
  for (const row of Array.isArray(data.consents) ? data.consents           : []) {
    consents.append(text(doc, "li", [str(row.method), str(row.consentedAt), row.revokedAt ? str(row.revokedAt) : ""].filter(Boolean).join(" · ")));
  }
  wrap.append(consents);
  wrap.append(text(doc, "h3", t("kids.parentChanges")));
  const changes = doc.createElement("ul");
  for (const row of Array.isArray(data.changes) ? data.changes           : []) {
    changes.append(text(doc, "li", `${str(row.at)} · ${str(row.change)} · ${str(row.by)}`));
  }
  wrap.append(changes);
  wrap.append(text(doc, "h3", t("kids.parentData")));
  const download = text(doc, "button", t("kids.parentDownload"), "button")                     ;
  download.type = "button";
  download.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(data.data ?? {}, null, 2)], { type: "application/json" });
    const link = doc.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${str(data.username) || "account"}-data.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  });
  wrap.append(download);
  return wrap;
}

// ---- the owner's review queue (/kids/review) ------------------------------------

const STATUS_KEYS                         = {
  waiting: "kids.statusWaiting", parent_ticked: "kids.statusTicked", approved: "kids.statusApproved",
};

export async function renderKidReviewPage(doc          )                {
  const main = mainContent();
  addHeading(main, t("kids.reviewTitle"));
  const data = await api      ("/api/admin/kid-requests");
  if (data.active !== true) main.append(text(doc, "p", t("kids.reviewOff"), "muted"));
  const requests = Array.isArray(data.requests) ? data.requests           : [];
  if (!requests.length) { main.append(text(doc, "p", t("kids.reviewEmpty"))); return; }
  main.append(text(doc, "p", t("kids.reviewIntro")));
  const list = doc.createElement("ul");
  list.className = "kid-review";
  for (const row of requests) list.append(reviewRow(doc, row));
  main.append(list);
}

function reviewRow(doc          , row      )              {
  const item = doc.createElement("li");
  const status = t(STATUS_KEYS[str(row.status)] ?? "kids.statusWaiting");
  item.append(text(doc, "p", [str(row.code), str(row.parentEmail), str(row.region), status].join(" · ")));
  if (row.status === "approved") return item;
  const id = Number(row.id);
  for (const verb of ["approve", "refuse"]         ) {
    item.append(selfForm(doc, [
      createInput(doc, { id: `kid-review-${verb}-${id}`, name: "code", label: t("kids.reviewCode"), autoComplete: "off", required: true, maxLength: 16 }),
    ], t(verb === "approve" ? "kids.approve" : "kids.refuse"), async (node) => {
      await api(`/api/admin/kid-requests/${id}/${verb}`, { method: "POST", body: { code: valueOf(node, "code") } });
      setMessage("");
      item.replaceChildren(text(doc, "p", `${str(row.code)} · ${t(verb === "approve" ? "kids.statusApproved" : "kids.refused")}`));
    }));
  }
  return item;
}

export const KID_CONSENT_CODE = "kid_consent_needed";
export const isKidConsentError = (error         )          => fieldOf(error, "code") === KID_CONSENT_CODE;
