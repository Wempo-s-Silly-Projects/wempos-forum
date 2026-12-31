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

// What the law needs to know about a member: country, U.S. state and age
// group. Signing up asks for all of it; a member from before that was asked
// gets one bar on top of the page for what's missing.
//
// The birth question stays neutral: month and year, both blank at first, every
// year listed, and nothing that hints at where the limit is. The answer goes
// to the server once and is kept nowhere.
import { api, errorMessage } from "../core/api.js";
import { el, heading } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { device } from "../core/storage.js";

const HOLD_KEY = "wempo_signup_hold";
const HOLD_MS = 24 * 60 * 60 * 1000;
// As many as the server accepts (OLDEST_LISTED_YEARS in api/core/age-check.js).
const LISTED_YEARS = 120;

/** After a refused age this browser shows the refusal for a day, so another answer can't be tried straight away. */
export const signUpHeld = (now = Date.now()) => Number(device.get(HOLD_KEY)) > now;
export const holdSignUp = (now = Date.now()) => device.set(HOLD_KEY, String(now + HOLD_MS));

// ISO 3166-1 alpha-2, the codes Cloudflare uses for a visitor's country.
export const COUNTRY_CODES = Object.freeze((
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV " +
  "BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET " +
  "FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM " +
  "IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD " +
  "ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE " +
  "PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST " +
  "SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS " +
  "XK YE YT ZA ZM ZW").split(" "));

// Names of places, so they're the same in every language.
const US_STATES = Object.freeze({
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
export const US_STATE_CODES = Object.freeze(Object.keys(US_STATES));

/** A list to pick from that starts on nothing but its prompt. options: [[value, text]] */
const picker = (attributes, prompt, options) => el("select", { required: true, ...attributes },
  [["", prompt], ...options].map(([value, text]) => el("option", { value, text })));

const labelled = (select, label, ...rest) => el("div", { class: "form-field" }, el("label", { for: select.id, text: label }), select, ...rest);

function countries() {
  const names = new Intl.DisplayNames([currentLocale(), "en"], { type: "region" });
  return COUNTRY_CODES.map((code) => [code, names.of(code) ?? code]).sort((a, b) => a[1].localeCompare(b[1], currentLocale()));
}

/**
 * The country question, and the state question right under it while the answer
 * is the U.S. (elsewhere it isn't on the page at all). Answers the country list.
 */
export function askWhere(parent, { id, name, regionId, help }) {
  const country = picker({ id, name }, t("consent.countryUnknown"), countries());
  const place = labelled(country, t("consent.country"), help && el("p", { class: "muted form-help", text: help }));
  const region = askState(regionId);
  country.addEventListener("change", () => {
    if (country.value === "US") place.after(region);
    else region.remove();
  });
  parent.append(place);
  return country;
}

const askState = (id) => labelled(picker({ id, name: "region" }, t("facts.state"), Object.entries(US_STATES)), t("facts.state"));

export function askBirth(now = new Date()) {
  const month = new Intl.DateTimeFormat([currentLocale(), "en"], { month: "long", timeZone: "UTC" });
  const months = Array.from({ length: 12 }, (_, index) => [String(index + 1), month.format(Date.UTC(2000, index, 1))]);
  const years = Array.from({ length: LISTED_YEARS + 1 }, (_, back) => String(now.getUTCFullYear() - back)).map((year) => [year, year]);
  return el("fieldset", { class: "form-field signup-birth" },
    el("legend", { text: t("age.label") }),
    el("div", { class: "signup-birth-row" },
      picker({ id: "signup-birth-month", name: "birthMonth", "aria-label": t("age.month") }, t("age.month"), months),
      picker({ id: "signup-birth-year", name: "birthYear", "aria-label": t("age.year") }, t("age.year"), years)),
    el("p", { class: "muted form-help", text: t("age.help") }));
}

/** 0 for a list nobody touched; the server asks again then. */
export const readBirth = (text) => ({ birthYear: Number(text("birthYear")), birthMonth: Number(text("birthMonth")) });

// ---- the bar for members who haven't answered ------------------------------------

const FACTS = ["country", "region", "age"];
const heldNote = () => el("p", { text: t("errors.ageHold") });

function factsForm(missing, done) {
  const message = el("p", { class: "form-error", role: "alert" });
  const save = el("button", { type: "submit", class: "button button-primary", icon: "save", text: t("common.save") });
  const form = el("form", {});
  if (missing.includes("country")) askWhere(form, { id: "facts-country", name: "country", regionId: "facts-region" });
  // Only the state is missing: the forum knows it's the U.S.
  else if (missing.includes("region")) form.append(askState("facts-region"));
  if (missing.includes("age")) form.append(askBirth());
  form.append(message, save);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    save.disabled = true;
    message.textContent = "";
    const values = new FormData(form);
    const text = (name) => String(values.get(name) ?? "");
    try {
      done(await api("/api/me/facts", {
        method: "POST",
        body: { country: text("country"), region: text("region"), ...(missing.includes("age") ? { age: readBirth(text) } : {}) },
      }));
    } catch (error) {
      save.disabled = false;
      message.textContent = error.message || errorMessage(error, error.status);
    }
  });
  return form;
}

/** The bar for a member with something missing, or whose account is on hold; else null. */
export function factsBar(status) {
  const missing = FACTS.filter((fact) => status?.missing?.includes(fact));
  if (!status || (!status.held && missing.length === 0)) return null;
  const title = heading({ icon: "user-round", text: t("facts.title") }, 2);
  title.id = "facts-title";
  const bar = el("section", { class: "member-facts-prompt", "aria-labelledby": title.id }, title);
  if (status.held) {
    bar.append(heldNote());
    return bar;
  }
  bar.append(el("p", { text: t("facts.lede") }), factsForm(missing, (answer) => {
    if (answer?.held === true) bar.replaceChildren(title, heldNote());
    else bar.remove();
  }));
  return bar;
}

/** On top of the page, over every page, until it's answered. */
export function showFactsBar(status) {
  if (document.querySelector(".member-facts-prompt")) return;
  const bar = factsBar(status);
  if (bar) document.body.prepend(bar);
}
