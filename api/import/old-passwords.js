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

// Checks a typed password against the hash an old forum stored, inside the free
// plan's 10 ms of CPU per request.
//
// Quick hashes are done in one call. bcrypt, phpass and long PBKDF2 take
// 3 to 1,000 ms, so each call does a slice and hands back `sealed`: where it
// got to, encrypted. The browser only carries it to the next request. It never
// works a hash out for us, because many old databases have leaked and a leaked
// hash must not be enough to get in.
//
// `sealed` opens only for the same stored hash, salt, name and typed password,
// and only for two minutes from the first call. Sending an old one again
// repeats work whose answer the sender would get anyway.
//
// argon2 (phpBB 3.3, some vBulletin 5) can't be done here: it fills 64 MB or
// more on purpose, a Worker has 128 MB for all its requests at once, and that
// memory can't travel between requests. Letting the browser fill it would mean
// trusting its answer. Those members get `needsLink`: a sign-in link by email.
//
// For the caller: count the call without `sealed` as a sign-in attempt, not the
// last one, or someone could guess for free by never finishing.
//
// How each forum hashes, read 2026-12-31:
// - phpBB: https://github.com/phpbb/phpbb/tree/3.3.x/phpBB/phpbb/passwords
// - SMF: https://github.com/SimpleMachines/SMF/blob/release-2.1/Sources/LogInOut.php
// - MyBB: https://github.com/mybb/mybb/blob/feature/inc/functions_user.php
// - vBulletin and Invision: https://github.com/mybb/merge-system/blob/feature/loginconvert.php
// - Invision's replaced characters: https://xenforo.com/community/threads/116003/
// - vBulletin 5, Invision, WordPress: https://github.com/communiteq/discourse-migratepassword
// - NodeBB: https://github.com/NodeBB/NodeBB/blob/master/src/password.js
// - Discourse: https://github.com/discourse/discourse/blob/main/lib/password_hasher.rb
// - WordPress: https://github.com/WordPress/wordpress-develop/blob/trunk/src/wp-includes/pluggable.php
// - WoltLab: https://github.com/WoltLab/WCF/blob/master/wcfsetup/install/files/lib/util/PasswordUtil.class.php
import { Buffer } from "node:buffer";
import { createHash, createHmac, hash as digest, pbkdf2Sync } from "node:crypto";
import { equalConstantTime } from "../core/crypto.js";
import { isValidPasswordPepper } from "../core/passwords.js";
import { finishBcrypt, keyWords, readState, runBcrypt, startBcrypt, writeState } from "./bcrypt-steps.js";
import { withKnownName } from "./old-password-names.js";
import { runPbkdf2, startPbkdf2 } from "./pbkdf2-steps.js";

// Rounds in one call: about 3 ms each in workerd on a 2.3 GHz Xeon. Cloudflare's
// own machines take up to twice as long, and the rest of the request needs some.
const BCRYPT_ROUNDS = 40;
const PHPASS_ROUNDS = 1200; // phpBB 3.0's 2,048 are two calls
const PBKDF2_ROUNDS = 5000;
const NATIVE_PBKDF2_ROUNDS = 10_000; // Web Crypto's speed, in one go
const COLD_SHARE = 0.2; // a new isolate runs our loops slowly until V8 has compiled them

// The most work we take on; anything above gets a link instead.
const MAX_BCRYPT_COST = 13;
const MAX_PHPASS_LOG2 = 17;
const MAX_PBKDF2_ROUNDS = 1_000_000;
const MAX_PASSWORD = 1000;
const MAX_STORED = 512;

const SEAL_MS = 2 * 60 * 1000;
const SEAL_PREFIX = "opw1.";
const SEAL_LABEL = "wempos-forum old-password v1";
const MAX_SEALED = 8192;
const IV_BYTES = 12;

