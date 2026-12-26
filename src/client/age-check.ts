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

// Sign-up age screen (2026-12-20, COPPA; server side and sources in
// api/core/age-check.ts). A neutral question: birth month and year, both
// starting blank, every year listed from this one back, and nothing that
// hints where the cutoff is. The answer goes to the server once and isn't
// kept anywhere.
// When the server refuses an age, the browser keeps a one-day hold (only a
// time, in this browser's storage, never sent anywhere) so the form can't
// just be refilled with a different answer straight away, as the FTC's
// COPPA guidance suggests.
import { currentLocale, t } from "./i18n.ts";

export const AGE_HOLD_KEY = "wempo_signup_hold";
export const AGE_HOLD_MS = 24 * 60 * 60 * 1000;
// Matches OLDEST_LISTED_YEARS on the server.
const OLDEST_LISTED_YEARS = 120;

type HoldStorage = Pick<Storage, "getItem" | "setItem"> | null;

function holdStorage(): HoldStorage {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function signupHoldActive(now: number = Date.now(), storage: HoldStorage = holdStorage()): boolean {
  try {
    // An old mark is just ignored (and overwritten by the next hold).
    const until = Number(storage?.getItem(AGE_HOLD_KEY));
    return Number.isFinite(until) && until > now;
  } catch {
    return false;
  }
}

export function startSignupHold(now: number = Date.now(), storage: HoldStorage = holdStorage()): void {
  try { storage?.setItem(AGE_HOLD_KEY, String(now + AGE_HOLD_MS)); } catch { /* storage blocked */ }
}

function monthNamer(): (month: number) => string {
  try {
    const format = new Intl.DateTimeFormat([currentLocale(), "en"], { month: "long", timeZone: "UTC" });
    return (month: number) => format.format(new Date(Date.UTC(2000, month - 1, 1)));
  } catch {
    return (month: number) => String(month);
  }
}

function select(document: Document, id: string, name: string, label: string, options: ReadonlyArray<readonly [string, string]>): HTMLSelectElement {
  const element = document.createElement("select");
  element.id = id;
  element.name = name;
  element.required = true;
  element.setAttribute("aria-label", label);
  const blank = document.createElement("option");
  blank.value = "";
  blank.textContent = label;
  element.append(blank);
  for (const [value, text] of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    element.append(option);
  }
  return element;
}

// The field the sign-up form shows before the consent boxes.
export function birthDateField(document: Document, now: Date = new Date()): HTMLFieldSetElement {
  const fieldset = document.createElement("fieldset");
  fieldset.className = "form-field signup-birth";
  const legend = document.createElement("legend");
  legend.textContent = t("age.label");
  const name = monthNamer();
  const months = Array.from({ length: 12 }, (_, index) => [String(index + 1), name(index + 1)] as const);
  const thisYear = now.getUTCFullYear();
  const years = Array.from({ length: OLDEST_LISTED_YEARS + 1 }, (_, index) => {
    const year = String(thisYear - index);
    return [year, year] as const;
  });
  const row = document.createElement("div");
  row.className = "signup-birth-row";
  row.append(
    select(document, "signup-birth-month", "birthMonth", t("age.month"), months),
    select(document, "signup-birth-year", "birthYear", t("age.year"), years),
  );
  const help = document.createElement("p");
  help.className = "muted form-help";
  help.textContent = t("age.help");
  fieldset.append(legend, row, help);
  return fieldset;
}

// The age block for POST /api/auth/register (numbers, or 0 when unset, which
// the server answers with "tell us when you were born").
export function readBirthDateForm(form: ParentNode): { birthYear: number; birthMonth: number } {
  const value = (name: string): number => Number(form.querySelector<HTMLSelectElement>(`select[name="${name}"]`)?.value || 0);
  return { birthYear: value("birthYear"), birthMonth: value("birthMonth") };
}
