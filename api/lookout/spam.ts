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

// Spam rules: what the links look like, who is posting them, repeated text and
// well-known scam wording (en es pt fr de ru pl id tr).
import { finding, maskMiddle, matches, overlaps, phrases, snippet, type Finding, type Post } from "./text.ts";

const SHORTENER = /^(?:https?:\/\/)?(?:www\.)?(?:bit\.ly|tinyurl\.com|goo\.gl|t\.co|is\.gd|cutt\.ly|rb\.gy|shorturl\.at|ow\.ly|buff\.ly|tiny\.cc|rebrand\.ly)\//i;
const INVITE = /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite|t\.me|chat\.whatsapp\.com|wa\.me)\//i;

const CATEGORIES: readonly (readonly [rule: string, base: number, re: RegExp])[] = [
  ["crypto", 0.45, phrases([
    "crypto (?:giveaway|signals|investment|investing|trading platform)", "claim (?:your )?(?:free )?air ?drop", "airdrop is live",
    "double your (?:bitcoin|btc|eth|crypto|money)", "guaranteed (?:daily )?(?:profits?|returns)", "seed phrase",
    "senales de cripto", "gana bitcoin", "ganhe bitcoin", "криптосигналы", "раздача криптовалюты",
  ])],
  ["contact-me", 0.35, phrases([
    "(?:dm|pm) me (?:for|to get|to earn)", "(?:contact|message|text|hit) me (?:up )?on (?:telegram|whats ?app|signal)",
    "(?:telegram|whats ?app) me", "escribeme (?:al|por) (?:whatsapp|telegram)", "(?:me )?chama no (?:whats|zap|telegram)",
    "contactez[- ]moi sur (?:whatsapp|telegram)", "schreib mir (?:auf|bei|uber) (?:whatsapp|telegram)",
    "пиши(?:те)? (?:мне )?в (?:телеграм|тг|личку|лс|whatsapp|ватсап)", "napisz do mnie na (?:telegramie|whatsappie)",
    "hubungi (?:saya )?(?:di |via )?(?:wa|whatsapp|telegram)", "(?:whatsapp|telegram)'?t?dan (?:yazin|ulasin)",
  ])],
  ["casino", 0.45, phrases([
    "online casino", "casino bonus", "free spins", "betting tips", "sports betting bonus", "casino en ligne",
    "cassino online", "casino online", "kasyno online", "онлайн[- ]казино", "фриспины", "slot gacor", "judi online",
    "bahis siteleri", "deneme bonusu",
  ])],
  ["loan", 0.45, phrases([
    "(?:instant|urgent|quick) loan", "loan offer", "prestamo (?:rapido|urgente)", "emprestimo (?:rapido|urgente|facil)",
    "pret (?:rapide|entre particuliers)", "kredit ohne schufa", "pozyczka (?:bez bik|od reki)",
    "займ (?:без отказа|на карту)", "pinjaman (?:online|cepat)", "aninda kredi",
  ])],
  ["seo", 0.45, phrases([
    "seo services?", "buy backlinks", "rank(?: your (?:web)?site)? (?:#?1|first) on google", "guest post(?:ing)? services?",
    "buy (?:followers|subscribers|views)", "comprar seguidores", "накрутка подписчиков",
  ])],
  ["giveaway", 0.45, phrases([
    "you(?:'ve| have) (?:won|been selected)", "claim your (?:free )?(?:prize|reward|gift)", "free iphone",
    "(?:has ganado|reclama tu premio)", "(?:voce ganhou|resgate seu premio)", "vous avez gagne",
    "du hast gewonnen", "вы выиграли", "wygrales (?:nagrode|iphone)", "anda memenangkan", "odulunuzu alin",
  ])],
  ["free-currency", 0.45, phrases([
    "free (?:robux|v[- ]?bucks|nitro|skins|gems|uc|diamonds)", "(?:robux|v[- ]?bucks|nitro) (?:generator|for free|giveaway)",
    "(?:robux|pavos|nitro) gratis", "gratis (?:robux|v[- ]?bucks|nitro|diamond)", "(?:robux|v[- ]?bucks|nitro) (?:gratuits?|kostenlos|za darmo)",
    "бесплатные (?:робуксы|вбаксы)", "бесплатный нитро", "darmowe (?:robuxy|v[- ]?dolce|nitro)", "bedava (?:robux|v[- ]?bucks|nitro)",
    "(?:robux|diamond) gratisan",
  ])],
];

