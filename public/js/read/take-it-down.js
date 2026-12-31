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

// Asking for a private picture to be taken down (47 USC 223a): the notice, the
// form anybody can send, and the owner's list of requests and holds.
import { api, apiAll } from "../core/api.js";
import { el, heading, setMessage } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { isStaff } from "../core/state.js";
import { legalText } from "./pages.js";

const MOST_CHARS = 2000;
const MOST_POSTS = 20;
const muted = (text) => el("p", { class: "muted", text });

// ---- The form

const field = (label, hint, control) => el("label", { class: "take-it-down-field" },
  el("span", { text: t(label) }), el("small", { class: "muted", text: t(hint) }), control);
const longText = (name, required, value = "") => el("textarea", { name, rows: 3, maxlength: MOST_CHARS, required, value });
const shortText = (name, maxlength, autocomplete) => el("input", { type: "text", name, maxlength, required: true, autocomplete });
const tick = (type, name, value, label) => el("label", { class: "report-check" }, el("input", { type, name, value, required: true }), " ", el("span", { text: t(label) }));

/** The post in ?post=, as the address the form asks for. */
export function askedPost(search, origin) {
  const id = Number(new URLSearchParams(search).get("post"));
  return Number.isSafeInteger(id) && id > 0 ? `${origin}/posts/${id}` : "";
}

const requestForm = () => el("form", { class: "take-it-down-form", data: { form: "take-it-down" } },
  heading(t("takeItDown.formTitle"), 3), el("p", { class: "notice take-it-down-no-image", text: t("takeItDown.noImage") }),
  field("takeItDown.locations", "takeItDown.locationsHint", longText("locations", true, askedPost(location.search, location.origin))),
  el("fieldset", { class: "take-it-down-who" }, el("legend", { text: t("takeItDown.actingFor") }),
    tick("radio", "actingFor", "self", "takeItDown.actingSelf"), tick("radio", "actingFor", "behalf", "takeItDown.actingBehalf")),
  tick("checkbox", "goodFaith", "on", "takeItDown.goodFaith"),
  field("takeItDown.details", "takeItDown.detailsHint", longText("details", false)),
  field("takeItDown.signature", "takeItDown.signatureHint", shortText("signature", 200, "name")),
  field("takeItDown.contact", "takeItDown.contactHint", shortText("contact", 320, "email")),
  el("button", { type: "submit", class: "button button-primary", icon: "send", text: t("takeItDown.send") }));

async function send(form, text) {
  const words = Object.fromEntries(["locations", "actingFor", "details", "signature", "contact"].map((name) => [name, text(name)]));
  const { id } = await api("/api/take-it-down", { method: "POST", body: { ...words, goodFaith: text("goodFaith") === "on" } });
  form.replaceWith(el("div", { class: "notice take-it-down-receipt", role: "status" },
    el("p", { text: t("takeItDown.sent", { id: id ?? "?" }) }), el("p", { text: t("takeItDown.sentDue") })));
  setMessage(t("takeItDown.sentShort"));
}

// ---- The owner's side, before the removal clock's tables are there

const when = (iso) => (iso ? new Date(iso).toLocaleString(currentLocale()) : "");
const STATUS = { removed: "takeItDown.statusRemoved", declined: "takeItDown.statusDeclined", open: "takeItDown.statusOpen" };

