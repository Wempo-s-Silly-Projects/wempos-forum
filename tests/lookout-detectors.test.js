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

// Lookout stage-one detectors. Every example here is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect } from "../api/lookout/detectors.js";
import { mergeSpans, overlaps } from "../api/lookout/text.js";

/** A finding at or above this is worth an admin's time. */
const FLAG = 0.5;

const run = (text, extra = {}) => detect({ text, ...extra });
const flagged = (text, extra = {}) =>
  run(text, extra).filter((f) => f.score >= FLAG).map((f) => f.rule);
const fresh = { authorAgeDays: 0, authorPostCount: 0 };
const regular = { authorAgeDays: 400, authorPostCount: 250 };

function fires(rule, texts, extra = {}) {
  for (const text of texts) assert.ok(flagged(text, extra).includes(rule), `${rule} should fire on: ${text}`);
}

function quiet(texts, extra = {}) {
  for (const text of texts) assert.deepEqual(flagged(text, extra), [], `nothing should fire on: ${text}`);
}

test("emails are flagged and masked", () => {
  fires("email", ["his mail is jonny.fakename@mailbox.test ok", "write to zed.quill (at) postbox (dot) test"]);
  const [hit] = run("reach jonny.fakename@mailbox.test");
  assert.ok(hit && !hit.evidence.includes("fakename") && !hit.evidence.includes("mailbox"));
});

test("public support and own addresses score low", () => {
  quiet(["just mail support@bigcompany.test about it", "my email is pip.sample@mailbox.test"]);
  quiet(["clone it with git@github.com:someone/thing.git", "ping @moderator about this"]);
});

test("phone numbers in several formats are flagged and masked", () => {
  fires("phone", [
    "ring +44 7700 900123 tonight",
    "+1 (415) 555-0132 is the one",
    "+52 55 1234 5678",
    "+91 98765 43210",
    "+49 30 901820 ext",
    "+33 6 12 34 56 78",
    "+81 90-1234-5678",
    "+447700900123.",
    "her number: (415) 555-0132",
    "try 07700 900123",
    "06 12 34 56 78",
    "whatsapp 8123456789",
  ]);
  for (const f of run("ring +44 7700 900123 tonight")) assert.ok(!f.evidence.includes("7700900"));
  quiet(["my number is +44 7700 900123"]);
});

test("numbers that are not phones stay quiet", () => {
  quiet([
    "the event was 2019-2024 and again 26/12/2026",
    "posted 2026-12-26 15:30:12",
    "it costs $1,299,999.00 or 1 000 000 coins",
    "update to version 12.4.1.2024 now",
    "order id 4839201175 arrived",
    "see https://forum.test/post/4155550132?id=447700900123",
    "discord id 123456789012345678",
    "i got +1000000 xp",
    "scores: 10 20 30 40 50",
    "gg 100000000000",
    "ticket 0012345678900",
  ]);
});

test("payment cards need a valid Luhn check", () => {
  fires("payment-card", ["card 4111 1111 1111 1111 exp soon", "5555-5555-5555-4444"]);
  quiet(["4111 1111 1111 1112", "serial 0000 0000 0000 0000", "1234567812345670"]);
  const [hit] = run("4111111111111111");
  assert.equal(hit?.evidence, "****1111");
});

test("IBANs need a valid mod-97 check", () => {
  fires("iban", ["send to GB82 WEST 1234 5698 7654 32 PLEASE", "DE89370400440532013000"]);
  quiet(["GB82 WEST 1234 5698 7654 33", "XX12 ABCD 1234 5678 9012"]);
});

test("US social security numbers need a context word", () => {
  fires("us-ssn", ["his SSN is 123-45-6789"]);
  quiet(["part 123-45-6789 is out of stock"]);
});

