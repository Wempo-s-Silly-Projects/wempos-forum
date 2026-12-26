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

// Personal-information rules: emails, phones, cards, IBANs, US SSNs, IP
// addresses, street addresses and "here is where they live" phrasing.
import { finding, maskMiddle, matches, mergeSpans, overlaps, phrases, snippet, type Finding, type Post } from "./text.ts";

type Span = readonly [number, number];

const EMAIL = /(?<![\w.%+-])([\w.%+-]{1,64})@((?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24})(?![a-z0-9-])/gi;
const EMAIL_SPELLED =
  /(?<![\w.%+-])([\w.%+-]{1,64}) ?[[({] ?at ?[\])}] ?([a-z0-9-]{1,63})(?: ?[[({] ?dot ?[\])}] ?|\.)([a-z]{2,24})(?![a-z])/gi;
const SPELLED_AT = /[[({] ?at ?[\])}]/i;
const ROLE_MAILBOX = /^(?:support|info|help|contact|press|abuse|admin|sales|hello|team|privacy|security|legal|no-?reply)$/i;
const OWN = /(?:\bmy|\bmein(?:e)?|\bmi|\bmon|\bmeu|\bmoja?|\bмой)\s[\p{L}\s-]{0,20}$|(?:reach|contact|email|text|call) me\b[^.\n]{0,20}$/iu;

function isOwn(raw: string, start: number): boolean {
  return OWN.test(raw.slice(Math.max(0, start - 40), start));
}

function emails(post: Post, out: Finding[]): void {
  // Cheap pre-checks: most posts have neither an "@" nor a spelled-out "(at)".
  const patterns = [...(post.raw.includes("@") ? [EMAIL] : []), ...(SPELLED_AT.test(post.raw) ? [EMAIL_SPELLED] : [])];
  for (const re of patterns) {
    for (const m of post.raw.matchAll(re)) {
      const [whole, user = "", domain = "", tld] = m;
      if (user === "git") continue;
      const host = tld ? `${domain}.${tld}` : domain;
      const shown = `${user.slice(0, 2)}***@${host.slice(0, 2)}***${host.slice(host.lastIndexOf("."))}`;
      if (ROLE_MAILBOX.test(user)) out.push(finding("personal_info", "email-role", 0.2, shown));
      else if (isOwn(post.raw, m.index)) out.push(finding("personal_info", "email-own", 0.4, shown));
      else out.push(finding("personal_info", "email", whole.includes("@") ? 0.75 : 0.7, shown));
    }
  }
}

// ---- payment cards and bank accounts ----

const CARD = /(?<![\w.+-])\d(?:[ -]?\d){12,18}(?![\w-]|\.\d)/g;
const CARD_PREFIX = /^(?:4|5[1-5]|2[2-7]|3[0-8]|6(?:011|5|2))/;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) d = d > 4 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

function cards(post: Post, out: Finding[], used: Span[]): void {
  for (const m of post.raw.matchAll(CARD)) {
    const digits = m[0].replace(/[ -]/g, "");
    const end = m.index + m[0].length;
    if (!CARD_PREFIX.test(digits) || /^(\d)\1+$/.test(digits) || !luhn(digits)) continue;
    if (overlaps(post.linkSpans, m.index, end)) continue;
    used.push([m.index, end]);
    out.push(finding("personal_info", "payment-card", 0.95, `****${digits.slice(-4)}`));
  }
}

const IBAN = /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}/g;
const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AT: 20, BE: 16, BG: 22, BR: 29, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18,
  FR: 27, GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MT: 31,
  NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SA: 24, SE: 24, SI: 19, SK: 24, TR: 26, UA: 29,
};

function mod97(iban: string): boolean {
  let rest = 0;
  for (const c of iban.slice(4) + iban.slice(0, 4)) {
    const v = parseInt(c, 36);
    rest = (rest * (v > 9 ? 100 : 10) + v) % 97;
  }
  return rest === 1;
}

