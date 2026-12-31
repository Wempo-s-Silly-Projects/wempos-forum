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
import assert from "node:assert/strict";
import { test } from "node:test";
import { privateWords } from "../public/js/shared/private-words.js";

const kinds = (text) => privateWords(text).map(({ kind }) => kind);
const found = (text) => privateWords(text).map(({ text: part }) => part);

test("email addresses", () => {
  assert.deepEqual(found("write to bob.smith+forum@example.co.uk, thanks"), ["bob.smith+forum@example.co.uk"]);
  assert.deepEqual(kinds("почта: иван@пример.рф"), ["email"]);
  // A reader can see a gap around the @ that isn't there.
  assert.deepEqual(found("bob @ example.com"), ["bob @ example.com"]);
  assert.deepEqual(kinds("ask @bob or @alice about it"), []);
  assert.deepEqual(kinds("npm error left-pad@1.3.0 missing"), []);
  assert.deepEqual(kinds("node_modules/@scope/thing@2.0.1/index.js"), []);
});

test("phone numbers", () => {
  for (const number of ["+1 (212) 555-0142", "+44 20 7946 0958", "(212) 555-0142", "212-555-0142", "212 555 0142", "+34 612 34 56 78", "+٩٦٦ ٥٥ ١٢٣ ٤٥٦٧", "+91 98765 43210"]) {
    assert.deepEqual(privateWords(`call ${number} now`), [{ kind: "phone", text: number }], number);
  }
  assert.deepEqual(kinds("tel: 020 7946 0958"), ["phone"]);
  assert.deepEqual(kinds("Телефон: 8 912 345 67 89"), ["phone"]);
});

test("numbers in logs aren't phone numbers", () => {
  for (const line of [
    "2026-12-31 16:22:11.137105 [W:onnxruntime]", "at Object.openSync (node:fs:601:3)", "192.168.100.200:8080", "build 20261231.1", "0x7ffd5e8b",
    "1234567890", "score 1 250 000", "PID 48213 exited with code 137", "10.0.19045.3803", "error 0xc000007b", "1920 x 1080", "31/12/2026 10:15", "-123 -456 -7890",
  ]) assert.deepEqual(privateWords(line), [], line);
});

test("keys", () => {
  // Put together here, so no scanner takes them for real ones.
  const made = (...parts) => parts.join("");
  for (const key of [
    made("gh", "p_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"), made("AK", "IA", "ABCDEFGHIJKLMNOP"), made("s", "k-", "proj-abcDEF123456ghiJKL789"),
    made("ey", "JhbGciOiJIUzI1NiJ9", ".eyJzdWIiOiIxMjM0In0", ".c2lnbmF0dXJlLWhlcmU"), "9X4KD-2MQ7R-VB3TJ-8WPCY-6HGNF",
  ]) assert.deepEqual(privateWords(`export X ${key}`), [{ kind: "key", text: key }], key);
  assert.deepEqual(kinds("password: hunter2!"), ["key"]);
  assert.deepEqual(kinds("API_KEY=9f8e7d6c5b4a"), ["key"]);
  assert.deepEqual(kinds("-----BEGIN PRIVATE KEY-----"), ["key"]);
  assert.deepEqual(kinds("Wi-Fi-Passwort: Sommer2026"), ["key"]);
});

test("ordinary words aren't keys", () => {
  for (const line of [
    "Password: ********", "password: required", "Enter your password", "Forgot password?", "token expired", "commit 26b8a1b3c4d5e6f708192a3b4c5d6e7f80912a3b",
    "550e8400-e29b-41d4-a716-446655440000", "Invalid API key: missing", "press any key: enter", "C:\\Windows\\System32\\drivers\\etc\\hosts", "java.lang.NullPointerException",
  ]) assert.deepEqual(privateWords(line), [], line);
});

test("each thing once, in order", () => {
  assert.deepEqual(privateWords("a@example.com b@example.com a@example.com").map(({ text }) => text), ["a@example.com", "b@example.com"]);
  assert.deepEqual(privateWords(""), []);
  assert.deepEqual(privateWords(null), []);
});
