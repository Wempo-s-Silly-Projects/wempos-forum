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
// Finds what people don't want to post by accident: email addresses, phone
// numbers and keys or passwords. It's for a warning, so it would rather miss
// an odd one than cry wolf over every log line. The text came out of a picture,
// so a stray space around the @ is fine.

const EMAIL = /[\p{L}\p{N}._%+-]{1,64} ?@ ?(?:[\p{L}\p{N}-]{1,63}\.){1,5}\p{L}{2,24}(?![\p{L}\p{N}])/gu;

// ---- phone numbers

// Pieces of digits with the marks people put between them.
const DIGIT_RUN = /(?<![\p{L}\p{N}.:/_-])\+?\(?\p{Nd}{1,5}\)?(?:[ .()\u00A0-]{1,2}\p{Nd}{1,5}\)?){1,6}(?![\p{L}\p{N}:/_]|[.-]\p{N})/gu;
const PHONE_WORD = /(?:tel|phone|mobile|cell|whatsapp|call|sms|móvil|teléfono|telefon|téléphone|тел|телефон|τηλ|هاتف|טלפון|फ़ोन|फोन|ফোন|தொலைபேசி|โทร|电话|電話|전화)[\p{L}\p{M}]*\.?\s*[:：]?\s*$/iu;
const NORTH_AMERICA = /^\(?\d{3}\)?[ .-]{1,2}\d{3}[ .-]\d{4}$/;

// Digits of any writing system as 0-9: each set of ten starts at a multiple of
// ten from its first digit, and \p{Nd} has no other kind.
const plain = (text) => text.replace(/\p{Nd}/gu, (digit) => {
  let zero = digit.codePointAt(0);
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && digit.codePointAt(0) - zero < 9) zero -= 1;
  return String(digit.codePointAt(0) - zero);
});

function isPhone(run, before) {
  const text = plain(run);
  const digits = text.replace(/\D/g, "").length;
  if (digits < 7 || digits > 15) return false;
  if (text.startsWith("+")) return digits >= 8;
  return NORTH_AMERICA.test(text) || PHONE_WORD.test(before);
}

// ---- keys and passwords

const KEY_SHAPES = [
  // GitHub, GitLab, Slack, Stripe, OpenAI and friends, Google, Amazon, npm, Discord webhooks.
  /\b(?:gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|[srp]k[-_](?:live|test|proj|ant)[-_]|sk-|npm_|hf_)[A-Za-z0-9_-]{16,}/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  // A product key.
  /\b(?:[A-Z0-9]{5}-){4}[A-Z0-9]{5}\b/g,
];
// "password: hunter2". What follows has to look made up: a digit or a mark in it.
const NAMED = /(?:pass(?:word|wort|phrase|code)?|passwd|pwd|contraseña|clave|senha|mot de passe|пароль|κωδικός|كلمة المرور|סיסמה|पासवर्ड|পাসওয়ার্ড|கடவுச்சொல்|รหัสผ่าน|密码|密碼|パスワード|비밀번호|secret|token|api[ _-]?key|access[ _-]?key|private[ _-]?key)["']?\s*[:=：]\s*["']?([^\s"'<>]{6,})/giu;
const LOOKS_MADE_UP = /^(?=.*\p{L})(?=.*[\p{Nd}!#$%&+=?^~])[^*•]+$/u;

/** [{ kind: "email" | "phone" | "key", text }], each thing once, in the order it's written. */
export function privateWords(value) {
  const text = String(value ?? "");
  const hits = [
    ...KEY_SHAPES.flatMap((shape) => [...text.matchAll(shape)].map((m) => ({ kind: "key", at: m.index, text: m[0] }))),
    ...[...text.matchAll(NAMED)].filter((m) => LOOKS_MADE_UP.test(m[1])).map((m) => ({ kind: "key", at: m.index + m[0].lastIndexOf(m[1]), text: m[1] })),
    ...[...text.matchAll(EMAIL)].map((m) => ({ kind: "email", at: m.index, text: m[0] })),
    ...[...text.matchAll(DIGIT_RUN)].filter((m) => isPhone(m[0], text.slice(Math.max(0, m.index - 24), m.index))).map((m) => ({ kind: "phone", at: m.index, text: m[0] })),
  ].sort((a, b) => a.at - b.at || b.text.length - a.text.length);
  const kept = [];
  let end = -1;
  for (const { kind, at, text: part } of hits) {
    if (at < end) continue;
    end = at + part.length;
    if (!kept.some((one) => one.text === part)) kept.push({ kind, text: part });
  }
  return kept;
}
