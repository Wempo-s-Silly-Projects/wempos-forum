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

// Threats of violence and "go hurt yourself" messages, plus a tiny set of slurs
// aimed straight at the reader. Precision over recall: the AI stage covers the
// rest. Game talk and quoted words score low instead of being dropped.
import { finding, matches, overlaps, phrases, snippet, type Finding, type FindingKind, type Post } from "./text.ts";

type Rule = {
  kind: FindingKind;
  rule: string;
  score: number;
  /** How much of the score survives next to game talk or "lol". */
  banter: number;
  re: RegExp;
};

const I_WILL = "(?:i(?:'ll| will|'m going to| am going to|'m gonna| am gonna|m gonna| gonna|ma|'ma)|imma)";

const RULES: readonly Rule[] = [
  { kind: "threat", rule: "violence-threat", score: 0.85, banter: 0.3, re: phrases([
    `${I_WILL} (?:fucking |actually )?(?:kill|murder|stab|shoot|strangle|behead) (?:you|u|ya|your (?:family|mom|mum|dad))(?! (?:a |an |some |the |my )?(?:message|msg|dm|pm|text|email|link|invite|friend request))`,
    "te voy a matar", "voy a matarte", "te matare",
    "(?:eu )?vou te matar", "vou matar voce",
    "je vais te (?:tuer|buter|crever)",
    "ich (?:bringe?|werde) dich (?:um|umbringen|toten)", "ich tote dich",
    "ti (?:ammazzo|uccido)",
    "ik (?:ga je vermoorden|vermoord je|maak je (?:dood|af))",
    "zabije (?:cie|ciebie)",
    "(?:я )?тебя (?:убью|зарежу)", "убью тебя",
    "seni (?:oldurecegim|gebertecegim)",
    "(?:aku|gue|gw) (?:akan |bakal )?bunuh (?:kamu|lo|lu|kau)", "(?:aku akan membunuhmu|kubunuh (?:kau|kamu))",
  ]) },
  { kind: "threat", rule: "violence-threat-third-person", score: 0.55, banter: 0.3, re: phrases([
    `${I_WILL} (?:fucking |actually )?(?:kill|murder|stab|shoot) (?:him|her|them)`,
    "lo voy a matar", "voy a matarl[oa]", "je vais (?:le|la) tuer", "vou matar el[ea]",
  ]) },
  { kind: "threat", rule: "knows-where-you-live", score: 0.8, banter: 0.6, re: phrases([
    "i know where (?:you|u|ya) (?:live|sleep|go to school)", "se donde vives", "(?:eu )?sei onde (?:voce mora|tu moras)",
    "je sais ou (?:tu habites|t'habites)", "ich wei(?:ss|ß),? wo du wohnst", "so dove (?:abiti|vivi)",
    "ik weet waar je woont", "wiem,? gdzie mieszkasz", "(?:я )?знаю,? где ты живешь",
    "(?:evini|nerede oturdugunu|nerede yasadigini) biliyorum", "(?:aku|gue|gw) (?:tahu|tau) (?:di ?mana (?:kamu|lo|lu) tinggal|rumah(?:mu| kamu| lo| lu))",
  ]) },
  { kind: "threat", rule: "self-harm-instruction", score: 0.9, banter: 0.75, re: phrases([
    "kys", "kill (?:yourself|urself|ur ?self|yourselves)", "(?:go )?hang yourself", "you should (?:just )?(?:die|end it)",
    "matate", "suicidate", "se mate", "vai se matar", "va te (?:suicider|pendre)", "suicide[- ]toi", "tue[- ]toi",
    "bring dich um", "ammazzati", "ucciditi", "pleeg zelfmoord", "maak jezelf dood", "zabij sie", "powies sie",
    "убей себя", "убеися", "пойди убеися", "kendini (?:oldur|as)", "bunuh diri (?:aja|saja|sana)",
  ]) },
  { kind: "threat", rule: "wishes-death", score: 0.6, banter: 0.5, re: phrases([
    "go die", "i hope (?:you|u) die", "ojala te mueras", "espero que (?:voce|tu) morra", "j'espere que tu vas (?:crever|mourir)",
    "hoffentlich stirbst du", "сдохни", "чтоб ты сдох(?:ла)?", "zdechnij", "geber (?:lan|artik)", "mati aja (?:lo|lu|kamu)",
  ]) },
  { kind: "threat", rule: "attack-on-school", score: 0.9, banter: 0.55, re: phrases([
    "(?:shoot(?:ing)? up|bomb|blow(?:ing)? up) (?:the|my|our|your|this) (?:school|class)(?! (?:exam|test|quiz|project|presentation))",
    "(?:bring|bringing) a (?:gun|bomb) to (?:school|class)",
    "voy a (?:disparar|poner una bomba) en (?:la|mi) escuela", "vou atirar na (?:minha )?escola",
    "ich (?:sprenge die schule|laufe amok)", "взорву (?:эту )?школу",
  ]) },
  { kind: "abuse", rule: "slur-at-reader", score: 0.85, banter: 0.8, re: phrases([
    "(?:you(?:'re| are)?|u|ur) (?:a )?(?:fucking |stupid |dumb )?(?:nigger|faggot|retard|tranny)",
  ]) },
];

const BANTER = phrases([
  "lol", "lmao", "haha(?:ha)*", "xd", "jk", "jaja(?:ja)*", "kkk+", "mdr", "ptdr", "(?:а?ха){2,}х?", "wkwk(?:wk)*",
  "rounds?", "games?", "match", "boss", "level", "lobby", "1v1", "respawn", "pvp", "duel", "minecraft", "fortnite",
  "roblox", "valorant", "partie", "runde", "spiel", "partida", "partita", "раунд[еау]?", "игре", "катке", "oyun(?:da)?",
]);
const NEGATED = /(?:\bnot|\bnever|n't|\bdont|\bno|\bnie|\bnicht|\bne|\bjamais|\bnunca|\bjangan|\bне)\s(?:\p{L}+\s){0,2}$/u;
const REPORTED = /(?:\b(?:he|she|they|someone|somebody|people) (?:said|says|told|wrote|sent|keeps? (?:saying|telling))\b|\b(?:told|sent|called) me\b|\bme (?:dijo|disse)\b|\bm'a dit\b|\bmir gesagt\b)[^.\n]{0,30}$/;

const WINDOW = 90;

export function threats(post: Post): Finding[] {
  const out: Finding[] = [];
  const text = post.folded;
  for (const { kind, rule, score, banter, re } of RULES) {
    for (const m of matches(re, text)) {
      const end = m.index + m[0].length;
      const before = text.slice(Math.max(0, m.index - 60), m.index);
      if (NEGATED.test(before)) continue;
      const around = text.slice(Math.max(0, m.index - WINDOW), end + WINDOW);
      let value = score;
      if (!matches(BANTER, around).next().done) value *= banter;
      if (overlaps(post.quotes, m.index, end) || REPORTED.test(before)) value *= 0.4;
      out.push(finding(kind, rule, value, snippet(m[0])));
    }
  }
  return out;
}
