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

// Accounts v2 (2026-12-15): the countdown banner for legacy accounts and the
// upgrade panel in Settings. The status shape comes from the server
// (api/core/accounts-v2.ts): { version, deadline, deadlinePassed, limited },
// riding /api/session as user.accountsV2. Upgrading keeps the username,
// posts and profile; it stores a fresh password and flips the account to v2.
import { siteSetting } from "./site-settings.ts";
import { sendWithStaffCode } from "./staff-code.ts";
import { api } from "./api.ts";
import { currentLocale, t } from "./i18n.ts";

export const ACCOUNTS_V2_PANEL_ID = "accounts-v2";
export const ACCOUNTS_V2_BANNER_CLASS = "accounts-v2-banner";

// The server's status (api/core/accounts-v2.ts); read defensively.
export interface AccountsV2Status {
  version?: unknown;
  deadline?: unknown;
  deadlinePassed?: unknown;
  limited?: unknown;
}
type MaybeStatus = AccountsV2Status | null | undefined;

// isLegacyAccount(status) -> true for an account that still needs to
// upgrade. A missing status (older worker, guest) is never nagged.
export function isLegacyAccount(status: MaybeStatus): status is AccountsV2Status {
  return status != null && Number(status.version) === 1;
}

// daysLeft(deadlineSeconds, nowMs) -> whole days until the deadline, rounded
// up (so the last afternoon still reads "1"), never below 0.
export function daysLeft(deadlineSeconds: unknown, nowMs: number = Date.now()): number {
  const ms = Number(deadlineSeconds) * 1000 - Number(nowMs);
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.ceil(ms / 86_400_000);
}

// deadlineDate(deadlineSeconds, locale) -> the last full day to upgrade
// ("January 31, 2027") in the reader's language: one second before the
// deadline, shown in US Eastern so every reader sees the same day.
export function deadlineDate(deadlineSeconds: unknown, locale: string = currentLocale()): string {
  const date = new Date(Number(deadlineSeconds) * 1000 - 1000);
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "America/New_York" }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

// bannerText(status, nowMs) -> the banner line, or "" when no banner shows.
export function bannerText(status: MaybeStatus, nowMs: number = Date.now()): string {
  if (!isLegacyAccount(status)) return "";
  const days = daysLeft(status.deadline, nowMs);
  if (status.deadlinePassed || days === 0) return t("accountsV2.bannerLimited");
  return t("accountsV2.bannerCountdown", { date: deadlineDate(status.deadline), count: days });
}

// createWhatsNew(doc, status) -> a collapsible "what's new?" list of what
// Accounts v2 gets you. Only true things: the early badge (listed only while
// it can still be earned), Wempo Chat linking (the one v2-gated route so
// far), the fresh password that signs other devices out, and v2-first
// features. 2FA and passkeys work on v1 too, so they're not listed.
export function createWhatsNew(doc: Document, status: MaybeStatus): HTMLDetailsElement {
  const details = doc.createElement("details");
  details.className = "accounts-v2-whats-new";
  const summary = doc.createElement("summary");
  summary.textContent = t("accountsV2.whatsNew");
  const list = doc.createElement("ul");
  const perks: [className: string, text: string][] = [];
  if (status && !status.deadlinePassed) {
    perks.push(["accounts-v2-perk accounts-v2-perk-badge",
      t("accountsV2.perkBadge", { date: deadlineDate(status.deadline) })]);
  }
  perks.push(
    ["accounts-v2-perk", t("accountsV2.perkChat")],
    ["accounts-v2-perk", t("accountsV2.perkPassword")],
    ["accounts-v2-perk", t("accountsV2.perkFirst")],
  );
  for (const [className, text] of perks) {
    const item = doc.createElement("li");
    item.className = className;
    item.textContent = text;
    list.append(item);
  }
  details.append(summary, list);
  return details;
}

