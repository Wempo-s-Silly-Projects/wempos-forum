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

// The parts of the removal desk around the requests: who gets alerts and how,
// the copy search's state, and the owner's own tools (second responders, the
// report packet, legal holds).
import { fieldOf } from "./api.ts";
import { copyText } from "./copy-code.ts";
import { t } from "./i18n.ts";
import { node } from "./safety-notices.ts";
import { FOCUS_KEY, actionButton, confirmButton, textField, when, type Desk } from "./removal-desk-parts.ts";

export interface AlertPerson { userId: number; username: string; owner: boolean; email: string | null; devices: number }
export interface AlertReport { people: AlertPerson[]; emailReady: boolean; pushReady: boolean; unreachable: boolean }
export interface SearchState { working: boolean; waiting: number; failed: number }
export interface Hold { id: number; kind: string; targetId: number; username: string | null; createdAt: string | null }

const RESPONDERS = "/api/admin/removal-responders";
const REVOKE_DELAY_MS = 10_000;

// ---- alerts ----------------------------------------------------------------

// The loud one: right now a request would only ring a bell on the forum.
export function unreachableWarning(doc: Document, alerts: AlertReport): HTMLElement[] {
  return alerts.unreachable ? [node(doc, "p", t("takeItDown.unreachable"), "removal-warning removal-unreachable")] : [];
}

const testLine = (result: unknown): string => {
  const way = fieldOf(result, "channel") === "push" ? t("takeItDown.wayPush") : t("takeItDown.wayEmail");
  return fieldOf(result, "ok") === true ? t("takeItDown.testSent", { way }) : t("takeItDown.testFailed", { way });
};

function personItem(desk: Desk, person: AlertPerson): HTMLLIElement {
  const item = node(desk.doc, "li", undefined, "removal-row");
  // Only the owner sees other people's addresses, so "none" is only said to them.
  const email = person.email ?? (desk.owner ? t("takeItDown.alertNoEmail") : null);
  const words = [
    person.username, ...(person.owner ? [t("chat.roleOwner")] : []), ...(email ? [email] : []),
    t("takeItDown.alertDevices", { count: person.devices }),
  ];
  item.append(node(desk.doc, "span", words.join(" · ")));
  if (desk.owner && !person.owner) {
    const remove = confirmButton(desk, t("common.remove"), "responder:" + person.userId, "quiet", async () => {
      await desk.tools.send(RESPONDERS + "/" + person.userId, { method: "DELETE" });
      await desk.reload();
    });
    item.append(remove);
  }
  return item;
}

function responderForm(desk: Desk): HTMLElement {
  const form = node(desk.doc, "div", undefined, "removal-row removal-form");
  const name = textField(desk, t("auth.username"), "responder:name", { autocomplete: "off", autocapitalize: "none", maxlength: "64" });
  const email = textField(desk, t("takeItDown.alertEmail"), "responder:email", { autocomplete: "off", inputmode: "email", maxlength: "254" });
  form.append(name.field, email.field, actionButton(desk, t("takeItDown.responderSave"), "responder:save", "secondary", async () => {
    await desk.tools.send(RESPONDERS, { method: "POST", body: { username: name.input.value.trim(), email: email.input.value.trim() } });
    for (const input of [name.input, email.input]) {
      input.value = "";
      input.removeAttribute("data-touched");
    }
    desk.say(t("userFields.saved"));
    await desk.reload();
  }));
  return form;
}

export function alertsBox(desk: Desk, alerts: AlertReport, search: SearchState): HTMLElement[] {
  const { doc } = desk;
  const people = node(doc, "ul", undefined, "removal-people");
  people.append(...alerts.people.map((person) => personItem(desk, person)));
  const test = actionButton(desk, t("takeItDown.testAlert"), "responder:test", "secondary", async () => {
    const results = fieldOf(await desk.tools.send(RESPONDERS + "/test", { method: "POST" }), "results");
    desk.say(Array.isArray(results) && results.length ? results.map(testLine).join(" ") : t("takeItDown.testNone"));
  });
  const searchLine = search.working
    ? t("takeItDown.searchState", { waiting: search.waiting, failed: search.failed })
    : t("takeItDown.searchOff");
  return [
    ...(alerts.emailReady ? [] : [node(doc, "p", t("takeItDown.emailOff"), "muted")]),
    ...(alerts.pushReady ? [] : [node(doc, "p", t("takeItDown.pushOff"), "muted")]),
    people,
    test,
    ...(desk.owner ? [node(doc, "p", t("takeItDown.responderNote"), "muted"), responderForm(desk)] : []),
    node(doc, "p", searchLine, search.working ? "muted" : "removal-note"),
  ];
}