const encoder = new TextEncoder();
const hashHex = (name, data) => createHash(name).update(data).digest("hex");
const md5 = (data) => hashHex("md5", data);
const sha1 = (data) => hashHex("sha1", data);
const sha256 = (data) => hashHex("sha256", data);
const isHex = (text, length) => text.length === length && /^[0-9a-f]+$/i.test(text);
const unique = (buffers) => [...new Map(buffers.map((bytes) => [bytes.toString("latin1"), bytes])).values()];
const join = (...parts) => Buffer.concat(parts.map((part) => Buffer.from(part)));

// ---- The bytes an old forum saw ----

const oldCharsets = new Map();
function charsetTable(charset) {
  if (!oldCharsets.has(charset)) {
    const chars = [...new TextDecoder(charset).decode(Uint8Array.from({ length: 256 }, (_, i) => i))];
    oldCharsets.set(charset, new Map(chars.map((char, i) => [char, i])));
  }
  return oldCharsets.get(charset);
}

// What a browser posts from a page in an old charset: a character the charset
// doesn't have goes as "&#1234;".
const inCharset = (text, charset) => Buffer.from([...text].flatMap((char) => {
  const byte = charsetTable(charset).get(char);
  return byte === undefined ? [...Buffer.from(`&#${char.codePointAt(0)};`)] : [byte];
}));

/** The text as UTF-8, and as Western and Cyrillic boards of 2005 got it. */
function byteForms(text) {
  const utf8 = Buffer.from(text);
  if (utf8.length === text.length) return [utf8]; // plain ASCII
  return [utf8, inCharset(text, "windows-1252"), inCharset(text, "windows-1251")];
}

const replaceAll = (text, pairs) => pairs.reduce((done, [from, to]) => done.replaceAll(from, to), text);
const HTML = [["&", "&amp;"], ['"', "&quot;"], ["<", "&lt;"], [">", "&gt;"]];
const INVISION = [...HTML, ["\\", "&#092;"], ["!", "&#33;"], ["$", "&#036;"], ["'", "&#39;"]];

function phpTrim(text) {
  let start = 0;
  let end = text.length;
  while (start < end && " \t\n\r\v".includes(text[start])) start += 1;
  while (end > start && " \t\n\r\v".includes(text[end - 1])) end -= 1;
  return text.slice(start, end);
}