function domainOf(link: string): string {
  return link.replace(/^https?:\/\//i, "").split(/[/?#]/)[0] ?? "";
}

function links(post: Post, out: Finding[]): void {
  const fresh = post.isNewAuthor;
  if (fresh && post.linkCount >= 3) out.push(finding("spam", "link-heavy-new-account", 0.75, `${post.linkCount} links`));
  else if (post.linkCount >= 8) out.push(finding("spam", "link-heavy", 0.4, `${post.linkCount} links`));
  for (const link of post.links) {
    if (SHORTENER.test(link)) out.push(finding("spam", "url-shortener", fresh ? 0.65 : 0.35, domainOf(link)));
    else if (fresh && INVITE.test(link)) out.push(finding("spam", "invite-new-account", 0.65, `${domainOf(link)}/***`));
  }
}

function wording(post: Post, out: Finding[]): void {
  const hasLink = post.links.length > 0;
  const hits: { rule: string; base: number; text: string; index: number }[] = [];
  for (const [rule, base, re] of CATEGORIES) {
    const m = matches(re, post.folded).next().value;
    if (m) hits.push({ rule, base, text: m[0], index: m.index });
  }
  for (const hit of hits) {
    let score = hit.base + (hasLink ? 0.25 : 0) + (post.isNewAuthor ? 0.15 : 0) + (hits.length > 1 ? 0.1 : 0);
    if (overlaps(post.quotes, hit.index, hit.index + hit.text.length)) score *= 0.6;
    out.push(finding("spam", `phrase-${hit.rule}`, Math.min(score, 0.95), snippet(hit.text)));
  }
}

const CHAR_RUN = /([^\s\-=_*#~.`|+])\1{29,}/u;
const WORD_RUN_LENGTH = 15;

/** The first word written `WORD_RUN_LENGTH` times in a row, if any. */
function repeatedWord(text: string): string | undefined {
  let last = "";
  let count = 0;
  for (const word of text.split(/\s+/)) {
    count = word === last ? count + 1 : 1;
    last = word;
    if (count === WORD_RUN_LENGTH && word.length >= 2) return word;
  }
  return undefined;
}

function repetition(post: Post, out: Finding[]): void {
  const run = CHAR_RUN.exec(post.raw);
  if (run) out.push(finding("spam", "repeated-characters", 0.3, `${run[0].slice(0, 8)}…`));
  const word = repeatedWord(post.folded);
  if (word) out.push(finding("spam", "repeated-word", 0.4, maskMiddle(word, 8, 0)));
  const seen = new Map<string, number>();
  for (const line of post.folded.split("\n")) {
    const key = line.trim();
    if (key.length < 8 || key.startsWith("|")) continue;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 5) out.push(finding("spam", "repeated-lines", 0.55, snippet(key)));
  }
}

function shouting(post: Post, out: Finding[]): void {
  if (post.links.length === 0) return;
  const prose = post.raw.replace(/https?:\/\/[^\s]+/gi, "");
  const upper = prose.match(/\p{Lu}/gu)?.length ?? 0;
  const lower = prose.match(/\p{Ll}/gu)?.length ?? 0;
  if (upper + lower >= 20 && upper / (upper + lower) > 0.7) {
    out.push(finding("spam", "shouting-with-link", post.isNewAuthor ? 0.6 : 0.35, snippet(prose.trim())));
  }
}

export function spam(post: Post): Finding[] {
  const out: Finding[] = [];
  links(post, out);
  wording(post, out);
  repetition(post, out);
  shouting(post, out);
  return out;
}
