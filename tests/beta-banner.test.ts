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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Beta warning strip (2026-12-17): red with sliding dark-red diagonal stripes,
// painted only on beta.wempos-forum.com, never on production.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { t } from "../public/js/i18n.js";
import { BETA_HOST, isBetaHost, paintBetaBanner } from "../public/js/beta-banner.js";

function docWithBody() {
  const doc = makeFakeDocument();
  const body = doc.createElement("body");
  return { ...doc, body, querySelector: (sel) => body.querySelector(sel) };
}

test("only the beta host counts as beta", () => {
  assert.equal(BETA_HOST, "beta.wempos-forum.com");
  assert.equal(isBetaHost("beta.wempos-forum.com"), true);
  assert.equal(isBetaHost("BETA.wempos-forum.com"), true);
  for (const host of ["wempos-forum.com", "www.wempos-forum.com", "localhost", "beta.wempos-forum.com.evil.test", "", undefined]) {
    assert.equal(isBetaHost(host), false, String(host));
  }
});

test("beta paints one strip at the top of the page, as plain text", () => {
  const doc = docWithBody();
  const first = doc.createElement("header");
  doc.body.append(first);
  const bar = paintBetaBanner(doc, "beta.wempos-forum.com");
  assert.ok(bar);
  assert.equal(bar.className, "beta-banner");
  assert.equal(bar.getAttribute("role"), "note");
  assert.equal(doc.body.children[0], bar);
  assert.equal(bar.children[0].textContent, t("app.betaBanner"));
  assert.equal(paintBetaBanner(doc, "beta.wempos-forum.com"), bar, "a second call reuses the strip");
  assert.equal(doc.body.children.length, 2);
});

test("production and dev hosts never paint it", () => {
  for (const host of ["wempos-forum.com", "localhost"]) {
    const doc = docWithBody();
    assert.equal(paintBetaBanner(doc, host), null);
    assert.equal(doc.body.children.length, 0);
  }
});

test("every locale carries the beta warning, and English is the owner's wording", () => {
  const dir = new URL("../public/locales/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const text = JSON.parse(readFileSync(new URL(file, dir), "utf8"))["app.betaBanner"];
    assert.ok(typeof text === "string" && text.trim(), `${file} has app.betaBanner`);
  }
  const en = JSON.parse(readFileSync(new URL("en.json", dir), "utf8"));
  assert.equal(en["app.betaBanner"], "This is a beta build! There is no guarantee anything will work");
});

test("the stripes move, but hold still for reduced motion", () => {
  const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.beta-banner \{[^}]*repeating-linear-gradient\([^}]*#8b0000[^}]*animation: beta-banner-slide/s);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.beta-banner \{ animation: none; \}/);
});
