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

// Nonsense, everywhere it can go in: every field of every action, every
// address with an odd question behind it, and the small readers that take
// text from strangers. Nothing may crash (a 500) and nothing may leak.
// The seed is fixed, so a failure comes back the same.
import assert from "node:assert/strict";
import test from "node:test";
import * as fc from "fast-check";
import { HttpError } from "../../api/core/errors.js";
import { readJson } from "../../api/core/http.js";
import { maskSpoilers, maskedExcerpt } from "../../api/core/spoilers.js";
import { base32Encode, normalizeTotpAlgorithm, totpAt, verifyTotpCode } from "../../api/core/totp.js";
import { scopeProfileCss } from "../../api/profile-css.js";
import { pageAt } from "../../public/js/shared/routes.js";
import { addresses, queryNames } from "./inventory.js";
import { attempt, somebodyAllowed } from "./prover.js";
import { RECIPES } from "./recipes.js";
import { VIEWERS, browserHeaders, trying } from "./world.js";

const SEED = 522;
const RUNS = Object.freeze({ seed: SEED, numRuns: 300 });

const ODD_TEXT = ["", " ", "constructor", "__proto__", "null", "-1", "1e999", "9".repeat(30), "0x10", "\u0000", " \u0000b", "a\u0000b", "\uD800", "%", "%E0%A4%A", "../..", "' OR 1=1 --", "x".repeat(5000)];
const ODD_VALUES = [...ODD_TEXT, null, true, false, 0, -1, 1.5, 1e308, 2 ** 53, [], [[]], [null], ["x", 1, {}], {}, { id: 1 }, { length: 5 }, { toString: 1 }];

/** Takes turns through a list, so every value gets used and every run is the same. */
function turns(list) {
  let next = SEED;
  return () => list[(next += 7) % list.length];
}

test("no field of any action crashes on nonsense", async (t) => {
  const odd = turns(ODD_VALUES);
  const crashed = [];
  let tried = 0;
  const ask = async (action, what, spoil) => {
    const { status, text } = await attempt(action, ...somebodyAllowed(action), { spoil });
    tried += 1;
    if (status === 500) crashed.push(`${action} with ${what}: ${text.slice(0, 120)}`);
  };
  for (const action of Object.keys(RECIPES).filter(somebodyAllowed)) {
    let fields = null;
    await ask(action, "nothing changed", (body) => {
      if (body && Object.getPrototypeOf(body) === Object.prototype) fields = Object.keys(body);
      return body;
    });
    if (!fields) continue;
    for (const field of fields) {
      for (let n = 0; n < 4; n += 1) {
        const value = odd();
        await ask(action, `${field} = ${String(JSON.stringify(value)).slice(0, 40)}`, (body) => ({ ...body, [field]: value }));
      }
    }
    await ask(action, "a list instead", () => [1]);
    await ask(action, "nothing in it", () => ({}));
  }
  t.diagnostic(`${tried} requests`);
  assert.equal(crashed.length, 0, `\n${crashed.join("\n")}`);
});

test("no address crashes on an odd question behind it", async (t) => {
  const odd = turns(ODD_TEXT);
  const names = queryNames();
  assert.ok(names.length > 20, "the search for names found hardly any, so it's broken");
  const paths = addresses();
  const crashed = [];
  const viewer = turns(VIEWERS);
  for (const path of paths) {
    for (let n = 0; n < 2; n += 1) {
      const question = new URLSearchParams(names.map((name) => [name, odd()]));
      const by = viewer();
      const { status, text } = await trying(() => ({ method: "GET", path: `${path}?${question}`, headers: browserHeaders(by) }));
      if (status === 500) crashed.push(`GET ${path} as ${by}: ${text.slice(0, 120)}`);
    }
  }
  t.diagnostic(`${paths.length} addresses, ${names.length} names`);
  assert.equal(crashed.length, 0, `\n${crashed.join("\n")}`);
});

test("a JSON body is a plain object, or a 400, 413 or 415", async () => {
  const bytes = fc.oneof(
    fc.jsonValue().map((value) => new TextEncoder().encode(JSON.stringify(value))),
    fc.uint8Array({ maxLength: 512 }),
    fc.constantFrom("", "{", "[]", "null", "{}garbage", "\uFEFF{}", "x".repeat(2_000_000)).map((text) => new TextEncoder().encode(text)),
  );
  const type = fc.oneof({ arbitrary: fc.constant("application/json"), weight: 4 }, fc.constantFrom("text/plain", "application/jsonx", "APPLICATION/JSON; charset=utf-8"));
  await fc.assert(fc.asyncProperty(bytes, type, fc.option(fc.nat(), { nil: undefined }), async (body, contentType, declared) => {
    const headers = { "Content-Type": contentType, ...(declared === undefined ? {} : { "Content-Length": String(declared) }) };
    try {
      const value = await readJson(new Request("https://forum.test/", { method: "POST", headers, body }));
      assert.ok(value && typeof value === "object" && !Array.isArray(value));
    } catch (error) {
      assert.ok(error instanceof HttpError && [400, 413, 415].includes(error.status), String(error));
    }
  }), RUNS);
});