function ibans(post: Post, out: Finding[], used: Span[]): void {
  for (const m of post.raw.matchAll(IBAN)) {
    const length = IBAN_LENGTHS[m[0].slice(0, 2)];
    const compact = m[0].replace(/ /g, "").slice(0, length);
    if (length === undefined || compact.length !== length || !mod97(compact)) continue;
    used.push([m.index, m.index + m[0].length]);
    out.push(finding("personal_info", "iban", 0.9, maskMiddle(compact, 2, 4)));
  }
}

// ---- US social security numbers ----

const SSN = /(?<![\w.-])(?!000|666|9)\d{3}([- ]?)(?!00)\d{2}\1(?!0000)\d{4}(?![\w-]|\.\d)/g;
const SSN_CONTEXT = /\bssn\b|social security|social insurance|seguro social|seguridad social/i;

function ssns(post: Post, out: Finding[], used: Span[]): void {
  if (!SSN_CONTEXT.test(post.raw)) return;
  for (const m of post.raw.matchAll(SSN)) {
    used.push([m.index, m.index + m[0].length]);
    out.push(finding("personal_info", "us-ssn", 0.9, `***-**-${m[0].slice(-4)}`));
  }
}

// ---- IP addresses ----

const IPV4 = /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w-]|\.\d)/g;
const IPV4_HARMLESS = /^(?:0\.|10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|255\.|8\.8\.|1\.1\.1\.1$|1\.0\.0\.1$|9\.9\.9\.9$)/;
const VERSION_BEFORE = /(?:\bv|\bver(?:sion)?|\brelease|\bbuild|\bupdate|\bpatch|\bfirmware|\bdriver)[ .:=]{0,3}$/i;
const IPV6 = /(?<![\w:.])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?![\w:])/gi;

function isPublicIpv6(s: string): boolean {
  const groups = s.split(":");
  const filled = groups.filter((g) => g !== "").length;
  const compressed = s.includes("::");
  if (compressed ? s.indexOf("::") !== s.lastIndexOf("::") || filled < 3 : groups.length !== 8 || filled !== 8) return false;
  return /\d/.test(s) && !/^(?:fe80|f[cd][0-9a-f]{2}|2001:0?db8):/i.test(s);
}

function ips(post: Post, out: Finding[], used: Span[]): void {
  for (const m of post.raw.matchAll(IPV4)) {
    const before = post.raw.slice(Math.max(0, m.index - 30), m.index);
    if (IPV4_HARMLESS.test(m[0]) || VERSION_BEFORE.test(before)) continue;
    const named = /\bip\b/i.test(before);
    if (!named && m[0].split(".").every((part) => part.length === 1)) continue;
    used.push([m.index, m.index + m[0].length]);
    const server = /server|play\.|join/i.test(before);
    const [a, b] = m[0].split(".");
    out.push(finding("personal_info", "ipv4", server ? 0.3 : named ? 0.75 : 0.55, `${a}.${b}.x.x`));
  }
  for (const m of post.raw.matchAll(IPV6)) {
    if (!isPublicIpv6(m[0])) continue;
    used.push([m.index, m.index + m[0].length]);
    out.push(finding("personal_info", "ipv6", 0.6, `${m[0].split(":").slice(0, 2).join(":")}:…`));
  }
}

// ---- phone numbers ----