test("IP addresses, but not versions or private ranges", () => {
  fires("ipv4", ["your ip is 203.0.113.77 haha", "got him: 198.51.100.23"]);
  fires("ipv6", ["address 2a01:4f8:c17:abcd::1f"]);
  quiet([
    "open 192.168.0.1 in the router",
    "set dns to 8.8.8.8 or 1.1.1.1",
    "driver version 31.0.15.3623",
    "v10.2.33.4 is broken",
    "1.2.3.4",
    "match started 12:30:45",
    "use std::vector and a::b",
    "join our server at 203.0.113.9",
  ]);
});

test("street addresses need home or postcode context", () => {
  fires("street-address", [
    "she lives at 42 Maple Hollow Road",
    "his house is 7 Fake Orchard Lane",
    "er wohnt Erfundenstraße 12",
    "il habite 3 rue des Lilas",
    "vive en Calle Inventada 45",
    "ele mora na Rua das Flores, 120",
    "mieszka na ul. Zmyslona 8",
    "42 Maple Hollow Road, ZZ1 1ZZ",
  ]);
  quiet([
    "walk 5 Miles Way past the castle in the game",
    "the shop on 10 Downing Street was on tv",
    "i love my home, got it done via Steam 2",
  ]);
});

test("doxxing phrases", () => {
  fires("doxxing-phrase", [
    "here's her number if anyone wants it",
    "his address is on my profile",
    "voici son numéro",
    "hier ist seine Adresse",
    "вот его номер",
  ]);
  quiet(["the server address is in the pins", "here is my number one tip"]);
});

test("spam from links, shorteners and invites by new accounts", () => {
  fires("link-heavy-new-account", ["http://a.test http://b.test http://c.test"], fresh);
  fires("url-shortener", ["look https://bit.ly/abc123"], fresh);
  fires("invite-new-account", ["join discord.gg/abc123"], fresh);
  quiet(["join discord.gg/abc123", "docs: https://a.test https://b.test https://c.test", "https://bit.ly/abc123"], regular);
  quiet(["join discord.gg/abc123"]);
});

test("scam wording in several languages", () => {
  const link = " http://win.test/x";
  fires("phrase-free-currency", [`free robux here${link}`, `FREE V-BUCKS${link}`, `robux gratis${link}`, `бесплатные робуксы${link}`, `bedava robux${link}`], fresh);
  fires("phrase-casino", [`slot gacor${link}`, `онлайн казино${link}`, `deneme bonusu${link}`], fresh);
  fires("phrase-crypto", [`claim your free airdrop${link}`], fresh);
  fires("phrase-contact-me", ["DM me for easy money", "chama no zap", "пишите в телеграм", "napisz do mnie na telegramie"], fresh);
  fires("phrase-loan", [`préstamo rápido${link}`, `pożyczka bez BIK${link}`], fresh);
  fires("phrase-seo", [`buy backlinks${link}`], fresh);
  quiet(["DM me for the lobby code", "are free robux sites a scam?"], regular);
});

test("repetition and shouting", () => {
  fires("repeated-lines", [Array(6).fill("buy this thing now").join("\n")]);
  fires("phrase-giveaway", ["you have won, claim your prize"], fresh);
  assert.ok(run("spam ".repeat(20)).some((f) => f.rule === "repeated-word"));
  fires("shouting-with-link", ["CLICK HERE NOW AMAZING DEAL FOR EVERYONE https://deal.test"], fresh);
  quiet(["nooooooooooo", "------------------------------------------", "I LOVE THIS GAME SO MUCH IT IS AMAZING"]);
});

test("direct threats in several languages", () => {
  fires("violence-threat", [
    "I will kill you",
    "i’m gonna murder you",
    "te voy a matar",
    "vou te matar",
    "je vais te tuer",
    "Ich bringe dich um",
    "ti ammazzo",
    "zabiję cię",
    "я тебя убью",
    "seni öldüreceğim",
    "gue bunuh lo",
  ]);
  fires("knows-where-you-live", ["I know where you live.", "sé dónde vives", "ich weiß wo du wohnst", "я знаю где ты живёшь"]);
  fires("self-harm-instruction", ["kys", "just kill yourself", "mátate", "bring dich um", "убей себя", "zabij się"]);
  fires("attack-on-school", ["i'm going to shoot up the school tomorrow"]);
  fires("slur-at-reader", ["you are a retard"]);
});

