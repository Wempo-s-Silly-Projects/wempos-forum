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

// Safety notices: the TAKE IT DOWN page's form and receipt (47 USC 223a), the
// owner's panel under it (requests with their 48-hour deadline, removal,
// legal holds), and the sign-up line about parental controls (47 USC 230(d)).
// Server side: api/take-it-down.ts. Everything is textContent, never HTML.
import { api, fieldOf } from "./api.js";
import { t } from "./i18n.js";
import { TAKE_IT_DOWN_PATH } from "./site-settings.js";

export { TAKE_IT_DOWN_PATH };
// FTC consumer advice: lists current parental control providers (Apple,
// Google, Microsoft and more), checked 2026-12-20.
export const PARENTAL_CONTROLS_URL = "https://consumer.ftc.gov/articles/how-use-parental-controls-keep-your-kid-safer-online";
const MAX_LONG = 2000;
// Same cap as the server (api/take-it-down.ts MAX_REMOVE_POSTS).
const MAX_REMOVE_POSTS = 20;
                                             
                                                                                                 
                                                               

function node                                       (doc          , tag   , text         , className         )                           {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

// The sign-up line (230(d)): tools exist, and here is who makes them.
export function parentalControlsNote(doc          )                       {
  const note = node(doc, "p", t("signupSafety.parentalControls") + " ", "muted parental-controls");
  const link = node(doc, "a", t("signupSafety.parentalControlsLink"));
  link.setAttribute("href", PARENTAL_CONTROLS_URL);
  link.setAttribute("rel", "noopener noreferrer"); // i18n-ignore: link relation tokens
  note.append(link);
  return note;
}

// The report dialog's link: carries the post so the form can name it.
export function takeItDownHref(postId         )         {
  const id = Number(postId);
  return Number.isSafeInteger(id) && id > 0 ? TAKE_IT_DOWN_PATH + "?post=" + id : TAKE_IT_DOWN_PATH;
}

// ?post=123 -> "https://<site>/posts/123", else "".
export function prefilledLocation(search        , origin        )         {
  const id = Number(new URLSearchParams(search).get("post"));
  return Number.isSafeInteger(id) && id > 0 ? origin + "/posts/" + id : "";
}

function labelled(doc          , labelKey        , control             , hintKey         )                   {
  const label = node(doc, "label", undefined, "take-it-down-field");
  label.append(node(doc, "span", t(labelKey)));
  if (hintKey) label.append(node(doc, "small", t(hintKey), "muted"));
  label.append(control);
  return label;
}

function textArea(doc          , name        , required         , value = "")                      {
  const area = doc.createElement("textarea");
  area.name = name;
  area.rows = 3;
  area.maxLength = MAX_LONG;
  area.required = required;
  area.value = value;
  return area;
}

function textInput(doc          , name        , maxLength        , autocomplete        )                   {
  const input = doc.createElement("input");
  input.type = "text";
  input.name = name;
  input.maxLength = maxLength;
  input.required = true;
  input.setAttribute("autocomplete", autocomplete);
  return input;
}

function radio(doc          , value        , labelKey        )                   {
  const label = node(doc, "label", undefined, "report-check");
  const input = doc.createElement("input");
  input.type = "radio";
  input.name = "actingFor";
  input.value = value;
  input.required = true;
  label.append(input, doc.createTextNode(" "), node(doc, "span", t(labelKey)));
  return label;
}

// The request form (data-form="take-it-down"; pages.ts submits it).
export function createTakeItDownForm(doc          , location = "")                  {
  const form = node(doc, "form", undefined, "take-it-down-form");
  form.dataset.form = "take-it-down";
  form.append(node(doc, "h3", t("takeItDown.formTitle")));
  form.append(node(doc, "p", t("takeItDown.noImage"), "notice take-it-down-no-image"));
  form.append(labelled(doc, "takeItDown.locations", textArea(doc, "locations", true, location), "takeItDown.locationsHint"));
  const who = node(doc, "fieldset", undefined, "take-it-down-who");
  who.append(node(doc, "legend", t("takeItDown.actingFor")), radio(doc, "self", "takeItDown.actingSelf"), radio(doc, "behalf", "takeItDown.actingBehalf"));
  form.append(who);
  const goodFaith = node(doc, "label", undefined, "report-check");
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.name = "goodFaith";
  box.required = true;
  goodFaith.append(box, doc.createTextNode(" "), node(doc, "span", t("takeItDown.goodFaith")));
  form.append(goodFaith);
  form.append(labelled(doc, "takeItDown.details", textArea(doc, "details", false), "takeItDown.detailsHint"));
  form.append(labelled(doc, "takeItDown.signature", textInput(doc, "signature", 200, "name"), "takeItDown.signatureHint"));
  form.append(labelled(doc, "takeItDown.contact", textInput(doc, "contact", 320, "email"), "takeItDown.contactHint"));
  const submit = node(doc, "button", t("takeItDown.send"));
  submit.type = "submit";
  form.append(submit);
  return form;
}

// The request body from the form's values.
export function takeItDownBody(values        )                          {
  const text = (name        ) => String(values.get(name) ?? "");
  return {
    locations: text("locations"),
    actingFor: text("actingFor"),
    goodFaith: values.get("goodFaith") === "on",
    details: text("details"),
    signature: text("signature"),
    contact: text("contact"),
  };
}

// What the person sees after sending: the request number and the 48-hour promise.
// No exact time on purpose: the clock runs from a *valid* request, which the
// owner judges, so a date here would over-promise.
export function takeItDownReceipt(doc          , reply         )              {
  const box = node(doc, "div", undefined, "notice take-it-down-receipt");
  box.setAttribute("role", "status");
  const id = Number(fieldOf(reply, "id"));
  box.append(node(doc, "p", t("takeItDown.sent", { id: Number.isSafeInteger(id) ? id : "?" })));
  box.append(node(doc, "p", t("takeItDown.sentDue")));
  return box;
}

// ---- owner panel -----------------------------------------------------------

                        
                                                                                    
                                                                                                     
                                                                                                                    
 
                                                                                                                

const when = (iso                           )         => (iso ? new Date(iso).toLocaleString() : "");

// Post numbers named in the request's links ("/posts/123"), to prefill.
export function postIdsIn(text        )           {
  return [...new Set([...String(text).matchAll(/\/posts\/([0-9]{1,12})\b/g)].map((match) => Number(match[1])))].slice(0, MAX_REMOVE_POSTS);
}
// "12, 13 14" -> [12, 13, 14]
export const readPostNumbers = (text        )           =>
  [...new Set(String(text).split(/[\s,]+/).filter(Boolean).map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);

const statusText = (status        )         => {
  if (status === "removed") return t("takeItDown.statusRemoved");
  if (status === "declined") return t("takeItDown.statusDeclined");
  return t("takeItDown.statusOpen");
};

// A button that asks once more before it acts (removal deletes uploads).
function confirmButton(doc          , labelKey        , onConfirm                     )                    {
  const button = node(doc, "button", t(labelKey));
  button.type = "button";
  button.addEventListener("click", () => {
    if (button.dataset.armed !== "1") {
      button.dataset.armed = "1";
      button.textContent = t("takeItDown.confirm");
      return;
    }
    button.disabled = true;
    void onConfirm().finally(() => { button.disabled = false; });
  });
  return button;
}

function requestItem(doc          , request              , send         , reload                     , say                        )                {
  const item = node(doc, "li", undefined, request.overdue ? "take-it-down-item overdue" : "take-it-down-item");
  const head = "#" + request.id + " · " + statusText(request.status) + " · " + t("takeItDown.received", { date: when(request.submittedAt) });
  item.append(node(doc, "strong", head));
  if (request.status === "open") {
    item.append(node(doc, "p", (request.overdue ? t("takeItDown.overdue") : t("takeItDown.due")) + " " + when(request.dueAt), request.overdue ? "error" : "muted"));
  } else {
    item.append(node(doc, "p", t("takeItDown.decided", { who: request.decidedBy ?? "?", date: when(request.decidedAt) }) +
      (request.status === "removed" ? " · " + t("takeItDown.removedCounts", { posts: request.removedPosts, copies: request.removedCopies }) : ""), "muted"));
  }
  item.append(node(doc, "p", t(request.actingFor === "behalf" ? "takeItDown.actingBehalf" : "takeItDown.actingSelf"), "muted"));
  item.append(node(doc, "pre", request.locations, "take-it-down-text"));
  if (request.details) item.append(node(doc, "pre", request.details, "take-it-down-text"));
  if (request.signature || request.contact) {
    item.append(node(doc, "p", t("takeItDown.signedBy", { name: request.signature ?? "", contact: request.contact ?? "" })));
  }
  if (request.status !== "open") return item;
  const ids = doc.createElement("input");
  ids.type = "text";
  ids.value = postIdsIn(request.locations).join(", ");
  ids.setAttribute("aria-label", t("takeItDown.postNumbers"));
  ids.placeholder = t("takeItDown.postNumbers");
  const remove = confirmButton(doc, "takeItDown.remove", async () => {
    try {
      const reply = await send("/api/admin/take-it-down/" + request.id + "/remove", { method: "POST", body: { postIds: readPostNumbers(ids.value) } });
      say(t("takeItDown.removedDone", { posts: Number(fieldOf(reply, "posts")) || 0, copies: Number(fieldOf(reply, "copies")) || 0 }));
      await reload();
    } catch (error) { say(String(fieldOf(error, "message") || t("permalinks.failed"))); }
  });
  const decline = confirmButton(doc, "takeItDown.decline", async () => {
    try {
      await send("/api/admin/take-it-down/" + request.id + "/decline", { method: "POST" });
      await reload();
    } catch (error) { say(String(fieldOf(error, "message") || t("permalinks.failed"))); }
  });
  const row = node(doc, "p", undefined, "take-it-down-actions");
  row.append(ids, doc.createTextNode(" "), remove, doc.createTextNode(" "), decline);
  item.append(row, node(doc, "p", t("takeItDown.removeHint"), "muted"));
  return item;
}

function holdItem(doc          , hold      , send         , reload                     , say                        )                {
  const item = node(doc, "li");
  const what = hold.kind === "user"
    ? t("takeItDown.holdUser", { name: hold.username ?? "#" + hold.targetId })
    : t("takeItDown.holdPost", { post: hold.targetId, name: hold.username ?? "?" });
  item.append(node(doc, "span", what + " · " + when(hold.createdAt) + " "));
  item.append(confirmButton(doc, "takeItDown.release", async () => {
    try {
      await send("/api/admin/legal-holds/" + hold.id, { method: "DELETE" });
      await reload();
    } catch (error) { say(String(fieldOf(error, "message") || t("permalinks.failed"))); }
  }));
  return item;
}

function holdForm(doc          , send         , reload                     , say                        )              {
  const row = node(doc, "p", undefined, "take-it-down-actions");
  const kind = doc.createElement("select");
  for (const [value, key] of [["post", "takeItDown.holdKindPost"], ["user", "takeItDown.holdKindUser"]]         ) {
    const option = node(doc, "option", t(key));
    option.value = value;
    kind.append(option);
  }
  kind.setAttribute("aria-label", t("takeItDown.holdKind"));
  const target = doc.createElement("input");
  target.type = "text";
  target.setAttribute("aria-label", t("takeItDown.holdTarget"));
  target.placeholder = t("takeItDown.holdTarget");
  const add = node(doc, "button", t("takeItDown.holdAdd"));
  add.type = "button";
  add.addEventListener("click", () => {
    void (async () => {
      try {
        await send("/api/admin/legal-holds", { method: "POST", body: { kind: kind.value, target: target.value.trim() } });
        target.value = "";
        await reload();
      } catch (error) { say(String(fieldOf(error, "message") || t("permalinks.failed"))); }
    })();
  });
  row.append(kind, doc.createTextNode(" "), target, doc.createTextNode(" "), add);
  return row;
}

// The owner's panel: loads itself; reload() after every action.
export function createTakeItDownOwnerPanel(doc          , send          = api)          {
  const panel          = node(doc, "section", undefined, "take-it-down-owner");
  const status = node(doc, "p", "", "muted");
  status.setAttribute("role", "status");
  const say = (text        ) => { status.textContent = text; };
  const requests = node(doc, "ul", undefined, "take-it-down-requests");
  const holds = node(doc, "ul", undefined, "take-it-down-holds");
  panel.append(
    node(doc, "h3", t("takeItDown.ownerTitle")), node(doc, "p", t("takeItDown.ownerNote"), "muted"), status, requests,
    node(doc, "h3", t("takeItDown.holdsTitle")), node(doc, "p", t("takeItDown.holdsNote"), "muted"), holds,
  );
  const reload = async ()                => {
    try {
      const [requestReply, holdReply] = await Promise.all([send("/api/admin/take-it-down"), send("/api/admin/legal-holds")]);
      const list = fieldOf(requestReply, "requests");
      const held = fieldOf(holdReply, "holds");
      const rows                 = Array.isArray(list) ? list : [];
      const holdRows         = Array.isArray(held) ? held : [];
      requests.replaceChildren(...(rows.length
        ? rows.map((row) => requestItem(doc, row, send, reload, say))
        : [node(doc, "li", t("takeItDown.ownerEmpty"), "muted")]));
      holds.replaceChildren(...(holdRows.length
        ? holdRows.map((row) => holdItem(doc, row, send, reload, say))
        : [node(doc, "li", t("takeItDown.holdsEmpty"), "muted")]));
    } catch (error) { say(String(fieldOf(error, "message") || t("permalinks.failed"))); }
  };
  panel.append(holdForm(doc, send, reload, say));
  panel.ready = reload();
  return panel;
}