// phpBB hashes what its form reader made of the password: trimmed, with HTML
// characters escaped, normalized (request/type_cast_helper.php).
const phpbbText = (password) => replaceAll(phpTrim(password), HTML).normalize("NFC");
// phpBB 2 hashed it raw, with PHP's addslashes on.
const phpbb2Forms = (password) => byteForms(password.replace(/[\\'"]/g, "\\$&"));

// PHP's strtolower only knew A to Z in some versions and every letter in others.
const lowerNames = (name) => [name.toLowerCase(), name.replace(/[A-Z]/g, (letter) => letter.toLowerCase())];
const nameAndPassword = (name, password, make) => lowerNames(name).flatMap((lower) => {
  const names = byteForms(lower);
  const passwords = byteForms(password);
  // A forum has one charset, so the forms pair up; plain ASCII is the same in all.
  const count = Math.max(names.length, passwords.length);
  return Array.from({ length: count }, (_, i) => make(names[i] ?? names[0], passwords[i] ?? passwords[0]));
});

// ---- Quick hashes: every hex digest the stored one may be ----

const saltedTwice = (forms, salt) => forms.map((form) => md5(md5(salt) + md5(form)));

/** WoltLab 3's: "wcf1e" + m(d5) or s(ha1) + salted or not + salt after or
 *  before + hashed first or not (public/js/import-readers/burningboard.js). */
function woltlab3() {
  const kinds = [["m", 32, md5], ["s", 40, sha1]].flatMap(([letter, length, make]) =>
    ["0a0", "0a1", "0b0", "0b1", "1a0", "1a1", "1b0", "1b1"].map((rest) => [letter, length, make, rest]));
  return Object.fromEntries(kinds.map(([letter, length, make, [salted, where, first]]) => [`wcf1e${letter}${salted}${where}${first}`, [length, ({ password, salt }) =>
    byteForms(password).map((form) => {
      if (salted === "0") return make(salt + make(form));
      const word = first === "1" ? make(form) : form;
      return make(salt + make(where === "b" ? join(salt, word) : join(word, salt)));
    })]]));
}

const QUICK = {
  md5: [32, ({ password }) => byteForms(password).map(md5)],
  "phpbb-md5": [32, ({ password }) => [...byteForms(password), ...byteForms(phpbbText(password)), ...phpbb2Forms(password)].map(md5)],
  "mybb-md5": [32, ({ password, salt }) => saltedTwice(byteForms(password), salt)],
  vbulletin: [32, ({ password, salt }) => byteForms(password).map((form) => md5(md5(form) + salt))],
  invision: [32, ({ password, salt }) =>
    saltedTwice([...byteForms(password), ...byteForms(replaceAll(password, INVISION))], salt)],
  "smf-sha1": [40, ({ password, name }) => nameAndPassword(name, password, (user, pass) => sha1(join(user, pass)))],
  // SMF 1.0 and the older YaBB hashes it took over
  "smf-md5": [32, ({ password, name }) => [
    ...byteForms(password).flatMap((form) => [md5(form), md5(md5(form))]),
    ...nameAndPassword(name, password, (user, pass) => createHmac("md5", user).update(pass).digest("hex")),
    ...nameAndPassword(name, password, (user, pass) => md5(join(pass, user))),
  ]],
  // Vanilla's: hashes of the forums that moved to it
  sha1: [40, ({ password }) => byteForms(password).map(sha1)],
  "joomla-md5": [32, ({ password, salt }) => byteForms(password).map((form) => md5(join(form, salt)))],
  "mybb-as-vanilla": [32, ({ password, salt }) => byteForms(password).map((form) => md5(join(md5(salt), form)))],
  "punbb-sha1": [40, ({ password, salt }) => byteForms(password).map((form) => sha1(salt + sha1(form)))],
  "django-md5": [32, ({ password, salt }) => byteForms(password).map((form) => md5(join(salt, form)))],
  "django-sha1": [40, ({ password, salt }) => byteForms(password).map((form) => sha1(join(salt, form)))],
  "wcf-phpfox3": [32, ({ password, salt }) => byteForms(password).map((form) => md5(md5(form) + md5(salt)))],
  "xenforo-md5": [32, ({ password, salt }) => byteForms(password).map((form) => md5(md5(form) + salt))],
  ...woltlab3(),
  "xenforo-sha256": [64, ({ password, salt }) => byteForms(password).map((form) => sha256(sha256(form) + salt))],
  "xenforo-sha1": [40, ({ password, salt }) => byteForms(password).map((form) => sha1(sha1(form) + salt))],
};

function quickCheck([length, digests], row) {
  // vBulletin 5 keeps "hash salt" together in its token column
  const together = row.scheme === "vbulletin" && row.salt === "" && row.hash[32] === " ";
  const { hash, salt } = together ? { hash: row.hash.slice(0, 32), salt: row.hash.slice(33) } : row;
  const stored = hash.startsWith("$CP$") ? hash.slice(4) : hash;
  if (!isHex(stored, length)) return null;
  // No early stop, so the time says nothing about which form was right.
  return digests({ ...row, salt }).filter((hex) => equalConstantTime(hex, stored.toLowerCase())).length > 0;
}

// ---- Slow hashes, as stages that can stop after any round ----
// A stage: { kind, rounds, perCall, start(input), run(body, input, rounds), finish(body) }.
// `body` is all it needs to carry on; `finish` gives text, and a next stage hashes that text.

const BCRYPT_64 = "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const PHPASS_64 = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE_64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const swapAlphabet = (text, from, to) => Array.from(text, (char) => to[from.indexOf(char)]).join("");
const fromBcrypt64 = (text) => Buffer.from(swapAlphabet(text, BCRYPT_64, BASE_64), "base64");
const toBcrypt64 = (bytes) => swapAlphabet(Buffer.from(bytes).toString("base64").replace(/=/g, ""), BASE_64, BCRYPT_64);

/** { stage, expected } of a stored "$2y$10$" + 22 of salt + 31 of hash, or null. */
function bcryptStage(stored) {
  const match = /^\$2([abxy])\$(\d\d)\$([./A-Za-z0-9]{22})([./A-Za-z0-9]{31})$/.exec(stored);
  if (match === null) return null;
  const [, version, costText, saltText, hashText] = match;
  const cost = Number(costText);
  if (cost < 4 || cost > MAX_BCRYPT_COST) return null;
  const salt = fromBcrypt64(saltText).subarray(0, 16);
  // The last character of both parts has spare bits; crypt() always writes them as 0.
  const head = `$2${version}$${costText}$${toBcrypt64(salt)}`;
  const key = (input) => keyWords(input, version === "x");
  return {
    expected: head + toBcrypt64(fromBcrypt64(hashText).subarray(0, 23)),
    stage: {
      kind: "bcrypt",
      rounds: 2 ** cost,
      perCall: BCRYPT_ROUNDS,
      start: (input) => writeState(startBcrypt(key(input), salt)),
      run: (body, input, rounds) => {
        const state = readState(body);
        runBcrypt(state, key(input), salt, rounds);
        return writeState(state);
      },
      finish: (body) => head + toBcrypt64(finishBcrypt(readState(body))),
    },
  };
}

// phpass writes 16 bytes as 22 characters, low bits first.
function toPhpass64(bytes) {
  let text = "";
  for (let i = 0; i < 16; i += 3) {
    const value = bytes[i] | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16);
    for (let j = 0; j < (i === 15 ? 2 : 4); j += 1) text += PHPASS_64[(value >> (6 * j)) & 63];
  }
  return text;
}

/** The stage of phpass settings: one character for the count, eight of salt. */
function phpassStage(settings, longest) {
  if (!/^[./A-Za-z0-9][^\0]{8}$/s.test(settings)) return null;
  const log2 = PHPASS_64.indexOf(settings[0]);
  if (log2 < 7 || log2 > MAX_PHPASS_LOG2) return null;
  const salt = Buffer.from(settings.slice(1));
  return {
    kind: "phpass",
    rounds: 2 ** log2,
    perCall: Math.ceil(PHPASS_ROUNDS / (1 + Math.floor(longest / 1024))),
    start: (input) => digest("md5", join(salt, input), "buffer"),
    run: (body, input, rounds) => {
      const block = join(body, input);
      for (let i = 0; i < rounds; i += 1) block.set(digest("md5", block, "buffer"));
      return block.subarray(0, 16);
    },
    finish: toPhpass64,
  };
}

function pbkdf2Stage(name, rounds, salt) {
  if (rounds < 1 || rounds > MAX_PBKDF2_ROUNDS || salt === "") return null;
  if (rounds <= NATIVE_PBKDF2_ROUNDS) {
    return {
      kind: "pbkdf2-native", rounds: 1, perCall: 1,
      start: () => new Uint8Array(0),
      run: (body, input) => pbkdf2Sync(input, salt, rounds, 32, name),
      finish: (body) => Buffer.from(body).toString("hex"),
    };
  }
  if (name !== "sha256") return null;
  return {
    kind: "pbkdf2",
    rounds: rounds - 1, // `start` is round 1
    perCall: PBKDF2_ROUNDS,
    start: (input) => startPbkdf2(input, Buffer.from(salt)),
    run: runPbkdf2,
    finish: (body) => Buffer.from(body.subarray(32)).toString("hex"),
  };
}

const longestOf = (inputs) => Math.max(...inputs.map((input) => input.length));
const planBcrypt = (inputs, stored, times = 1) => {
  const parsed = bcryptStage(stored);
  return parsed && { inputs, stages: Array(times).fill(parsed.stage), expected: parsed.expected };
};
const planPhpass = (inputs, stored) => {
  const stage = stored.length === 34 && /^\$[HP]\$/.test(stored) ? phpassStage(stored.slice(3, 12), longestOf(inputs)) : null;
  return stage && { inputs, stages: [stage], expected: stored.slice(12) };
};

// Each answers { inputs, stages, expected }, or null for a row we can't check.
// `inputs` are the forms the typed password may have had, tried in turn.
const SLOW = {
  bcrypt: ({ password, hash }) => planBcrypt([Buffer.from(password)], hash),
  "phpbb-bcrypt": ({ password, hash }) => planBcrypt([Buffer.from(phpbbText(password))], hash),
  "smf-bcrypt": ({ password, hash, name }) => planBcrypt([Buffer.from(name.toLowerCase() + password)], hash),
  "nodebb-bcrypt": ({ password, hash }) => planBcrypt([Buffer.from(hashHex("sha512", password))], hash),
  "vbulletin-bcrypt": ({ password, hash }) => planBcrypt(byteForms(password).slice(0, 2).map((form) => Buffer.from(md5(form))), hash),
  "wordpress-bcrypt": ({ password, hash }) => hash.startsWith("$wp$")
    ? planBcrypt([Buffer.from(createHmac("sha384", "wp-sha384").update(password).digest("base64"))], hash.slice(3)) : null,
  "woltlab-bcrypt": ({ password, hash }) => planBcrypt([Buffer.from(password)], hash, 2),
  phpass: ({ password, hash }) => planPhpass(byteForms(password), hash),
  "phpbb-phpass": ({ password, hash }) => planPhpass([Buffer.from(phpbbText(password))], hash),
  // A phpBB 2 member who never signed in to phpBB 3: phpass over the old md5
  "phpbb2-phpass": ({ password, hash }) =>
    planPhpass(unique(phpbb2Forms(password)).map((form) => Buffer.from(md5(form))), hash.startsWith("$CP$") ? hash.slice(4) : hash),
  // phpBB 3.1's "$H\2y$" + phpass settings + "$10\" + bcrypt salt + "$" + hash:
  // bcrypt over the phpass text of a member who hasn't signed in since
  "phpbb-phpass-bcrypt": ({ password, hash }) => {
    const match = /^\$H\\(2[ay])\$([^$]{9})\$(\d\d)\\([^$]{22})\$([^$]{31})$/s.exec(hash);
    if (match === null) return null;
    const text = phpbbText(password);
    const inputs = [Buffer.from(text), Buffer.from(md5(text))];
    const first = phpassStage(match[2], longestOf(inputs));
    const second = bcryptStage(`$${match[1]}$${match[3]}$${match[4]}${match[5]}`);
    return first && second && { inputs, stages: [first, second.stage], expected: second.expected };
  },
  // Discourse: 64 hex digits, 64,000 rounds; newer rows keep the settings in
  // `password_algorithm`, to be put in front: "$pbkdf2-sha256$i=600000,l=32$" + hash
  pbkdf2: ({ password, hash, salt }) => {
    const match = /^(?:\$pbkdf2-(sha1|sha256|sha512)\$i=(\d{1,8}),l=32\$)?([0-9a-f]{64})$/i.exec(hash);
    if (match === null) return null;
    const stage = pbkdf2Stage((match[1] ?? "sha256").toLowerCase(), Number(match[2] ?? 64_000), salt);
    return stage && { inputs: [Buffer.from(password)], stages: [stage], expected: match[3].toLowerCase() };
  },
};

// ---- The seal ----

async function sealKey({ PASSWORD_PEPPER: pepper }) {
  if (!isValidPasswordPepper(pepper)) throw new Error("PASSWORD_PEPPER is missing, so an old password can't be checked in steps");
  const secret = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(SEAL_LABEL) },
    secret, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

// Never sent: both sides of the trip work it out from the row and the password.
const boundTo = ({ scheme, hash, salt, name, password }) =>
  createHash("sha256").update(JSON.stringify([scheme, hash, salt, name, password])).digest();

async function seal(env, row, { body, ...place }) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const head = encoder.encode(JSON.stringify(place));
  const box = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: boundTo(row) }, await sealKey(env), join([head.length], head, body));
  return SEAL_PREFIX + join(iv, new Uint8Array(box)).toString("base64url");
}