test("every address belongs to a page, whatever it says", () => {
  const path = fc.oneof(
    fc.string({ unit: "binary" }), fc.constantFrom("/users/%", "/users/%FF", "/c/constructor", "/c/__proto__", "/admin/../setup"),
    fc.tuple(fc.constantFrom("/", "/users/", "/posts/", "/c/", "/admin/", "//"), fc.string({ unit: fc.constantFrom("%", "E", "0", "/", "a", "-", "é", "\uD800") })).map((parts) => parts.join("")),
  );
  fc.assert(fc.property(path, fc.string().map((text) => "?" + text), (pathname, search) => {
    assert.equal(typeof pageAt(pathname, search).name, "string");
  }), RUNS);
});

test("two-factor codes: junk is a no, and the right code is always a yes", async () => {
  const secret = base32Encode(new Uint8Array(20).fill(7));
  const code = fc.oneof(fc.anything(), fc.stringMatching(/^\d{1,8}$/), fc.constantFrom(" 123456", "123456\n", "١٢٣٤٥٦", "12345\u0000"));
  await fc.assert(fc.asyncProperty(code, fc.oneof(fc.integer(), fc.constant(Number.NaN)), fc.anything(), async (guess, time, algorithm) => {
    const verdict = await verifyTotpCode(secret, guess, time, algorithm);
    assert.equal(typeof verdict, "boolean");
    if (typeof guess !== "string" || !/^\d{6}$/.test(guess)) assert.equal(verdict, false);
    assert.equal(normalizeTotpAlgorithm(algorithm), algorithm === "SHA256" ? "SHA256" : "SHA1");
  }), RUNS);
  const key = fc.uint8Array({ minLength: 1, maxLength: 40 });
  await fc.assert(fc.asyncProperty(key, fc.integer({ min: 0, max: 4e9 }), fc.constantFrom("SHA1", "SHA256"), async (bytes, time, algorithm) => {
    const text = base32Encode(bytes);
    assert.equal(await verifyTotpCode(text, await totpAt(text, time, 6, algorithm), time, algorithm), true);
  }), { ...RUNS, numRuns: 60 });
});

test("an excerpt never shows what's in a spoiler, and never cuts a character in two", () => {
  const plain = fc.string({ unit: fc.constantFrom("a", "b", " ", "1", ".", "\n"), maxLength: 80 });
  const secret = fc.string({ unit: fc.integer({ min: 0x4e00, max: 0x9dff }).map((n) => String.fromCharCode(n)), minLength: 1, maxLength: 40 });
  fc.assert(fc.property(plain, secret, plain, fc.integer({ min: 1, max: 200 }), (before, hidden, after, max) => {
    const excerpt = maskedExcerpt(`${before} ||${hidden}|| ${after}`, max);
    for (const letter of hidden) assert.ok(!excerpt.includes(letter));
  }), RUNS);
  const messy = fc.string({ unit: fc.constantFrom("|", "a", " ", "\n", "`", "\uD83D", "\uDE00", "*"), maxLength: 400 });
  fc.assert(fc.property(messy, fc.integer({ min: 1, max: 500 }), (text, max) => {
    const [excerpt, masked] = [maskedExcerpt(text, max), maskSpoilers(text)];
    if (masked.length <= max) return assert.equal(excerpt, masked);
    assert.ok(excerpt.length <= max + 1 && excerpt.endsWith("…") && masked.startsWith(excerpt.slice(0, -1)));
    return assert.doesNotMatch(excerpt, /[\uD800-\uDBFF]…$/);
  }), RUNS);
});

test("a member's own styles never get out of their box or load something", () => {
  const part = fc.constantFrom("a", "{", "}", "@import", "@media", "url(", ")", "\"", "'", "\\", "/*", "*/", ";", ":", "https://evil.test", "color", "red", ",", "body", "</style>", "<!--", "\n", "(", "\\75rl(", "position", "fixed");
  fc.assert(fc.property(fc.array(part, { maxLength: 40 }).map((parts) => parts.join("")), (text) => {
    assert.doesNotMatch(scopeProfileCss(text), /<\/style|@import|url\(/i, text);
  }), { ...RUNS, numRuns: 1500 });
});