// ---- the report packet -----------------------------------------------------

function saveText(desk: Desk, text: string, fileName: string): void {
  const href = desk.tools.urls.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = node(desk.doc, "a");
  link.href = href;
  link.download = fileName;
  link.hidden = true;
  desk.doc.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => desk.tools.urls.revokeObjectURL(href), REVOKE_DELAY_MS);
}

function packetBox(desk: Desk, requestId: number, text: string): HTMLElement {
  const { doc } = desk;
  const box = node(doc, "div", undefined, "removal-packet");
  const area = doc.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.rows = 10;
  area.setAttribute("aria-label", t("takeItDown.packet"));
  const row = node(doc, "div", undefined, "removal-row");
  row.append(
    actionButton(desk, t("takeItDown.packetCopy"), requestId + ":packet-copy", "quiet", async () => {
      const copied = await copyText(desk.tools.clipboard(), text);
      // No clipboard here: select it, so ctrl+c works.
      if (!copied) area.select();
      desk.say(copied ? t("takeItDown.packetCopied") : t("permalinks.failed"));
    }),
    actionButton(desk, t("takeItDown.packetSave"), requestId + ":packet-save", "quiet", async () => {
      saveText(desk, text, `removal-request-${requestId}.txt`);
      await Promise.resolve();
    }),
  );
  box.append(node(doc, "p", t("takeItDown.packetNote"), "removal-note"), area, row);
  return box;
}

export function packetTool(desk: Desk, requestId: number): HTMLElement {
  const holder = node(desk.doc, "div", undefined, "removal-packet-tool");
  const button = actionButton(desk, t("takeItDown.packet"), requestId + ":packet", "quiet", async () => {
    const open = holder.querySelector(".removal-packet");
    if (open) open.remove();
    else {
      const text = fieldOf(await desk.tools.send(`/api/admin/take-it-down/${requestId}/packet`), "text");
      holder.append(packetBox(desk, requestId, typeof text === "string" ? text : ""));
    }
    button.setAttribute("aria-expanded", String(!open));
  });
  button.setAttribute("aria-expanded", "false");
  holder.append(button);
  return holder;
}

// ---- legal holds -----------------------------------------------------------

export function holdItem(desk: Desk, hold: Hold): HTMLLIElement {
  const item = node(desk.doc, "li", undefined, "removal-row");
  const what = hold.kind === "user"
    ? t("takeItDown.holdUser", { name: hold.username ?? "#" + hold.targetId })
    : t("takeItDown.holdPost", { post: hold.targetId, name: hold.username ?? "?" });
  item.append(node(desk.doc, "span", what + " · " + when(hold.createdAt)));
  item.append(confirmButton(desk, t("takeItDown.release"), "hold:" + hold.id, "quiet", async () => {
    await desk.tools.send("/api/admin/legal-holds/" + hold.id, { method: "DELETE" });
    await desk.reload();
  }));
  return item;
}

export function holdForm(desk: Desk): HTMLElement {
  const { doc } = desk;
  const row = node(doc, "div", undefined, "removal-row removal-form");
  const field = node(doc, "label", undefined, "removal-field");
  const kind = doc.createElement("select");
  kind.setAttribute(FOCUS_KEY, "hold:kind");
  for (const [value, key] of [["post", "takeItDown.holdKindPost"], ["user", "takeItDown.holdKindUser"]] as const) {
    const option = node(doc, "option", t(key));
    option.value = value;
    kind.append(option);
  }
  field.append(node(doc, "span", t("takeItDown.holdKind")), kind);
  const target = textField(desk, t("takeItDown.holdTarget"), "hold:target", { autocomplete: "off", autocapitalize: "none" });
  row.append(field, target.field, actionButton(desk, t("takeItDown.holdAdd"), "hold:add", "secondary", async () => {
    await desk.tools.send("/api/admin/legal-holds", { method: "POST", body: { kind: kind.value, target: target.input.value.trim() } });
    target.input.value = "";
    await desk.reload();
  }));
  return row;
}