async function unseal(env, row, sealed) {
  if (typeof sealed !== "string" || sealed.length > MAX_SEALED || !sealed.startsWith(SEAL_PREFIX)) return null;
  const key = await sealKey(env);
  try {
    const bytes = Buffer.from(sealed.slice(SEAL_PREFIX.length), "base64url");
    const opened = Buffer.from(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.subarray(0, IV_BYTES), additionalData: boundTo(row) }, key, bytes.subarray(IV_BYTES)));
    const place = JSON.parse(opened.toString("utf8", 1, 1 + opened[0]));
    return Date.now() < place.until ? { ...place, body: opened.subarray(1 + opened[0]) } : null;
  } catch {
    return null; // changed on the way, or made for another member or password
  }
}

// ---- One call's worth of work ----

const compiled = new Set(["pbkdf2-native"]); // the kinds this isolate runs at full speed

const beginStage = (plan, attempt, stage, input) => ({
  attempt, stage, round: 0, input: stage === 0 ? "" : input,
  body: plan.stages[stage].start(stage === 0 ? plan.inputs[attempt] : Buffer.from(input)),
});

/** Works from `place` until this call's share is spent: { ok } or { place }. */
function work(plan, from) {
  let place = from;
  let share = 1;
  for (;;) {
    const stage = plan.stages[place.stage];
    const perCall = stage.perCall * (compiled.has(stage.kind) ? 1 : COLD_SHARE);
    const rounds = Math.min(Math.floor(share * perCall), stage.rounds - place.round);
    if (rounds > 0) {
      const input = place.stage === 0 ? plan.inputs[place.attempt] : Buffer.from(place.input);
      place = { ...place, round: place.round + rounds, body: stage.run(place.body, input, rounds) };
      share -= rounds / perCall;
    }
    if (place.round < stage.rounds) {
      compiled.add(stage.kind);
      return { place };
    }
    const text = stage.finish(place.body);
    if (place.stage + 1 < plan.stages.length) place = beginStage(plan, place.attempt, place.stage + 1, text);
    else if (equalConstantTime(text, plan.expected)) return { ok: true };
    else if (place.attempt + 1 < plan.inputs.length) place = beginStage(plan, place.attempt + 1, 0);
    else return { ok: false };
  }
}

