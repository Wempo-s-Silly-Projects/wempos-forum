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

// Which language a post is written in, worked out in the browser with
// franc-min's letter statistics (public/js/vendor/franc-min).
import { maskSpoilers } from "../shared/markdown-core.js";

// Shorter texts are guesses.
export const LEAST_LETTERS = 40;
const MOST_CHARS = 2048;
const NOT_SEEN = 300;

// franc's three letter codes to the ones lang="" wants.
const SHORT_CODES = new Map(Object.entries({
  spa: "es", eng: "en", por: "pt", ind: "id", fra: "fr", deu: "de", jav: "jv", vie: "vi", ita: "it", tur: "tr", pol: "pl", swh: "sw", sun: "su",
  ron: "ro", hau: "ha", bos: "bs", hrv: "hr", nld: "nl", srp: "sr", yor: "yo", uzn: "uz", zlm: "ms", ibo: "ig", tgl: "tl", hun: "hu", azj: "az",
  ces: "cs", run: "rn", plt: "mg", nya: "ny", kin: "rw", zul: "zu", swe: "sv", lin: "ln", som: "so", rus: "ru", ukr: "uk", bel: "be", bul: "bg",
  kaz: "kk", arb: "ar", urd: "ur", pes: "fa", pbu: "ps", hin: "hi", mar: "mr", npi: "ne", cmn: "zh", ben: "bn", jpn: "ja", kor: "ko", tel: "te",
  tam: "ta", guj: "gu", kan: "kn", mal: "ml", mya: "my", pan: "pa", amh: "am", tha: "th", sin: "si", ell: "el",
}));
const shortCode = (code) => SHORT_CODES.get(code) ?? (/^[a-z]{3}$/.test(code) ? code : null);

/** The words of a post without its code, links, names and markdown. */
export const proseOf = (body) => String(body ?? "")
  .replace(/```[\s\S]*?(```|$)/g, " ").replace(/`[^`\n]*`/g, " ")
  .replace(/\]\([^)\s]*\)/g, "]").replace(/\bhttps?:\/\/\S+/gi, " ")
  .replace(/@\w+/g, " ").replace(/[#>*_~|[\]()]/g, " ").replace(/\s+/g, " ").trim();

const count = (text, shape) => text.match(shape)?.length ?? 0;
export const isLongEnough = (text) => count(text, /\p{L}/gu) >= LEAST_LETTERS;

// How often each run of three letters comes up.
function trigrams(text) {
  const padded = ` ${text.replace(/[!-@]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase()} `;
  const counts = new Map();
  for (let at = 0; at + 3 <= padded.length; at += 1) {
    const gram = padded.slice(at, at + 3);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return [...counts];
}

const ranks = new Map();
/** A language's usual runs of three letters, the most common first. */
function ranksOf(model) {
  if (!ranks.has(model)) ranks.set(model, new Map(model.split("|").map((gram, rank) => [gram, rank])));
  return ranks.get(model);
}
const distance = (grams, usual) => grams.reduce((sum, [gram, times]) => sum + (usual.has(gram) ? Math.abs(times - usual.get(gram) - 1) : NOT_SEEN), 0);

const lowest = (entries) => entries.reduce((best, entry) => (best === null || entry[1] < best[1] ? entry : best), null)?.[0] ?? null;

/** data and expressions come from franc-min. Null when it can't be told. */
export function languageFrom(body, { data, expressions }) {
  const text = proseOf(maskSpoilers(body)).slice(0, MOST_CHARS);
  if (!isLongEnough(text)) return null;
  const scripts = Object.entries(expressions).map(([name, shape]) => [name, -count(text, new RegExp(shape.source, "g"))]);
  const script = lowest(scripts.filter(([, hits]) => hits < 0));
  if (!script) return null;
  if (!Object.hasOwn(data, script)) return shortCode(script);
  const grams = trigrams(text);
  const code = lowest(Object.entries(data[script]).map(([name, model]) => [name, distance(grams, ranksOf(model))]));
  return code && shortCode(code);
}

let profiles = null;
/** The language's code, or null. */
export async function detectLanguage(body) {
  if (!isLongEnough(proseOf(body))) return null;
  profiles ??= Promise.all([import("/js/vendor/franc-min/data.js"), import("/js/vendor/franc-min/expressions.js")])
    .then(([{ data }, { expressions }]) => ({ data, expressions }));
  try {
    return languageFrom(body, await profiles);
  } catch {
    profiles = null;
    return null;
  }
}