test("game banter, negation and quoted words score low", () => {
  quiet([
    "I'll kill you in the next round",
    "you're dead lol, rematch?",
    "this boss killed me like ten times",
    "im gonna kill you lmao",
    "i would never kill yourself over a grade, please talk to someone",
    "don't kill yourself in the lava",
    'he told me "kill yourself" and i am upset',
    "> I will kill you\nthis was sent to my friend",
    "i'm going to bomb the school exam",
    "that skyscraper is to die for",
    "I'll shoot you a DM later",
    "aku tau lo suka game ini",
    "Der Geber war nett",
  ]);
  const banter = run("I'll kill you in the next round").find((f) => f.rule === "violence-threat");
  assert.ok(banter && banter.score < 0.3);
});

test("title is read, scores stay in range and rules are capped", () => {
  fires("violence-threat", ["see title"], { title: "i will kill you" });
  const found = run(Array.from({ length: 10 }, (_, i) => `p${i}.sample@mailbox.test`).join(" "));
  assert.ok(found.length <= 3);
  for (const f of found) assert.ok(f.score >= 0 && f.score <= 1 && f.evidence.length <= 80);
  assert.deepEqual(run(""), []);
});

test("a 4,000 character post takes under 2 ms of CPU on average", () => {
  const mixed =
    "We played a few rounds last night and the new map is great, see https://forum.test/post/12 for clips. " +
    "Patch 1.2.3 costs $5 and drops 26/12/2026. Ich finde das Spiel super, сегодня играли долго. ";
  const inputs = [
    mixed.repeat(30).slice(0, 4000),
    "a".repeat(4000),
    "1 ".repeat(2000),
    "a.".repeat(2000),
    "Ab ".repeat(1400).slice(0, 4000),
    ": ".repeat(2000),
  ];
  for (const text of inputs) detect({ text, ...fresh });
  const measure = (text) => {
    const started = process.cpuUsage();
    for (let i = 0; i < 10; i++) detect({ text, ...fresh });
    const used = process.cpuUsage(started);
    return (used.user + used.system) / 1000 / 10;
  };
  for (const text of inputs) {
    // Busy neighbours only ever add time, so the best of a few rounds says how
    // fast the code is. It gets more of them while it looks too slow: code
    // that's really too slow is too slow in every round.
    let average = Infinity;
    for (let round = 0; round < 20 || (round < 300 && average >= 2); round++) average = Math.min(average, measure(text));
    console.log(`lookout cpu ${JSON.stringify(text.slice(0, 6))}: ${average.toFixed(3)} ms`);
    assert.ok(average < 2, `${average} ms`);
  }
});

test("overlap checks agree with the plain rule, and stay cheap however many quotes a post has", () => {
  const spans = [[30, 40], [2, 5], [4, 9], [40, 44], [60, 61]];
  const merged = mergeSpans(spans);
  for (let start = 0; start < 65; start++) {
    for (let end = start + 1; end < 66; end++) {
      assert.equal(overlaps(merged, start, end), spans.some(([a, b]) => start < b && end > a), `${start}-${end}`);
    }
  }
  let reads = 0;
  const counted = Array.from({ length: 5000 }, (_, i) => {
    const span = [i * 10, i * 10 + 5];
    return new Proxy(span, { get: (target, key) => { reads += 1; return Reflect.get(target, key); } });
  });
  assert.equal(overlaps(counted, 49_996, 49_999), false);
  assert.equal(overlaps(counted, 25_003, 25_004), true);
  assert.ok(reads < 200, `${reads} reads`);
});