/**
 * Is `password` the one behind this old row? Answers one of
 * - { done: true, ok }
 * - { done: false, sealed }: call again in a new request, with the same row and
 *   password and this `sealed`
 * - { done: true, ok: false, needsLink: true }: a hash nobody can check here
 *   (argon2, too much work, or a broken row), so offer a link by email
 * - { done: true, ok: false, expired: true }: `sealed` is over two minutes old
 *   or isn't for this row and password; start again without it
 * A quick hash has no second call, so any `sealed` for one is `expired` too:
 * a made-up one must never get a password looked at.
 * It never throws on a bad row, only when PASSWORD_PEPPER is missing.
 */
export async function checkOldPassword(stored, password, sealed, env) {
  const { scheme, hash, salt, name } = stored ?? {};
  const text = (value) => (typeof value === "string" ? value : "");
  const row = withKnownName({ scheme: text(scheme), hash: text(hash), salt: text(salt), name: text(name), password });
  const needsLink = { done: true, ok: false, needsLink: true };
  const expired = { done: true, ok: false, expired: true };
  const isNextCall = sealed !== undefined && sealed !== null;
  if (isNextCall && !Object.hasOwn(SLOW, row.scheme)) return expired;
  if ([row.hash, row.salt, row.name].some((value) => value.length > MAX_STORED)) return isNextCall ? expired : needsLink;
  // PHP's bcrypt stops reading at a zero byte, so "a\0b" would pass for "a".
  if (typeof password !== "string" || password === "" || password.length > MAX_PASSWORD || password.includes("\0")) {
    return { done: true, ok: false };
  }
  if (Object.hasOwn(QUICK, row.scheme)) {
    const ok = quickCheck(QUICK[row.scheme], row);
    return ok === null ? needsLink : { done: true, ok };
  }
  const plan = Object.hasOwn(SLOW, row.scheme) ? SLOW[row.scheme](row) : null;
  if (plan === null) return isNextCall ? expired : needsLink;
  const place = isNextCall ? await unseal(env, row, sealed) : { ...beginStage(plan, 0, 0), until: Date.now() + SEAL_MS };
  if (place === null) return expired;
  const { ok, place: next } = work(plan, place);
  return next === undefined ? { done: true, ok } : { done: false, sealed: await seal(env, row, { ...next, until: place.until }) };
}

