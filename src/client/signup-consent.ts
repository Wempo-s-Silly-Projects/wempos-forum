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

// Sign-up consent, split by country (2026-12-17; server side and sources in
// api/core/signup-consent.ts). Most people get one "i agree" box. Countries
// whose law wants each item agreed to separately (KR, CN) get an "agree to
// all" box plus one required box per item. The country starts as the
// server's guess from the connection and the picker lets people correct it.
// Required boxes carry `required`, so the browser blocks the submit button
// until they're ticked; the server checks again.
import { api, fieldOf } from "./api.ts";
import { currentLocale, t } from "./i18n.ts";
import { safeLegalUrl, siteSetting } from "./site-settings.ts";

// Fallback until GET /api/auth/consent answers (the server list wins).
let itemizedCountries: string[] = ["CN", "KR"];
const ITEMS = Object.freeze([
  Object.freeze({ key: "terms", labelKey: "consent.terms", link: "tos_url" }),
  Object.freeze({ key: "privacy", labelKey: "consent.privacy", link: "privacy_policy_url" }),
  Object.freeze({ key: "overseas", labelKey: "consent.overseas", link: "privacy_policy_url" }),
]);
const LINK_TEXT = Object.freeze({ tos_url: "consent.readTerms", privacy_policy_url: "consent.readPolicy" });
type LegalLink = keyof typeof LINK_TEXT;
type ConsentMode = "itemized" | "combined";
export type SignupConsent =
  | { country: string; terms: boolean; privacy: boolean; overseas: boolean }
  | { country: string; agree: boolean };

// ISO 3166-1 alpha-2, the codes Cloudflare's cf.country uses.
export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV " +
  "BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET " +
  "FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM " +
  "IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD " +
  "ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE " +
  "PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST " +
  "SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS " +
  "XK YE YT ZA ZM ZW"
).split(" ");

export function countryNamer(): (code: string) => string {
  try {
    const names = new Intl.DisplayNames([currentLocale(), "en"], { type: "region" });
    return (code: string) => names.of(code) || code;
  } catch {
    return (code: string) => code;
  }
}

export const consentModeFor = (country: string, list: readonly string[] = itemizedCountries): ConsentMode =>
  (list.includes(country) ? "itemized" : "combined");

function checkbox(document: Document, { name, required = false }: { name: string; required?: boolean }): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.name = name;
  input.id = `signup-consent-${name}`;
  input.required = required;
  return input;
}

function readLink(document: Document, settingKey: LegalLink): HTMLAnchorElement | null {
  const href = safeLegalUrl(siteSetting(settingKey));
  if (!href) return null;
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer"; // i18n-ignore: link relation tokens
  link.textContent = t(LINK_TEXT[settingKey]);
  return link;
}

function row(document: Document, input: HTMLInputElement, text: string, link?: HTMLAnchorElement | null): HTMLDivElement {
  const wrapper = document.createElement("div");
  wrapper.className = "consent-row";
  const label = document.createElement("label");
  label.htmlFor = input.id;
  label.append(input, document.createTextNode(` ${text}`));
  wrapper.append(label);
  if (link) wrapper.append(document.createTextNode(" "), link);
  return wrapper;
}

function combinedBoxes(document: Document): HTMLDivElement[] {
  const box = checkbox(document, { name: "agree", required: true });
  const links = document.createElement("span");
  for (const key of ["tos_url", "privacy_policy_url"] as const) {
    const link = readLink(document, key);
    if (link) links.append(document.createTextNode(" "), link);
  }
  const wrapper = row(document, box, t("consent.agreeCombined"));
  if (links.childNodes.length) wrapper.append(links);
  return [wrapper];
}

function itemizedBoxes(document: Document): HTMLDivElement[] {
  const all = checkbox(document, { name: "agreeAll" });
  const items = ITEMS.map((item) => ({ item, input: checkbox(document, { name: item.key, required: true }) }));
  all.addEventListener("change", () => {
    for (const { input } of items) input.checked = all.checked;
  });
  for (const { input } of items) {
    input.addEventListener("change", () => {
      all.checked = items.every((entry) => entry.input.checked);
    });
  }
  const allRow = row(document, all, t("consent.agreeAll"));
  allRow.classList.add("consent-all");
  return [allRow, ...items.map(({ item, input }) =>
    row(document, input, t("consent.required", { item: t(item.labelKey) }), readLink(document, item.link)))];
}

// The fieldset the sign-up form appends before its submit button.
export function signupConsentSection(document: Document): HTMLFieldSetElement {
  const fieldset = document.createElement("fieldset");
  fieldset.className = "signup-consent";
  const legend = document.createElement("legend");
  legend.textContent = t("consent.title");
  fieldset.append(legend);

  const field = document.createElement("div");
  field.className = "form-field";
  const label = document.createElement("label");
  label.htmlFor = "signup-consent-country";
  label.textContent = t("consent.country");
  const select = document.createElement("select");
  select.id = "signup-consent-country";
  select.name = "consentCountry";
  // Member facts (0131): a country is required now; the blank first option
  // is just the "pick a country" prompt.
  select.required = true;
  const unknown = document.createElement("option");
  unknown.value = "";
  unknown.textContent = t("consent.countryUnknown");
  select.append(unknown);
  const name = countryNamer();
  const options = COUNTRY_CODES.map((code) => ({ code, label: name(code) }))
    .sort((a, b) => a.label.localeCompare(b.label, currentLocale()));
  for (const { code, label: text } of options) {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = text;
    select.append(option);
  }
  const help = document.createElement("p");
  help.className = "muted form-help";
  help.textContent = t("consent.countryHelp");
  field.append(label, select, help);

  const boxes = document.createElement("div");
  boxes.className = "consent-boxes";
  const paint = () => {
    const mode = consentModeFor(select.value);
    if (boxes.dataset.mode === mode) return;
    boxes.dataset.mode = mode;
    boxes.replaceChildren(...(mode === "itemized" ? itemizedBoxes(document) : combinedBoxes(document)));
  };
  select.addEventListener("change", paint);
  fieldset.append(field, boxes);
  paint();

  api("/api/auth/consent").then((reply) => {
    const countries = fieldOf(reply, "itemizedCountries");
    if (Array.isArray(countries)) itemizedCountries = countries.slice();
    // Only fill in the guess if the person hasn't picked a country already.
    const guess = fieldOf(reply, "country");
    if (!select.value && typeof guess === "string" && COUNTRY_CODES.includes(guess)) {
      select.value = guess;
      // Lets the state picker (member-facts.ts) follow the guess too.
      select.dispatchEvent(new Event("change"));
    }
    paint();
  }).catch(() => {
    // No guess: the picker stays on its "pick a country" prompt (required)
    // and the server checks the submitted boxes against the submitted country.
  });
  return fieldset;
}

// The consent block for POST /api/auth/register.
export function readSignupConsentForm(form: ParentNode): SignupConsent {
  const country = form.querySelector<HTMLSelectElement>("#signup-consent-country")?.value || "";
  const ticked = (name: string): boolean => form.querySelector<HTMLInputElement>(`#signup-consent-${name}`)?.checked === true;
  if (consentModeFor(country) === "itemized") {
    return { country, terms: ticked("terms"), privacy: ticked("privacy"), overseas: ticked("overseas") };
  }
  return { country, agree: ticked("agree") };
}
