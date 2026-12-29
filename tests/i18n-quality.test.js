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

// The translation checker (scripts/i18n-check.js) and its stale gate.
// 1. The real locale files pass with zero errors: nothing stale, no broken
//    placeholder, tag or plural. Changed some English? See the message.
// 2. Errors planted in a throwaway copy of the files are all caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkAll, checkLocale, resetToEnglish, syncNew } from "../scripts/i18n-check.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REAL = { localesDir: join(ROOT, "public", "locales"), i18nDir: join(ROOT, "i18n") };
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const write = (file, table) => writeFileSync(file, JSON.stringify(table, null, 2) + "\n");

test("every locale passes the checker: no stale strings, no broken placeholders, tags or plurals", () => {
  const problems = checkAll(REAL).flatMap((result) => result.issues.filter((issue) => issue.severity === "error"));
  const sample = problems.slice(0, 15).map((issue) => `${issue.locale} ${issue.key}: ${issue.check} (${issue.detail})`);
  assert.equal(problems.length, 0, `${problems.length} translation errors, e.g.\n${sample.join("\n")}\n`
    + "If you changed English text in en.json, every translation of it is now stale. Either re-translate it and run\n"
    + "`pnpm i18n:check --accept <locale> <key>`, or reset it to the new English everywhere with `pnpm i18n:check --reset <key>`.\n"
    + "New keys need `pnpm i18n:check --sync-new`. See docs/translating.md.");
});