/** The posts somebody named by their address: "/posts/12#reply-34" is the reply 34, never the post it's under. */
export const postsNamed = (text) => [...new Set([...String(text).matchAll(/\/posts\/(\d{1,12})(?!\d)(?:[^\s<>"')\]#]*#reply-(\d{1,12})(?!\d))?/g)]
  .map(([, post, reply]) => Number(reply ?? post)))].slice(0, MOST_POSTS);
/** The posts in a list of numbers. */
export const postNumbers = (text) => [...new Set(String(text).split(/[\s,]+/).filter(Boolean).map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);

/** A button that asks "sure?" on itself: the second click does it. */
function sureButton(picture, label, act) {
  let sure = false;
  return el("button", { type: "button", class: "button button-secondary", icon: picture, text: t(label), on: { async click({ currentTarget }) {
    if (!sure) {
      sure = true;
      currentTarget.textContent = t("takeItDown.confirm");
      return;
    }
    currentTarget.disabled = true;
    await act();
    currentTarget.disabled = false;
  } } });
}

function ownerPanel(signal) {
  const status = el("p", { class: "muted", role: "status" });
  const requests = el("ul", { class: "take-it-down-requests" });
  const holds = el("ul", { class: "take-it-down-holds" });
  const say = (text) => { status.textContent = text; };
  const trying = async (work) => {
    try {
      await work();
    } catch (error) {
      if (!signal.aborted) say(error.message);
    }
  };
  /** Sends one decision, says how it went and shows the lists again. */
  const decide = (path, options, done) => trying(async () => {
    const reply = await api(path, options);
    if (done) say(done(reply));
    await load();
  });

  function requestRow(request) {
    const { id, status: state, overdue, removedPosts: posts, removedCopies: copies } = request;
    const open = state === "open";
    const numbers = el("input", { type: "text", "aria-label": t("takeItDown.postNumbers"), placeholder: t("takeItDown.postNumbers"), value: postsNamed(request.locations).join(", ") });
    const path = `/api/admin/take-it-down/${id}`;
    const decided = () => [t("takeItDown.decided", { who: request.decidedBy ?? "?", date: when(request.decidedAt) }), state === "removed" && t("takeItDown.removedCounts", { posts, copies })];
    return el("li", { class: overdue ? "take-it-down-item overdue" : "take-it-down-item" },
      el("strong", { text: [`#${id}`, t(STATUS[state] ?? STATUS.open), t("takeItDown.received", { date: when(request.submittedAt) })].join(" \u00b7 ") }),
      open ? el("p", { class: overdue ? "error" : "muted", text: `${t(overdue ? "takeItDown.overdue" : "takeItDown.due")} ${when(request.dueAt)}` }) : muted(decided().filter(Boolean).join(" \u00b7 ")),
      muted(t(request.actingFor === "behalf" ? "takeItDown.actingBehalf" : "takeItDown.actingSelf")),
      el("pre", { class: "take-it-down-text", text: request.locations }), request.details && el("pre", { class: "take-it-down-text", text: request.details }),
      (request.signature || request.contact) && el("p", { text: t("takeItDown.signedBy", { name: request.signature ?? "", contact: request.contact ?? "" }) }),
      open && [
        el("p", { class: "take-it-down-actions" }, numbers, " ",
          sureButton("trash", "takeItDown.remove", () => decide(`${path}/remove`, { method: "POST", body: { postIds: postNumbers(numbers.value) } },
            (reply) => t("takeItDown.removedDone", { posts: reply.posts ?? 0, copies: reply.copies ?? 0 }))), " ",
          sureButton("x", "takeItDown.decline", () => decide(`${path}/decline`, { method: "POST" }))),
        muted(t("takeItDown.removeHint")),
      ]);
  }
  const holdRow = ({ id, kind, targetId, username, createdAt }) => el("li", {},
    el("span", { text: `${kind === "user" ? t("takeItDown.holdUser", { name: username ?? `#${targetId}` }) : t("takeItDown.holdPost", { post: targetId, name: username ?? "?" })} \u00b7 ${when(createdAt)} ` }),
    sureButton("lock-open", "takeItDown.release", () => decide(`/api/admin/legal-holds/${id}`, { method: "DELETE" })));

  function holdForm() {
    const kind = el("select", { "aria-label": t("takeItDown.holdKind") },
      el("option", { value: "post", text: t("takeItDown.holdKindPost") }), el("option", { value: "user", text: t("takeItDown.holdKindUser") }));
    const target = el("input", { type: "text", "aria-label": t("takeItDown.holdTarget"), placeholder: t("takeItDown.holdTarget") });
    const add = () => trying(async () => {
      await api("/api/admin/legal-holds", { method: "POST", body: { kind: kind.value, target: target.value.trim() } });
      target.value = "";
      await load();
    });
    return el("p", { class: "take-it-down-actions" }, kind, " ", target, " ", el("button", { type: "button", class: "button button-secondary", icon: "plus", on: { click: add }, text: t("takeItDown.holdAdd") }));
  }

  const rows = (list, row, empty) => (list.length ? list.map(row) : [el("li", { class: "muted", text: t(empty) })]);
  async function load() {
    const replies = await apiAll([["/api/admin/take-it-down", { signal }], ["/api/admin/legal-holds", { signal }]]);
    const failed = replies.find(({ status: how }) => how === "rejected");
    if (failed) throw failed.reason;
    const [{ value: asked }, { value: held }] = replies;
    requests.replaceChildren(...rows(asked.requests, requestRow, "takeItDown.ownerEmpty"));
    holds.replaceChildren(...rows(held.holds, holdRow, "takeItDown.holdsEmpty"));
  }
  trying(load);
  return el("section", { class: "take-it-down-owner" },
    heading(t("takeItDown.ownerTitle"), 3), muted(t("takeItDown.ownerNote")), status, requests,
    heading(t("takeItDown.holdsTitle"), 3), muted(t("takeItDown.holdsNote")), holds, holdForm());
}

const showNotice = legalText("take-it-down");

const REQUESTS = "/api/admin/take-it-down";
const FORBIDDEN = 403;

/** The removal desk for the owner and their second responders; only the server knows which admins those are. */
async function showRequests({ user, main, signal }) {
  if (!isStaff(user)) return;
  let panel;
  try {
    const first = await api(REQUESTS, { signal });
    // Without the clock's tables the answer is the plain list, and only the owner gets one.
    panel = first?.alerts
      ? (await import("./removal-desk.js")).createRemovalDesk(document, { signal, first })
      : ownerPanel(signal);
  } catch (error) {
    if (signal.aborted || error.status === FORBIDDEN) return;
    panel = el("p", { class: "error", role: "alert", text: error.message });
  }
  if (!signal.aborted) main.append(panel);
}

async function takeItDown(page) {
  await showNotice(page);
  page.main.append(requestForm());
  showRequests(page);
}

export const PAGES = { "take-it-down": takeItDown };
export const FORMS = { "take-it-down": send };
