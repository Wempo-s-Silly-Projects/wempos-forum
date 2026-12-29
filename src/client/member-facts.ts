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

// Member facts quick check (2026-12-21; server side and rules in
// api/core/member-facts.ts). Every member tells us their country, their U.S.
// state if they're in the U.S., and their age group, only so the forum can
// follow local laws. Sign-up asks for the state under its country picker;
// existing members who haven't answered see one bar at the top of the page
// asking for just what's missing (it can't be closed, and posting waits for
// it). The birth month/year question is the sign-up one: only the age group
// it works out is kept, on the server.
import { api, errorMessageFor, fieldOf } from "./api.ts";
import { t } from "./i18n.ts";
import { birthDateField, readBirthDateForm } from "./age-check.ts";
import { COUNTRY_CODES, countryNamer } from "./signup-consent.ts";
import { currentLocale } from "./i18n.ts";

export const FACTS_PROMPT_CLASS = "member-facts-prompt";
type MissingFact = "country" | "region" | "age";
export interface FactsSessionStatus { readonly missing?: readonly string[]; readonly held?: boolean }

// USPS codes for the 50 states + DC (matches US_STATES on the server).
// Proper names, so they stay in English in every language.
const US_STATE_NAMES: Readonly<Record<string, string>> = Object.freeze({
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", // i18n-ignore: place names
  CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", // i18n-ignore: place names
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", // i18n-ignore: place names
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", // i18n-ignore: place names
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", // i18n-ignore: place names
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", // i18n-ignore: place names
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", // i18n-ignore: place names
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", // i18n-ignore: place names
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", // i18n-ignore: place names
});
export const US_STATE_CODES: readonly string[] = Object.freeze(Object.keys(US_STATE_NAMES));

function pickList(document: Document, id: string, name: string, prompt: string, options: ReadonlyArray<readonly [string, string]>): HTMLSelectElement {
  const select = document.createElement("select");
  select.id = id;
  select.name = name;
  const blank = document.createElement("option");
  blank.value = "";
  blank.textContent = prompt;
  select.append(blank);
  for (const [value, text] of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  return select;
}

function labelled(document: Document, select: HTMLSelectElement, text: string): HTMLDivElement {
  const field = document.createElement("div");
  field.className = "form-field";
  const label = document.createElement("label");
  label.htmlFor = select.id;
  label.textContent = text;
  field.append(label, select);
  return field;
}

// The state picker, shown (and required) only while `country` reads "US".
export function stateField(document: Document, id: string, country: () => string): { field: HTMLDivElement; sync: () => void } {
  const select = pickList(document, id, "region", t("facts.state"),
    US_STATE_CODES.map((code) => [code, US_STATE_NAMES[code] ?? code] as const));
  const field = labelled(document, select, t("facts.state"));
  const sync = () => {
    const isUs = country() === "US";
    field.hidden = !isUs;
    select.required = isUs;
    if (!isUs) select.value = "";
  };
  sync();
  return { field, sync };
}

// The sign-up form's state picker, wired to its country picker.
export function signupStateField(document: Document, form: ParentNode): HTMLDivElement {
  const countrySelect = form.querySelector<HTMLSelectElement>("#signup-consent-country");
  const { field, sync } = stateField(document, "signup-region", () => countrySelect?.value ?? "");
  // The connection guess fills the country in later and fires "change" too.
  countrySelect?.addEventListener("change", sync);
  return field;
}

export const readRegion = (form: ParentNode): string =>
  form.querySelector<HTMLSelectElement>('select[name="region"]')?.value || "";

function countryPicker(document: Document): HTMLSelectElement {
  const name = countryNamer();
  const options = COUNTRY_CODES.map((code) => [code, name(code)] as const)
    .sort((a, b) => a[1].localeCompare(b[1], currentLocale()));
  const select = pickList(document, "facts-country", "country", t("consent.countryUnknown"), options);
  select.required = true;
  return select;
}

function heldNote(document: Document): HTMLParagraphElement {
  const note = document.createElement("p");
  note.textContent = t("errors.ageHold");
  return note;
}

// The bar for a member with missing facts (or a held account), or null.
export function createFactsPrompt(document: Document, status: FactsSessionStatus | null | undefined): HTMLElement | null {
  if (!status) return null;
  const missing = (status.missing ?? []).filter((item): item is MissingFact => item === "country" || item === "region" || item === "age");
  if (!status.held && !missing.length) return null;
  const bar = document.createElement("section");
  bar.className = FACTS_PROMPT_CLASS;
  bar.setAttribute("aria-labelledby", "facts-title");
  const title = document.createElement("h2");
  title.id = "facts-title";
  title.textContent = t("facts.title");
  if (status.held) {
    bar.append(title, heldNote(document));
    return bar;
  }
  const lede = document.createElement("p");
  lede.textContent = t("facts.lede");
  const form = document.createElement("form");
  form.noValidate = false;
  const country = missing.includes("country") ? countryPicker(document) : null;
  if (country) form.append(labelled(document, country, t("consent.country")));
  if (missing.includes("region") || country) {
    // Without a country picker the server already knows it's the U.S.
    const { field, sync } = stateField(document, "facts-region", () => (country ? country.value : "US"));
    country?.addEventListener("change", sync);
    form.append(field);
  }
  if (missing.includes("age")) form.append(birthDateField(document));
  const message = document.createElement("p");
  message.className = "form-error";
  message.setAttribute("role", "alert");
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "button button-primary";
  save.textContent = t("common.save");
  form.append(message, save);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    save.disabled = true;
    message.textContent = "";
    const body = {
      country: country?.value ?? "",
      region: readRegion(form),
      ...(missing.includes("age") ? { age: readBirthDateForm(form) } : {}),
    };
    api("/api/me/facts", { method: "POST", body }).then((result) => {
      if (fieldOf(result, "held") === true) {
        bar.replaceChildren(title, heldNote(document));
        return;
      }
      bar.remove();
    }, (error: unknown) => {
      save.disabled = false;
      message.textContent = errorMessageFor(error, Number(fieldOf(error, "status")) || 400);
    });
  });
  bar.append(title, lede, form);
  return bar;
}

// Once per page load, at the top of the page (main is replaced on every route).
export function showFactsPrompt(document: Document, status: FactsSessionStatus | null | undefined): HTMLElement | null {
  if (document.querySelector?.("." + FACTS_PROMPT_CLASS)) return null;
  const bar = createFactsPrompt(document, status);
  if (bar) document.body.prepend(bar);
  return bar;
}