// Quoted anywhere, so also a key that's picked by a condition or handed on.
test("every text the pages name is in en.json", () => {
  const english = Object.keys(read(join(REAL.localesDir, "en.json")));
  const sections = new Set(english.map((key) => key.split(".")[0]));
  const known = (name) => english.some((key) => key === name || key.startsWith(name + "_") || key.startsWith(name + "."));
  const scripts = join(ROOT, "public", "js");
  const files = readdirSync(scripts, { recursive: true }).filter((file) => file.endsWith(".js") && !file.startsWith("vendor"));
  const missing = files.flatMap((file) => [...readFileSync(join(scripts, file), "utf8").matchAll(/(["'`])([a-z][\w-]*(?:\.[\w-]+)+)\1/gi)]
    .map(([, , name]) => name)
    .filter((name) => sections.has(name.split(".")[0]) && !known(name))
    .map((name) => `${file}: ${name}`));
  assert.deepEqual(missing, []);
});

// A deterministic generator, so a failure names the same planted key every run.
function* numbers(seed) {
  let state = seed;
  for (;;) { state = (state * 1103515245 + 12345) % 2 ** 31; yield state; }
}

function withCopy(fn) {
  const dir = mkdtempSync(join(tmpdir(), "i18n-plant-"));
  try {
    cpSync(REAL.localesDir, join(dir, "locales"), { recursive: true });
    cpSync(REAL.i18nDir, join(dir, "i18n"), { recursive: true });
    fn({ localesDir: join(dir, "locales"), i18nDir: join(dir, "i18n") });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("planted errors in a copy of the locale files are all caught", () => {
  withCopy((paths) => {
    const enFile = join(paths.localesDir, "en.json");
    const en = read(enFile);
    const keys = Object.keys(en);
    const rand = numbers(20261226);
    const pick = (items) => items[(rand.next().value) % items.length];
    const withPlaceholder = keys.filter((key) => /\{\w+\}/.test(en[key] ?? ""));
    const withTag = keys.filter((key) => /<[a-z]+[^>]*>/i.test(en[key] ?? ""));
    const longText = keys.filter((key) => (en[key] ?? "").length > 40 && !/[{}<]/.test(en[key] ?? ""));
    const plurals = keys.filter((key) => key.endsWith(".one") && (en[`${key.slice(0, -4)}.other`] ?? "").includes("{count}"));
    const brandKeys = keys.filter((key) => (en[key] ?? "").includes("Wempo's Forum"));
    const plants = [];
    const tables = new Map();
    const table = (code) => {
      if (!tables.has(code)) tables.set(code, read(join(paths.localesDir, `${code}.json`)));
      return tables.get(code);
    };
    const latin = ["fr", "de", "es", "pt", "it", "nl", "pl", "tr", "vi", "id"];
    const nonLatin = ["ru", "ja", "ar", "hi", "th", "ko", "el", "he", "uk", "zh-Hans"];
    const all = [...latin, ...nonLatin];
    const used = new Set();
    const fresh = (codes, pool) => {
      for (;;) {
        const pair = [pick(codes), pick(pool)];
        const base = pair[1].replace(/\.(one|other)$/, "");
        if (!used.has(`${pair[0]} ${base}`)) { used.add(`${pair[0]} ${base}`); return pair; }
      }
    };
    const plant = (code, key, value, checks, what) => {
      if (value === null) delete table(code)[key];
      else table(code)[key] = value;
      plants.push({ locale: code, key, checks, what });
    };
    for (let round = 0; round < 6; round += 1) {
      let [code, key] = fresh(all, withPlaceholder);
      plant(code, key, (table(code)[key] ?? "").replace(/\{(\w+)\}/, "{$1x}"), ["placeholder"], "renamed placeholder");
      [code, key] = fresh(all, withPlaceholder);
      plant(code, key, (table(code)[key] ?? "").replace(/\{\w+\}/, ""), ["placeholder", "empty"], "dropped placeholder"); // "{siteName}" alone leaves nothing
      [code, key] = fresh(all, withPlaceholder);
      plant(code, key, (table(code)[key] ?? "").replace(/\{(\w+)\}/, "{$1"), ["placeholder"], "broken brace");
      if (withTag.length) {
        [code, key] = fresh(all, withTag);
        const text = table(code)[key] ?? "";
        const tag = /<\/?[a-z]+[^>]*>/i.exec(text)?.[0] ?? "";
        const at = text.indexOf(tag);
        plant(code, key, text.slice(0, at) + text.slice(at + tag.length), ["html-tag"], "lost tag");
      }
      [code, key] = fresh(["fr", "pt", "ru", "uk", "hr"], plurals);
      plant(code, key, (table(code)[key] ?? "").replace(/\{count\}\s*/, ""), ["plural", "placeholder"], ".one without {count}");
      [code, key] = fresh(["de", "fr", "es", "ru", "pl"], plurals.filter((item) => en[item] !== en[`${item.slice(0, -4)}.other`]));
      plant(code, `${key.slice(0, -4)}.other`, table(code)[key] ?? "", ["plural"], ".other copied from .one");
      [code, key] = fresh(latin, longText);
      plant(code, key, "Это совсем не тот язык, который нужен здесь.", ["script"], "Cyrillic text in a Latin-script locale");
      [code, key] = fresh(nonLatin, longText);
      plant(code, key, code === "ru" ? "これは間違った言語の文字列です。" : "Ceci est une phrase dans la mauvaise langue, oups.", ["script"], "text from another language");
      [code, key] = fresh(all, keys);
      plant(code, key, `\u202E${table(code)[key] ?? ""}`, ["bidi-control"], "right-to-left override");
      [code, key] = fresh(all, longText);
      plant(code, key, (table(code)[key] ?? "").slice(0, 3), ["length"], "truncated");
      if (brandKeys.length) {
        [code, key] = fresh(all, brandKeys);
        plant(code, key, (table(code)[key] ?? "").replaceAll("Wempo's Forum", "le forum"), ["brand"], "brand name translated");
      }
      [code, key] = fresh(all, keys);
      plant(code, key, null, ["missing-key"], "missing key");
    }
    // Tab names an admin has to type: translated, the setting stops working.
    plant("de", "siteSettings.desc.topMenu", "die Tabs über dem Feed, getrennt mit |. neueste, neu, lesezeichen und meine gehen hier.", ["literal"], "typed-in name translated");
    for (const [code, values] of tables) write(join(paths.localesDir, `${code}.json`), values);
    // English rewritten after translation: every locale's copy goes stale.
    const staleKey = pick(longText.filter((key) => !plants.some((item) => item.key === key)));
    en[staleKey] = `${en[staleKey]} (now with a new meaning)`;
    write(enFile, en);

    const results = new Map(checkAll(paths).map((result) => [result.locale, result]));
    const missed = plants.filter((item) => !results.get(item.locale)?.issues
      .some((issue) => issue.key === item.key && item.checks.includes(issue.check)));
    assert.deepEqual(missed.map((item) => `${item.locale} ${item.key}: ${item.what}`), []);
    for (const [code, result] of results) {
      if (code === "sr-Latn") continue;
      assert.ok(result.issues.some((issue) => issue.key === staleKey && issue.check === "stale"), `${code} ${staleKey} not marked stale`);
    }
    assert.ok(plants.length >= 60, `only ${plants.length} plants`);
  });
});

test("--reset puts the new English everywhere and clears the stale mark; --sync-new records new keys", () => {
  withCopy((paths) => {
    const enFile = join(paths.localesDir, "en.json");
    const en = read(enFile);
    const key = Object.keys(en)[0];
    en[key] = "nope, go back";
    en["test.brandNew"] = "a brand new string";
    write(enFile, en);
    const before = checkLocale("fr", en, paths).issues;
    assert.ok(before.some((issue) => issue.key === key && issue.check === "stale"));
    assert.ok(before.some((issue) => issue.key === "test.brandNew" && issue.check === "missing-key"));
    const frFile = join(paths.localesDir, "fr.json");
    write(frFile, { ...read(frFile), "test.brandNew": "une toute nouvelle chaîne" });
    syncNew(paths);
    resetToEnglish(paths, [key]);
    const after = checkLocale("fr", read(enFile), paths).issues;
    assert.equal(read(frFile)[key], "nope, go back");
    assert.ok(!after.some((issue) => issue.key === key && issue.severity === "error"));
    assert.ok(!after.some((issue) => issue.key === "test.brandNew" && issue.check === "unrecorded"));
  });
});
