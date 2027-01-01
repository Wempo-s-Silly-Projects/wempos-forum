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

// Made-up newcomers: who they are and what they'd type. Nobody here is real.
// One seed always gives the same people, so two versions of the forum meet
// exactly the same crowd (tests/e2e/newcomers.js walks them through it).

// language: [country, what they'd call themselves, the same in Latin letters or ""]
const HOMES = Object.freeze({
  en: ["US", "sunny day", ""], es: ["MX", "José Peña", "jose_pena"], pt: ["BR", "João Cação", "joao_cacao"], fr: ["FR", "Zoé Lefèvre", "zoe_lefevre"],
  br: ["FR", "Yannig ar Gall", ""], kw: ["IE", "Jowan Pasco", ""], de: ["DE", "Jürgen Groß", "juergen_gross"], it: ["IT", "Nicolò Rossi", "nicolo_rossi"],
  co: ["FR", "Ghjuvan Petru", ""], ca: ["ES", "Núria Puig", "nuria_puig"], eu: ["ES", "Iñaki Etxe", "inaki_etxe"], an: ["ES", "Chuan d'Uesca", "chuan_uesca"],
  eo: ["NL", "Ĝoja Ŝtono", "goja_stono"], ro: ["RO", "Ștefan Țiu", "stefan_tiu"], nl: ["NL", "Daan de Vries", ""], af: ["ZA", "Pieter Botha", ""],
  da: ["DK", "Søren Ågård", "soren_agard"], nb: ["NO", "Bjørn Ås", "bjorn_as"], sv: ["SE", "Åsa Öberg", "asa_oberg"], fi: ["FI", "Väinö Mäki", "vaino_maki"],
  et: ["EE", "Tõnu Pärn", "tonu_parn"], pl: ["PL", "Łukasz Żak", "lukasz_zak"], cs: ["CZ", "Jiří Dvořák", "jiri_dvorak"], sk: ["SK", "Ľuboš Šťastný", "lubos_stastny"],
  hu: ["HU", "Gergő Szűcs", "gergo_szucs"], hr: ["HR", "Željko Čule", "zeljko_cule"], sr: ["RS", "Милош Ћирић", "milos_ciric"], "sr-Latn": ["RS", "Miloš Đurić", "milos_djuric"],
  bs: ["BA", "Džana Hodžić", "dzana_hodzic"], bg: ["BG", "Георги", "georgi"], sq: ["AL", "Ëngjëll Çela", "engjell_cela"], el: ["GR", "Γιώργος", "giorgos"],
  ru: ["KZ", "Солнышко", "solnyshko"], uk: ["UA", "Їжачок", "yizhachok"], be: ["BY", "Зорка", "zorka"], ab: ["GE", "Амра", "amra"], av: ["GE", "Ахмад", "ahmad_av"],
  ba: ["KZ", "Айгөл", "aigol"], cv: ["KZ", "Илемпи", "ilempi"], ce: ["GE", "Зелим", "zelim"], tr: ["TR", "Işıl Güneş", "isil_gunes"], az: ["AZ", "Əli Məmmədov", "eli_memmedov"],
  hy: ["AM", "Արամ", "aram_hy"], ar: ["EG", "نور الهدى", "nour_huda"], he: ["IL", "נועה", "noa_il"], fa: ["CA", "سارا", "sara_fa"], ur: ["PK", "عائشہ", "ayesha_pk"],
  dv: ["MV", "އަޙްމަދު", "ahmed_mv"], hi: ["IN", "प्रिया", "priya_in"], bn: ["BD", "অনিক", "anik_bd"], as: ["IN", "মৌসুমী", "mousumi"], ta: ["LK", "கவிதா", "kavitha"],
  dz: ["BT", "བསོད་ནམས", "sonam_bt"], id: ["ID", "Budi Santoso", ""], ms: ["MY", "Siti Aminah", ""], fil: ["PH", "Juan dela Cruz", ""], ch: ["GU", "Tåsi Cruz", "tasi_cruz"],
  bi: ["VU", "Moli Tabi", ""], vi: ["VN", "Nguyễn Ánh", "nguyen_anh"], th: ["TH", "สมชาย", "somchai"], my: ["MM", "အောင်အောင်", "aung_aung"], ay: ["BO", "Wayra Mamani", ""],
  cr: ["CA", "ᓂᐱᔥ", "nipish"], sw: ["KE", "Amani Otieno", ""], am: ["ET", "አበበ", "abebe"], aa: ["DJ", "Qali Cumad", ""], ak: ["GH", "Kofi Ɔsei", "kofi_osei"],
  ee: ["GH", "Kɔdzo Mɛnsa", "kodzo_mensa"], bm: ["ML", "Fanta Kɔnɛ", "fanta_kone"], ny: ["MW", "Chikondi Banda", ""], ja: ["JP", "さくら", "sakura_jp"],
  ko: ["KR", "민준", "minjun_kr"], "zh-Hans": ["SG", "小明", "xiaoming"], "zh-Hant": ["TW", "小美", "xiaomei"],
});
export const LANGUAGES = Object.freeze(Object.keys(HOMES));
const POSTS = Object.freeze({
  en: "hi everyone, just joined! what are you all playing these days?", es: "¡hola! acabo de llegar, ¿a qué jugáis?", fr: "salut tout le monde, je viens d'arriver !",
  de: "hallo zusammen, ich bin neu hier!", pt: "oi gente, acabei de chegar!", ja: "はじめまして！よろしくお願いします。", ar: "مرحبا بالجميع، أنا جديد هنا!", ko: "안녕하세요! 방금 가입했어요.",
  ru: "привет всем, я тут новенький!", hi: "नमस्ते! मैं यहाँ नया हूँ।", "zh-Hans": "大家好，我刚加入！",
});

