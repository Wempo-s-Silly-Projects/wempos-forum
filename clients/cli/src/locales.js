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

// Every language the forum ships: its code, its own name for itself, and which
// way it is written.
const RIGHT_TO_LEFT = Object.freeze(["ar", "he", "fa", "ur", "dv"]);

const NAMES = Object.freeze({
  en: "English",
  es: "Español",
  pt: "Português",
  fr: "Français",
  br: "Brezhoneg",
  kw: "Kernewek",
  de: "Deutsch",
  it: "Italiano",
  co: "Corsu",
  ca: "Català",
  eu: "Euskara",
  an: "Aragonés",
  eo: "Esperanto",
  ro: "Română",
  nl: "Nederlands",
  af: "Afrikaans",
  da: "Dansk",
  nb: "Norsk bokmål",
  sv: "Svenska",
  fi: "Suomi",
  et: "Eesti",
  pl: "Polski",
  cs: "Čeština",
  sk: "Slovenčina",
  hu: "Magyar",
  hr: "Hrvatski",
  sr: "Српски",
  "sr-Latn": "Srpski (latinica)",
  bs: "Bosanski",
  bg: "Български",
  sq: "Shqip",
  el: "Ελληνικά",
  ru: "Русский",
  uk: "Українська",
  be: "Беларуская",
  ab: "Аҧсуа",
  av: "Авар мацӏ",
  ba: "Башҡорт теле",
  cv: "Чӑвашла",
  ce: "Нохчийн мотт",
  tr: "Türkçe",
  az: "Azərbaycanca",
  hy: "Հայերեն",
  ar: "العربية",
  he: "עברית",
  fa: "فارسی",
  ur: "اردو",
  dv: "ދިވެހި",
  hi: "हिन्दी",
  bn: "বাংলা",
  as: "অসমীয়া",
  ta: "தமிழ்",
  dz: "རྫོང་ཁ",
  id: "Bahasa Indonesia",
  ms: "Bahasa Melayu",
  fil: "Filipino",
  ch: "Finu' Chamoru",
  bi: "Bislama",
  vi: "Tiếng Việt",
  th: "ไทย",
  my: "မြန်မာ",
  ay: "Aymar aru",
  cr: "ᓀᐦᐃᔭᐍᐏᐣ",
  sw: "Kiswahili",
  am: "አማርኛ",
  aa: "Qafar af",
  ak: "Akan",
  ee: "Eʋegbe",
  bm: "Bamanankan",
  ny: "Chichewa",
  ja: "日本語",
  ko: "한국어",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
});

export const LOCALES = Object.freeze(Object.entries(NAMES).map(([code, name]) =>
  Object.freeze({ code, name, dir: RIGHT_TO_LEFT.includes(code) ? "rtl" : "ltr" })));
