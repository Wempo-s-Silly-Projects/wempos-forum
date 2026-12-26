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

// Which language a post is in, as one of the forum's locale codes, so Lookout
// can count its scores per language. franc (MIT, trigram statistics, 187
// languages, no network) guesses; too-short or unclear text is "und"
// (undetermined) and is counted on its own, never forced into a language.
// Only the first LANG_MAX_CHARS are read, to keep CPU low on the free plan.
import { francAll } from "franc";

export const LANG_MAX_CHARS = 600;
export const LANG_MIN_CHARS = 20;
export const LANG_TIE = 0.95;

// ISO 639-3 (franc) -> the forum's locale file names (public/locales).
// Macrolanguage members fold into the code the forum uses (Malay, Persian,
// Norwegian, Estonian, Latvian, Swahili, Azerbaijani, Uzbek-free etc.).
const TO_LOCALE: Readonly<Record<string, string>> = Object.freeze({
  afr: "af", amh: "am", arb: "ar", azj: "az", bak: "ba", bel: "be", ben: "bn", bos: "bs", bul: "bg", cat: "ca",
  ces: "cs", cmn: "zh", dan: "da", deu: "de", ekk: "et", ell: "el", eng: "en", epo: "eo", eus: "eu", ewe: "ee",
  fin: "fi", fra: "fr", heb: "he", hin: "hi", hrv: "hr", hun: "hu", hye: "hy", ind: "id", ita: "it", jpn: "ja",
  kor: "ko", lit: "lt", lvs: "lv", mya: "my", nld: "nl", nob: "nb", nno: "nb", nya: "ny", pes: "fa", prs: "fa",
  pol: "pl", por: "pt", ron: "ro", rus: "ru", slk: "sk", slv: "sl", spa: "es", srp: "sr", swe: "sv", swh: "sw",
  tam: "ta", tha: "th", tgl: "fil", tur: "tr", ukr: "uk", urd: "ur", vie: "vi", zlm: "ms", als: "sq", bam: "bm",
  chv: "cv", che: "ce", aka: "ak", aym: "ay", ayr: "ay", tat: "tt", kat: "ka", khm: "km", lao: "lo",
});

// Guess only among languages the forum has a locale for: with all 187 franc
// confuses short French with Norwegian and the like.
const ONLY = Object.keys(TO_LOCALE);

export function detectLanguage(text: string): string {
  const sample = [...String(text ?? "")].slice(0, LANG_MAX_CHARS).join("")
    .replace(/https?:\/\/\S+/g, " ").replace(/:[a-z0-9_+-]{1,40}:/gi, " ");
  if (sample.replace(/[\s\p{P}\p{S}\p{N}]/gu, "").length < LANG_MIN_CHARS) return "und";
  const ranked = francAll(sample, { minLength: LANG_MIN_CHARS, only: ONLY });
  const [best, runnerUp] = ranked;
  // A near tie means franc can't tell (short French scored as Norwegian in a
  // test): say "und" rather than count it under the wrong language.
  if (!best || best[0] === "und" || (runnerUp && runnerUp[1] > LANG_TIE)) return "und";
  return TO_LOCALE[best[0]] ?? "und";
}
