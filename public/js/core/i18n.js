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

// The forum in the reader's own language. Texts live in /locales/<code>.json;
// t(key) answers at once, so a page waits for i18nReady() before it paints.
// A missing text falls back to English, then to its key. Always painted as
// text, never as markup.
import { LOCALES } from "../shared/locales.js";
import { takeEarly } from "../early-fetch.js";
import { readyReply } from "./ready.js";
import { DEFAULT_SITE_NAME, brand, moduleOptedIn, setting } from "./site.js";
import { device } from "./storage.js";

const ENGLISH = "en";
const STORAGE_KEY = "wempo-locale";
const BY_CODE = new Map(LOCALES.map((locale) => [locale.code.toLowerCase(), locale]));
// Browsers that know a language by another code.
const OTHER_CODES = new Map([["iw", "he"], ["in", "id"], ["no", "nb"], ["nn", "nb"], ["tl", "fil"]]);
const TRADITIONAL_CHINESE = ["hant", "tw", "hk", "mo"];
// Plural forms English doesn't have, so there's no English text to fall back to.
const OWN_PLURALS = ["zero", "two", "few", "many"];

export const directionOf = (code) => BY_CODE.get(code.toLowerCase())?.dir ?? "ltr";

/** Our language for a browser's tag ("pt-BR" -> "pt"), or null. */
export function matchLocale(tag) {
  const lower = String(tag ?? "").trim().toLowerCase().replaceAll("_", "-");
  const exact = BY_CODE.get(lower);
  if (exact) return exact.code;
  const [language, ...rest] = lower.split("-");
  if (language === "zh") return rest.some((part) => TRADITIONAL_CHINESE.includes(part)) ? "zh-Hant" : "zh-Hans";
  if (language === "sr") return rest.includes("latn") ? "sr-Latn" : "sr";
  return BY_CODE.get(OTHER_CODES.get(language) ?? language)?.code ?? null;
}

/** What the reader picked, else the first language of theirs that we have. */
export const pickLocale = (stored, preferred) => [stored, ...preferred].map(matchLocale).find(Boolean) ?? ENGLISH;

// A browser without a language's plural rules quietly uses its own language's.
// English rules are the safer guess.
function pluralRules(code) {
  const rules = new Intl.PluralRules(code);
  const language = (tag) => tag.split("-")[0].toLowerCase();
  return language(rules.resolvedOptions().locale) === language(code) ? rules : new Intl.PluralRules(ENGLISH);
}

// In a right-to-left sentence, a name or number between these two invisible
// marks keeps its own direction and can't shuffle the words around it.
const isolated = (value) => `\u2068${value}\u2069`;

const fill = (text, vars, wrap) => text.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(vars, name) ? wrap(String(vars[name])) : whole));

/** texts: this language's, english: the fallback, site: the forum's name and own wording. */
export function createTranslator(code, texts, english, site = {}) {
  const siteName = site.siteName || DEFAULT_SITE_NAME;
  const rules = pluralRules(code);
  const heading = site.tagline ? `${siteName}: ${site.tagline}` : null;
  const ownWords = { "shell.tagline": heading, "feed.introTitle": heading, "shell.footer": site.footer || null };
  const find = (key) => [texts[key], english[key]].find((text) => typeof text === "string");
  const plural = (key, count) => {
    const form = rules.select(Number(count));
    if (OWN_PLURALS.includes(form) && typeof texts[`${key}.${form}`] === "string") return texts[`${key}.${form}`];
    return (form === "one" ? find(`${key}.one`) : undefined) ?? find(`${key}.other`) ?? key;
  };
  const withWrap = (wrap) => ({
    one: (key, vars) => ownWords[key] ?? fill(find(key) ?? key, { siteName, ...vars }, wrap),
    many: (key, count, vars) => fill(plural(key, count), { siteName, ...vars, count }, wrap),
  });
  const plain = withWrap((value) => value);
  const shown = directionOf(code) === "rtl" ? withWrap(isolated) : plain;
  return { code, t: shown.one, tn: shown.many, tPlain: plain.one, tnPlain: plain.many };
}

let active = createTranslator(ENGLISH, {}, {});
let ready = null;

export const t = (key, vars) => active.t(key, vars);
/** The text for a count: tn("bell.threadGroup", 3). */
export const tn = (key, count, vars) => active.tn(key, count, vars);
/** Like t, for text somebody copies out (an address, a code): no invisible marks in it. */
export const tPlain = (key, vars) => active.tPlain(key, vars);
export const tnPlain = (key, count, vars) => active.tnPlain(key, count, vars);
export const currentLocale = () => active.code;
/** The reader's time zone where the server paints. Undefined in a browser, whose own zone is the right one. */
export const currentZone = () => active.timeZone;

/** Runs `work` with these texts instead. For the server, which paints for many readers: work may not wait for anything. */
export function withTranslator(translator, work) {
  const before = active;
  active = translator;
  try {
    return work();
  } finally {
    active = before;
  }
}

async function readJson(path) {
  const ready = await readyReply(path);
  if (ready === false) throw new Error(`${path} isn't in the ready page`);
  const response = ready ?? await takeEarly(path) ?? await fetch(path, { headers: { Accept: "application/json" }, credentials: "same-origin" });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json();
}

async function readTexts(code) {
  try {
    return await readJson(`/locales/${encodeURIComponent(code)}.json`) ?? {};
  } catch (error) {
    console.error(`Could not load the ${code} texts:`, error);
    return {};
  }
}

const onlyTexts = (table) => Object.fromEntries(Object.entries(table ?? {}).filter(([, text]) => typeof text === "string"));

// The owner's own wording.
async function readSiteTexts(code) {
  if (!moduleOptedIn("site-texts")) return { texts: {}, fallback: {} };
  try {
    const reply = await readJson(`/api/site-texts?locale=${encodeURIComponent(code)}`);
    return { texts: onlyTexts(reply?.texts), fallback: onlyTexts(reply?.fallback) };
  } catch {
    return { texts: {}, fallback: {} };
  }
}

const TRANSLATED_ATTRIBUTES = ["aria-label", "placeholder", "title", "alt"];

/** Fills in markup that carries data-i18n="key" or data-i18n-<attribute>="key". */
export function translateMarkup(root) {
  for (const node of root.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const name of TRANSLATED_ATTRIBUTES) {
    for (const node of root.querySelectorAll(`[data-i18n-${name}]`)) node.setAttribute(name, t(node.getAttribute(`data-i18n-${name}`)));
  }
}

async function start() {
  const owners = setting("default_locale");
  const code = pickLocale(device.get(STORAGE_KEY), owners ? [owners] : navigator.languages ?? [navigator.language]);
  const [base, own, site] = await Promise.all([readTexts(ENGLISH), code === ENGLISH ? {} : readTexts(code), readSiteTexts(code)]);
  const english = { ...base, ...site.fallback };
  active = createTranslator(code, { ...(code === ENGLISH ? english : own), ...site.texts }, english, brand());
  document.documentElement.lang = code;
  document.documentElement.dir = directionOf(code);
  translateMarkup(document);
}

export function i18nReady() {
  ready ??= start();
  return ready;
}

/** Remembers the language and loads the page again in it. */
export function setLocale(code) {
  device.set(STORAGE_KEY, matchLocale(code) ?? ENGLISH);
  location.reload();
}
