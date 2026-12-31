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

// Posts in another language, in yours: the forum's AI translates them, like on
// the website. Which language one is in gets worked out here, with the
// website's own rules (public/js/read/lang-detect.js, copied and tested) and
// franc-min's letter statistics.
import { Oops } from "./oops.js";
import { maskSpoilers } from "./markdown-core.js";

const MODULE = "translate";
const PATH = "/api/posts/{post}/translation";
const AT_ONCE = 2;
// The names of a language the translator goes by.
const ALIASES = { nb: "no", nn: "no", iw: "he", fil: "tl", in: "id", ji: "yi" };

/** "pt" for "pt-BR", the way the translator wants it. */
export function modelLanguage(tag) {
  const [base] = String(tag ?? "").trim().toLowerCase().split(/[-_]/);
  return ALIASES[base] ?? base;
}

/** The language `body` is in, or null when it can't be told. */
export async function languageOf(body) {
  if (!isLongEnough(proseOf(body))) return null;
  const [{ data }, { expressions }] = await Promise.all([import("./vendor/franc-min/data.js"), import("./vendor/franc-min/expressions.js")]);
  return languageFrom(body, { data, expressions });
}

/** "Spanish" for "es", in the reader's language. */
export function languageName(code, words) {
  try {
    return new Intl.DisplayNames([words.code], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Whether posts get translated for whoever is here. Guests can't switch it off, only read a post with --original. */
async function isWanted(cli) {
  if (cli.options.original || !cli.has("GET", PATH) || !(await cli.siteFacts()).modules?.includes(MODULE)) return false;
  if (!cli.forum.me || !cli.has("GET", "/api/me/auto-translate")) return true;
  return (await cli.get("/api/me/auto-translate")).on !== false;
}

/** The posts, with those in another language in yours. One that can't be translated stays as it is. */
export async function inYourLanguage(cli, posts) {
  const to = modelLanguage(cli.words.code);
  const from = await Promise.all(posts.map(({ body }) => (typeof body === "string" ? languageOf(body) : null)));
  const waiting = posts.map((_, index) => index).filter((index) => from[index] && modelLanguage(from[index]) !== to);
  if (!waiting.length || !(await isWanted(cli))) return posts;
  const done = [...posts];
  const work = async () => {
    while (waiting.length) {
      const index = waiting.shift();
      const query = new URLSearchParams({ from: modelLanguage(from[index]), to });
      try {
        const { translation } = await cli.get(`${PATH.replace("{post}", Number(posts[index].id))}?${query}`);
        if (typeof translation?.body === "string" && translation.body) done[index] = { ...posts[index], body: translation.body, translatedFrom: languageName(from[index], cli.words) };
      } catch (error) {
        if (!(error instanceof Oops)) throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return done;
}

// --- from here on a copy of public/js/read/lang-detect.js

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
