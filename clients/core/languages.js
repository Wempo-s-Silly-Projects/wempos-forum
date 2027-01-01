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

// node clients/core/languages.js: what each language is called in every
// language the forum has, into src/languages.json. Rust has no Intl. Only the
// languages the apps can tell apart by themselves (the crate whatlang) and the
// forum can translate. The result is committed, like words.json.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCALES } from "../../public/js/shared/locales.js";
import { modelLanguage } from "../../public/js/shared/translate-languages.js";

// whatlang's code and the usual short one.
const KNOWN = [
  "eng:en", "rus:ru", "cmn:zh", "spa:es", "por:pt", "ita:it", "ben:bn", "fra:fr", "deu:de", "ukr:uk", "kat:ka", "ara:ar", "hin:hi", "jpn:ja",
  "heb:he", "yid:yi", "pol:pl", "amh:am", "jav:jv", "kor:ko", "nob:nb", "dan:da", "swe:sv", "fin:fi", "tur:tr", "nld:nl", "hun:hu", "ces:cs",
  "ell:el", "bul:bg", "bel:be", "mar:mr", "kan:kn", "ron:ro", "slv:sl", "hrv:hr", "srp:sr", "mkd:mk", "lit:lt", "lav:lv", "est:et", "tam:ta",
  "vie:vi", "urd:ur", "tha:th", "guj:gu", "uzb:uz", "pan:pa", "aze:az", "ind:id", "tel:te", "pes:fa", "mal:ml", "ori:or", "mya:my", "nep:ne",
  "sin:si", "khm:km", "tuk:tk", "zul:zu", "sna:sn", "afr:af", "lat:la", "slk:sk", "cat:ca", "tgl:tl", "hye:hy", "cym:cy", "aka:ak", "epo:eo",
];

const pairs = KNOWN.map((pair) => pair.split(":")).map(([long, short]) => [long, modelLanguage(short)]).filter(([, short]) => short);
const nameIn = (locale, code) => new Intl.DisplayNames([locale], { type: "language" }).of(code) || code;
const codes = LOCALES.map((locale) => (typeof locale === "string" ? locale : locale.code));
const made = {
  short: Object.fromEntries(pairs),
  // What the forum calls the language the reader picked.
  reader: Object.fromEntries(codes.map((code) => [code, modelLanguage(code)])),
  names: Object.fromEntries(codes.map((code) => [code, Object.fromEntries(pairs.map(([, short]) => [short, nameIn(code, short)]))])),
};
writeFileSync(join(import.meta.dirname, "src/languages.json"), `${JSON.stringify(made)}\n`);
