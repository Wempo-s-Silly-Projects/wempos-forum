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

// Render a Flatmoji v2 review sheet: every glyph at 16, 20, 32 and 72 px on
// a light and a dark panel, unlabelled (the review is blind).
//   node scripts/flatmoji2/sheet.mjs <out.png> [order of keys, comma-separated]
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
// The machine-wide Playwright (a dev tool, not a forum dependency).
const { chromium } = createRequire(import.meta.url)("playwright");
import { GLYPHS } from "./glyphs.mjs";

const SIZES = [16, 20, 32, 72];
const [out = "flatmoji2-sheet.png", orderArg] = process.argv.slice(2);
const keys = orderArg ? orderArg.split(",") : Object.keys(GLYPHS);

const uri = (key) => "data:image/svg+xml;base64," + Buffer.from(GLYPHS[key]()).toString("base64");
// Rows of PER_ROW; each row shows those glyphs at every size, side by side.
const PER_ROW = 8;
const chunks = [];
for (let i = 0; i < keys.length; i += PER_ROW) chunks.push(keys.slice(i, i + PER_ROW));
const block = (group, size) => `<div class="row" style="width:${PER_ROW * (size + 10)}px">` +
  group.map((key) => `<img src="${uri(key)}" width="${size}" height="${size}">`).join("") + "</div>";
const panel = (bg) => `<div class="panel" style="background:${bg}">` +
  chunks.map((group) => `<div class="line">${SIZES.map((size) => block(group, size)).join("")}</div>`).join("") + "</div>";
const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;font:0/0 a}.panel{padding:18px 20px}.line{display:flex;gap:28px;align-items:center;margin:12px 0}.row{display:flex;gap:10px;align-items:center;flex:none}
img{display:block}</style>${panel("#FBFAF7")}${panel("#1E1F24")}`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 400, height: 300 } });
await page.setContent(html);
const width = await page.evaluate(() => Math.max(...[...globalThis.document.querySelectorAll(".panel")].map((p) => p.scrollWidth)));
await page.setViewportSize({ width: Math.ceil(width), height: 300 });
await writeFile(out, await page.screenshot({ fullPage: true }));
await browser.close();
console.log(out, keys.length, "glyphs");