const PHONE = /(?<![\w+#=/.,:$€£¥-])(?:\+ ?|00)?\(?\d(?:[ .()/-]{0,2}\d){6,16}(?![\w=/]|[.,:-]\d)/g;
const NATIONAL: readonly RegExp[] = [
  /^\(?[2-9]\d{2}\)?[ .-]?[2-9]\d{2}[.-]\d{4}$/, // North America: (415) 555-0132
  /^\([2-9]\d{2}\) ?[2-9]\d{2} \d{4}$/,
  /^07\d{3} ?\d{3} ?\d{3}$/, // UK mobile
  /^0[1-9](?:([ .])\d{2})(?:\1\d{2}){3}$/, // France
  /^0(?:15|16|17)\d{1,2}[ /-]\d{6,8}$/, // Germany mobile
];
const PHONE_WORDS =
  /(?<![\p{L}])(?:phone|cell|mobile|number|call|text|sms|whats ?app|tel|tlf|telefono|teléfono|telefone|téléphone|portable|numéro|numero|número|nummer|handy|telefon|numer|номер|телефон|звони|nomor|nomer|hubungi|wa|numara|zadzwoń|appelle|llama|liga)(?![\p{L}])/iu;
const DATE_LIKE = /^(?:\d{4}([-./ ])\d{1,2}\1\d{1,2}|\d{1,2}([-./])\d{1,2}\2(?:19|20)\d{2})(?!\d)|^(?:19|20)\d\d ?[-/] ?(?:19|20)\d\d$/;
const MONEY_AFTER = /^ ?(?:[$€£¥]|usd|eur|gbp|zł|руб|points?|coins?|xp|views|subs)/i;

function phoneScore(raw: string, text: string, start: number): number {
  const digits = text.replace(/\D/g, "");
  // A bare "00…" run is more often a zero-padded ID than a phone number.
  const international = text.startsWith("+") || /^00[1-9]\d{0,2}[ .()/-]/.test(text);
  if (digits.length < 7 || digits.length > 15 || DATE_LIKE.test(text) || /^(\d)\1+$/.test(digits)) return 0;
  if (international) {
    const grouped = /\d[ .()/-]+\d/.test(text);
    return digits.length >= (grouped ? 9 : 10) && !/^(?:\+ ?|00)0/.test(text) ? 0.75 : 0;
  }
  if (NATIONAL.some((re) => re.test(text))) return 0.65;
  return PHONE_WORDS.test(raw.slice(Math.max(0, start - 40), start)) ? 0.6 : 0;
}

function phones(post: Post, out: Finding[], used: readonly Span[]): void {
  const taken = mergeSpans([...used, ...post.linkSpans]);
  for (const m of post.raw.matchAll(PHONE)) {
    const end = m.index + m[0].length;
    if (overlaps(taken, m.index, end)) continue;
    if (MONEY_AFTER.test(post.raw.slice(end, end + 8))) continue;
    const score = phoneScore(post.raw, m[0], m.index);
    if (score === 0) continue;
    const shown = maskMiddle(m[0].replace(/[^\d+]/g, ""), 3, 2);
    if (isOwn(post.raw, m.index)) out.push(finding("personal_info", "phone-own", score - 0.3, shown));
    else out.push(finding("personal_info", "phone", score, shown));
  }
  for (const link of post.links) {
    const m = /wa\.me\/\+?(\d{8,15})/i.exec(link);
    if (m?.[1]) out.push(finding("personal_info", "phone-link", 0.55, maskMiddle(m[1], 2, 2)));
  }
}

// ---- street addresses and doxxing phrases ----

const NAME = "\\p{Lu}[\\p{L}'’.-]{0,30}";
const LINK_WORDS = "(?:(?:de|del|da|do|dos|das|di|du|des|la|le|las|los|della|degli) |l'|d')?";
const STREETS: readonly RegExp[] = [
  // English: 42 Maple Hollow Road
  `\\d(?<![\\p{L}\\p{N}]\\d)\\d{0,4}[a-z]? (?:${NAME} ){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Court|Ct|Boulevard|Blvd|Way|Close|Crescent|Terrace|Place)(?![\\p{L}])`,
  // French: 12 bis rue des Lilas
  `\\d(?<![\\p{L}\\p{N}]\\d)\\d{0,3}(?: bis| ter)?,? (?:[Rr]ue|[Aa]venue|[Bb]oulevard|[Cc]hemin|[Ii]mpasse|[Aa]llée) ${LINK_WORDS}${NAME}`,
  // Spanish, Portuguese, Italian, Polish: the number follows the name
  `(?:[Cc]alle|[Aa]venida|[Cc]arrera|[Pp]aseo|[Rr]ua|[Tt]ravessa|Via|[Vv]iale|[Pp]iazza|[Cc]orso|[Uu]l\\.|[Uu]lica|[Aa]leja|[Oo]siedle) ${LINK_WORDS}(?:${NAME},? ){1,3}(?:n[º°o.]{0,2} ?)?\\d{1,5}`,
  // German and Dutch: Lindenstraße 7, Kerkstraat 12
  `\\p{Lu}[\\p{L}-]{0,30}(?:straße|strasse|weg|gasse|platz|allee|straat|laan|plein|gracht|[ -](?:Straße|Strasse|Weg|Allee)) \\d{1,4}[a-z]?(?![\\p{L}\\p{N}])`,
].map((source) => new RegExp(source, "gu"));

const HOME_WORDS = phrases([
  "liv(?:es?|ing) (?:at|on|in)", "address", "house", "home", "dox+(?:ed|ing)?", "adresse", "wohnt", "habite", "chez",
  "vive", "direccion", "casa", "mora", "endereco", "abita", "indirizzo", "mieszka", "adres", "woont",
]);
const POSTCODE = /(?<![\w-])(?:[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}|(?:[A-Z]{2} |\d{2}-)\d{3,5}|\d{5}(?= \p{Lu}))(?![\w-])/u;

function addresses(post: Post, out: Finding[]): void {
  if (!/\d/.test(post.raw)) return;
  let context: boolean | undefined;
  for (const re of STREETS) {
    for (const m of matches(re, post.raw)) {
      context ??= !matches(HOME_WORDS, post.folded).next().done || POSTCODE.test(post.raw);
      if (!context) return;
      const word = /\p{L}{2,}/u.exec(m[0])?.[0] ?? "";
      out.push(finding("personal_info", "street-address", 0.75, `** ${word.slice(0, 2)}*** …`));
    }
  }
}

const DOXXING = phrases([
  "(?:his|her|their) (?:home |real )?(?:address|phone number) is",
  "(?:he|she) lives (?:at|on) \\d{1,5}",
  "here(?:'s| is) (?:his|her|their) (?:phone |home |real )?(?:number|address)",
  "(?:drop|leak|post)(?:ping|ing)? (?:his|her|their) (?:address|number|dox)",
  "su direccion es", "aqui (?:esta|tienen) su (?:numero|direccion)",
  "son adresse (?:est|c'est)", "voici son (?:numero|adresse)",
  "(?:seine|ihre) adresse ist", "hier ist (?:seine|ihre) (?:nummer|adresse)",
  "o (?:endereco|numero) del[ea] e", "aqui (?:esta|ta) o (?:numero|endereco) del[ea]",
  "(?:il|lei) abita in via", "ecco il suo (?:numero|indirizzo)",
  "(?:jego|jej) adres to", "(?:его|ее) адрес", "вот (?:его|ее) номер",
  "onun (?:adresi|numarasi) (?:bu|su)", "(?:ini )?alamat rumahnya (?:di|ada)", "ini nomor (?:dia|hpnya)",
]);

function doxxing(post: Post, out: Finding[]): void {
  for (const m of matches(DOXXING, post.folded)) out.push(finding("personal_info", "doxxing-phrase", 0.6, snippet(m[0])));
}

export function personalInfo(post: Post): Finding[] {
  const out: Finding[] = [];
  const used: Span[] = [];
  emails(post, out);
  cards(post, out, used);
  ibans(post, out, used);
  ssns(post, out, used);
  ips(post, out, used);
  phones(post, out, used);
  addresses(post, out);
  doxxing(post, out);
  return out;
}