// createAccountsV2Banner(doc, status, nowMs) -> the banner element, or null.
// The upgrade link is a same-origin path, so the SPA router takes it.
export function createAccountsV2Banner(doc: Document, status: MaybeStatus, nowMs: number = Date.now()): HTMLDivElement | null {
  const text = bannerText(status, nowMs);
  if (!text) return null;
  const bar = doc.createElement("div");
  bar.className = ACCOUNTS_V2_BANNER_CLASS;
  bar.setAttribute("role", "status");
  const note = doc.createElement("span");
  note.textContent = text;
  const upgrade = doc.createElement("a");
  upgrade.className = "button button-primary";
  upgrade.href = "/?settings";
  upgrade.textContent = t("accountsV2.upgradeButton");
  const hide = doc.createElement("button");
  hide.type = "button";
  hide.className = "button button-secondary";
  hide.textContent = t("accountsV2.dismiss");
  hide.addEventListener("click", () => bar.remove());
  bar.append(note, upgrade, hide, createWhatsNew(doc, status));
  return bar;
}

// showAccountsV2Banner(doc, status) — once per page load, at the top of the
// page (main is replaced on every route, so the banner can't live there).
export function showAccountsV2Banner(doc: Document, status: MaybeStatus, nowMs: number = Date.now()): HTMLDivElement | null {
  if (doc.querySelector?.("." + ACCOUNTS_V2_BANNER_CLASS)) return null;
  const bar = createAccountsV2Banner(doc, status, nowMs);
  if (bar) doc.body.prepend(bar);
  return bar;
}

function passwordField(doc: Document, id: string, name: string, label: string, autoComplete: AutoFill): HTMLDivElement {
  const wrapper = doc.createElement("div");
  wrapper.className = "form-field";
  const fieldLabel = doc.createElement("label");
  fieldLabel.htmlFor = id;
  fieldLabel.textContent = label;
  const input = doc.createElement("input");
  input.id = id;
  input.name = name;
  input.type = "password";
  input.required = true;
  input.autocomplete = autoComplete;
  input.maxLength = 128;
  if (name === "newPassword") input.minLength = siteSetting("min_password_length");
  wrapper.append(fieldLabel, input);
  return wrapper;
}

// createAccountsV2Panel(doc, status, nowMs) -> the Settings panel: a done
// note for v2 accounts, the upgrade form for legacy ones.
export function createAccountsV2Panel(doc: Document, status: MaybeStatus, nowMs: number = Date.now()): HTMLElement {
  const panel = doc.createElement("section");
  panel.className = "panel accounts-v2-panel";
  panel.id = ACCOUNTS_V2_PANEL_ID;
  const heading = doc.createElement("h2");
  heading.textContent = t("accountsV2.panelTitle");
  const note = doc.createElement("p");
  note.className = "muted";
  panel.append(heading, note);
  if (!isLegacyAccount(status)) {
    note.textContent = t("accountsV2.panelDone");
    panel.append(createWhatsNew(doc, status));
    return panel;
  }
  const late = status.deadlinePassed || daysLeft(status.deadline, nowMs) === 0;
  note.textContent = late
    ? t("accountsV2.panelNoteLate")
    : t("accountsV2.panelNote", { date: deadlineDate(status.deadline) });
  const form = doc.createElement("form");
  form.dataset.form = "accounts-v2-upgrade";
  const submit = doc.createElement("button");
  submit.type = "submit";
  submit.className = "button button-primary";
  submit.textContent = t("accountsV2.upgradeButton");
  form.append(
    passwordField(doc, "accounts-v2-current", "currentPassword", t("feed.currentPassword"), "current-password"),
    passwordField(doc, "accounts-v2-new", "newPassword", t("feed.newPassword"), "new-password"),
    submit,
  );
  panel.append(createWhatsNew(doc, status), form);
  return panel;
}

// The form submit: on success the banner goes away and the caller re-renders
// so the panel flips to its done note.
export async function submitAccountsV2Upgrade(
  form: HTMLFormElement,
  text: (name: string) => string,
  { rerender, setMessage, doc = globalThis.document }: {
    rerender?: () => unknown;
    setMessage?: (message: string) => void;
    doc?: Document | null;
  } = {},
): Promise<unknown> {
  const status = await sendWithStaffCode(form, (code) => api("/api/me/accounts-v2/upgrade", {
    method: "POST",
    body: { currentPassword: text("currentPassword"), newPassword: text("newPassword"), ...code },
  }));
  doc?.querySelector?.("." + ACCOUNTS_V2_BANNER_CLASS)?.remove();
  if (rerender) await rerender();
  if (setMessage) setMessage(t("accountsV2.upgraded"));
  return status;
}