// The same draw for the same seed (mulberry32).
export function dice(seed) {
  let state = seed >>> 0;
  const roll = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  // pick([["a", 3], ["b", 1]]) answers "a" three times out of four.
  const pick = (chances) => {
    let left = roll() * chances.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [value, weight] of chances) {
      left -= weight;
      if (left < 0) return value;
    }
    return chances.at(-1)[0];
  };
  const whole = (from, to) => from + Math.floor(roll() * (to - from + 1));
  return { roll, pick, whole };
}

export const DEVICES = Object.freeze({
  "small phone": { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true },
  phone: { viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true },
  "big phone": { viewport: { width: 430, height: 800 }, hasTouch: true, isMobile: true },
  tablet: { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true },
  desktop: { viewport: { width: 1280, height: 720 } },
});

/**
 * One newcomer. Everything a walk needs to know about them:
 *   language, country, region     what their browser speaks, where they live
 *   names, passwords              what they'd type first, and what they'd fall back to
 *   birth                         { year, month }
 *   looks: "headings" reads what a form is for; "boxes" fills in the first boxes there are
 *   gives: how many times they'd try before they give up
 *   hands: "touch", "mouse", "keyboard" (no pointer) or "screen reader"
 *   pace                          1 is usual, 2 is twice as slow at typing and reading
 *   net: "good", "slow" (3G) or "far" (long waits)
 *   english                       reads English too
 *   from                          the address they arrive at, or "post", "reply", "locked" or "missing" for a post like that
 *   refused                       why they must NOT get an account, or null
 */
export function newcomer(id, given = {}) {
  const language = given.language ?? "en";
  const [country, called, latin] = HOMES[language];
  return {
    id, language, country, region: "Texas", names: [called, latin || called.toLowerCase().replace(/[^a-z0-9]+/g, "_")],
    passwords: ["sunshine7", "sunshine7-sunshine7"], birth: { year: 1998, month: 5 }, looks: "headings", gives: 4,
    device: "phone", hands: DEVICES[given.device ?? "phone"].hasTouch ? "touch" : "mouse", pace: 1, net: "good",
    english: language === "en", from: "/", refused: null, post: POSTS[language] ?? `${called} :)`, ...given,
  };
}

const PASSWORDS = [
  [["sunshine7", "sunshine7-sunshine7"], 5], [["minecraft", "minecraft-is-the-best"], 2], [["Password123!", "Password123!Password"], 2],
  [["correct horse battery", "correct horse battery staple"], 3], [["qwerty", "qwerty-qwerty-9!"], 1], [["a8#kQ2zP!mW4xR7t", "a8#kQ2zP!mW4xR7t"], 3],
];
const SHAPES = [["wish", 5], ["latin", 3], ["dots", 1], ["short", 1]];