// ---- Which scheme a stored hash is ----

const BCRYPT_OF = {
  phpbb: "phpbb-bcrypt", smf: "smf-bcrypt", nodebb: "nodebb-bcrypt", vbulletin: "vbulletin-bcrypt", woltlab: "woltlab-bcrypt",
};
const MD5_OF = { phpbb: "phpbb-md5", mybb: "mybb-md5", vbulletin: "vbulletin", invision: "invision", smf: "smf-md5", vanilla: "md5", wordpress: "md5" };
const SHA1_OF = { smf: "smf-sha1", xenforo: "xenforo-sha1" };
const HEX64_OF = { xenforo: "xenforo-sha256", discourse: "pbkdf2" };

/**
 * The scheme name of a stored hash, for engines that keep several kinds in one
 * column, or null when it's none we know. Two things the hash can't tell:
 * - NodeBB rows without `password:shaWrapped` are plain "bcrypt"
 * - phpBB 3.0 rows with `user_pass_convert` = 1 are "phpbb2-phpass"
 */
export function schemeFrom(hash, engine) {
  if (typeof hash !== "string" || hash.length > MAX_STORED) return null;
  const of = (names) => (Object.hasOwn(names, engine) ? names[engine] : null);
  if (/^\$argon2(id|i|d)\$/.test(hash)) return "argon2";
  if (engine === "phpbb" && hash.startsWith("$CP$")) return isHex(hash.slice(4), 32) ? "phpbb-md5" : "phpbb2-phpass";
  if (engine === "phpbb" && /^\$H\\2[ay]\$/.test(hash)) return "phpbb-phpass-bcrypt";
  if (/^\$2[abxy]\$/.test(hash)) return of(BCRYPT_OF) ?? "bcrypt";
  if (hash.startsWith("$wp$2")) return "wordpress-bcrypt";
  if (/^\$[HP]\$/.test(hash)) return engine === "phpbb" ? "phpbb-phpass" : "phpass";
  if (hash.startsWith("$pbkdf2-")) return "pbkdf2";
  if (isHex(hash, 32) || (engine === "vbulletin" && hash[32] === " " && isHex(hash.slice(0, 32), 32))) return of(MD5_OF);
  if (isHex(hash, 40)) return of(SHA1_OF);
  if (isHex(hash, 64)) return of(HEX64_OF);
  return null;
}