/** `count` newcomers. now: the day they come by, for their ages. */
export function crowd(count, seed, now = new Date()) {
  const { roll, pick, whole } = dice(seed);
  const year = now.getUTCFullYear();
  return Array.from({ length: count }, (_, index) => {
    // Every language comes by in turn, English and Spanish more often.
    const language = roll() < 0.25 ? pick([["en", 5], ["es", 2], ["fr", 1], ["pt", 1]]) : LANGUAGES[index % LANGUAGES.length];
    const device = pick([["phone", 45], ["small phone", 15], ["big phone", 15], ["tablet", 5], ["desktop", 20]]);
    const [home, called, latinName] = HOMES[language];
    const country = language === "en" ? pick([["US", 6], ["CA", 2], ["AU", 1], ["IN", 1]]) : home;
    const latin = latinName || called.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const shape = pick(SHAPES);
    const first = { wish: called, latin, dots: latin.replaceAll("_", "."), short: latin.slice(0, 2) }[shape];
    const tooYoung = roll() < 0.12;
    const age = tooYoung ? whole(6, 11) : pick([[whole(15, 19), 5], [whole(20, 40), 4], [whole(41, 85), 1]]);
    return newcomer(`${seed}-${index}`, {
      language, country, region: pick([["Texas", 1], ["California", 1], ["New York", 1]]), device,
      names: [first, latin], passwords: pick(PASSWORDS), birth: { year: year - age, month: whole(1, 12) },
      looks: pick([["headings", 7], ["boxes", 3]]), gives: pick([[2, 2], [3, 3], [5, 3]]),
      hands: DEVICES[device].hasTouch ? pick([["touch", 14], ["screen reader", 1]]) : pick([["mouse", 7], ["keyboard", 2], ["screen reader", 1]]),
      pace: age > 60 ? 1.8 : pick([[0.8, 2], [1, 5], [1.4, 2]]), net: pick([["good", 7], ["slow", 2], ["far", 1]]),
      english: language === "en" || roll() < 0.4, from: pick([["/", 60], ["post", 20], ["reply", 4], ["locked", 2], ["missing", 2], ["/c/general", 5], ["/c/updates", 2], ["/c/suggestions", 2], ["/rules", 1], ["/top", 1], ["/users", 1]]), refused: tooYoung ? "too young" : null,
    });
  });
}

const ORDINARY = LANGUAGES.map((language) => newcomer(`says-${language}`, { language, english: language === "en" }));
/** The set the forum was built against: one from every language, then people with something of their own. */
export function firstSet(now = new Date()) {
  const [year, month] = [now.getUTCFullYear(), now.getUTCMonth() + 1];
  return [
    ...ORDINARY,
    newcomer("boxes-first", { looks: "boxes" }),
    newcomer("impatient", { looks: "boxes", gives: 2, names: ["cool.kid", "cool_kid"], passwords: ["abc123", "abc123-abc123"], birth: { year: year - 15, month: 1 } }),
    newcomer("grandparent", { birth: { year: year - 78, month: 3 }, pace: 2, device: "tablet", names: ["Granny Rose", "granny_rose"] }),
    newcomer("keyboard-only", { device: "desktop", hands: "keyboard" }),
    newcomer("screen-reader", { device: "phone", hands: "screen reader" }),
    newcomer("screen-reader-es", { language: "es", device: "desktop", hands: "screen reader", english: false }),
    newcomer("slow-3g", { net: "slow", device: "small phone" }),
    newcomer("far-away", { net: "far", language: "sw", english: true }),
    newcomer("from-a-post", { from: "post", device: "phone" }),
    newcomer("from-a-board", { from: "/c/game-dev", device: "desktop" }),
    ...["reply", "locked", "missing", "/c/no-such-board", "/c/updates", "/c/polls", "/c/general", "/c/suggestions", "/c/showcase", "/rules", "/top", "/users", "/users/wempo_owner"]
      .map((from) => newcomer(`from-${from.replaceAll("/", "")}`, { from })),
    newcomer("from-a-post-small", { from: "post", device: "small phone" }),
    newcomer("from-a-post-desktop", { from: "post", device: "desktop" }),
    newcomer("from-a-post-slowly", { from: "post", net: "slow" }),
    newcomer("from-a-board-small", { from: "/c/general", device: "small phone" }),
    newcomer("name-taken", { exact: true, names: ["wempo_owner", "wempo_fan"] }),
    newcomer("just-13", { birth: { year: year - 14, month: 1 } }),
    newcomer("too-young-us", { birth: { year: year - 10, month: 6 }, refused: "too young" }),
    newcomer("too-young-mx", { language: "es", birth: { year: year - 9, month: 2 }, refused: "too young" }),
    newcomer("too-young-kr", { language: "ko", birth: { year: year - 13, month: Math.max(1, month - 1) }, refused: "too young" }),
    newcomer("too-young-ar", { language: "ar", birth: { year: year - 11, month: 9 }, refused: "too young" }),
    newcomer("closed-country", { country: "GB", refused: "closed country" }),
    newcomer("closed-country-boxes", { country: "GB", looks: "boxes", names: ["tea.time", "tea_time"], refused: "closed country" }),
    newcomer("banned-network", { refused: "banned network" }),
    newcomer("banned-network-fr", { language: "fr", refused: "banned network" }),
  ];
}
