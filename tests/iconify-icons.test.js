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

// Owner, 2026-12-18: "new buttons- straight to iconify"; 12-20 (with ChatGPT):
// SVGKit stays the icon system, Lucide fills it "all at once". New icons are
// rows in src/client/svgkit-lucide.js built by `pnpm icons`; the old
// hand-drawn kit and the hand-copied Lucide folder are frozen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import {
  buildIconify, iconSvg, loadInstalledSet, resolveIcon, spliceBlock, staleIconify, svgkitRows,
} from "../scripts/iconify-icons.js";
import { ICONIFY_SETS, iconifyParts } from "../scripts/svgkit-lucide.js";

test("generated SVGKit SVGs, CSS, REUSE entries and catalogue match svgkit-lucide.js", () => {
  assert.deepEqual(staleIconify(), [], "run pnpm icons");
});

test("only Lucide (house source) and Tabler (fallback) are allowed, never Font Awesome", () => {
  assert.deepEqual([...ICONIFY_SETS], ["lucide", "tabler"]);
  assert.throws(() => buildIconify([{ name: "house", id: "fa6-solid:house", category: "x" }], loadInstalledSet), /set "fa6-solid" isn't allowed/);
  for (const { id } of svgkitRows()) assert.ok((ICONIFY_SETS).includes(iconifyParts(id).set), id);
});

test("a real Lucide icon builds into a same-origin 24px SVG, mask rule, ISC REUSE entry and catalogue row", () => {
  const build = buildIconify([{ name: "bin", id: "lucide:trash-2", category: "actions" }], loadInstalledSet);
  const svg = build.files.get("public/icons/svgkit/bin.svg") ?? assert.fail("no svg");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="24" height="24" viewBox="0 0 24 24">/);
  assert.match(svg, /stroke="currentColor"/);
  const [, picture] = /^\.svgkit-bin, \[data-icon="bin"\]::before \{ --icon: url\("data:image\/svg\+xml,([^"#<>]+)"\); \}$/.exec(build.css) ?? assert.fail(build.css);
  assert.equal(decodeURIComponent(picture), svg.trim().replaceAll('"', "'"));
  assert.match(build.reuse, /path = \[\n {2}"public\/icons\/svgkit\/bin\.svg",\n\]\nprecedence = "override"\nSPDX-FileCopyrightText = "Lucide Contributors"\nSPDX-License-Identifier = "ISC"/);
  assert.match(build.catalogue, /\| Lucide \| `@iconify-json\/lucide` \| \d+\.\d+\.\d+ \| ISC \| Lucide Contributors \| 1 \|/);
  assert.match(build.catalogue, /\| !\[bin\]\(\.\.\/public\/icons\/svgkit\/bin\.svg\) \| `bin` \| `lucide:trash-2` \| ISC \|/);
});

const fakeSet = (icons, aliases = {}, spdx = "MIT") => ({
  icons: { prefix: "tabler", icons, aliases, width: 24, height: 24 },
  info: { name: "Tabler", author: { name: "Someone" }, license: { spdx } },
  version: "1.0.0",
});
const row = (name, source = name) => ({ name, id: "tabler:" + source, category: "x" });

test("the builder refuses bad licences, unsafe SVG, off-grid icons, transformed aliases, repeats and unknown icons", () => {
  const ok = { body: '<path stroke-width="2" d="M1 1h2"/>' };
  assert.throws(() => buildIconify([row("a")], () => fakeSet({ a: ok }, {}, "CC-BY-4.0")), /licence "CC-BY-4.0"/);
  for (const body of ['<script>x()</script>', '<path onload="x()"/>', '<use href="#a"/>', '<path fill="url(#g)"/>', "<foreignObject/>"]) {
    assert.throws(() => buildIconify([row("a")], () => fakeSet({ a: { body } })), /unsafe SVG/, body);
  }
  assert.throws(() => buildIconify([row("a")], () => fakeSet({ a: { ...ok, width: 16, height: 16 } })), /16x16 grid/);
  assert.throws(() => buildIconify([row("a")], () => fakeSet({ a: { body: '<path stroke-width="1.5" d="M1 1"/>' } })), /stroke width 1\.5/);
  assert.throws(() => buildIconify([row("b")], () => fakeSet({ a: ok }, { b: { parent: "a", hFlip: true } })), /alias with hFlip/);
  assert.throws(() => buildIconify([row("a"), row("a")], () => fakeSet({ a: ok })), /listed twice/);
  assert.throws(() => buildIconify([row("Bad_Name", "a")], () => fakeSet({ a: ok })), /lowercase-dashed/);
  assert.throws(() => buildIconify([row("zzz")], () => fakeSet({ a: ok })), /no such icon/);
  assert.throws(() => resolveIcon(fakeSet({}, { a: { parent: "b" }, b: { parent: "a" } }).icons, "a"), /alias loop/);
  assert.equal(resolveIcon(fakeSet({ a: ok }, { b: { parent: "a" } }).icons, "b"), ok);
  assert.equal(iconSvg(fakeSet({ a: ok }).icons, "a"), '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path stroke-width="2" d="M1 1h2"/></svg>\n');
});

test("Iconify ids and generated blocks parse", () => {
  for (const bad of ["trash", "Lucide:x", "lucide:x y", "lucide:../x", "lucide:"]) assert.throws(() => iconifyParts(bad), /Not an Iconify id/, bad);
  assert.equal(spliceBlock("a\n<s>\nold\n<e>\nb", "<s>", "<e>", "new", "f"), "a\n<s>\nnew\n<e>\nb");
  assert.throws(() => spliceBlock("nothing", "<s>", "<e>", "", "f"), /f has no/);
});

// A name nobody has draws an empty box, and nothing would say so.
test("every icon a page asks for by name exists", () => {
  const pages = new URL("../public/js/", import.meta.url);
  const drawn = [...readFileSync(new URL("core/icons.js", pages), "utf8").matchAll(/^ {2}"?([\w-]+)"?: \["M/gm)].map(([, name]) => name);
  const names = new Set([...drawn, ...svgkitRows().map(({ name }) => name)]);
  assert.equal(names.size, drawn.length + svgkitRows().length, "a name is taken twice");
  // An iconButton of the page's own takes menuIcon's names, not these.
  const calls = (code) => (code.includes("const iconButton =") ? /\bicon\("([^"]+)"/g : /\b(?:icon|iconButton)\("([^"]+)"/g);
  const files = readdirSync(pages, { recursive: true }).filter((file) => file.endsWith(".js") && !file.startsWith("vendor"));
  const asked = files.flatMap((file) => {
    const code = readFileSync(new URL(file, pages), "utf8");
    return [...code.matchAll(calls(code))].map(([, name]) => ({ file, name }));
  });
  assert.ok(asked.length > 5, `only ${asked.length} found`);
  assert.deepEqual(asked.filter(({ name }) => !names.has(name)), []);
});

// The same for the icon in front of words: el("button", { icon: "send" }) and
// <button data-icon="send">. And a button always says which kind it is, or it
// comes out plain (Wempo, 12-31: no more "not styled at all").
test("every icon in front of words exists, and no button is left without a look", () => {
  const root = new URL("../public/", import.meta.url);
  const css = readFileSync(new URL("styles.css", root), "utf8");
  const names = new Set([...css.matchAll(/\[data-icon="([\w-]+)"\]::before(?:, [^{]+)? \{ --icon: /g)].map(([, name]) => name));
  const files = readdirSync(new URL("js/", root), { recursive: true }).filter((file) => file.endsWith(".js") && !file.startsWith("vendor")).map((file) => `js/${file}`);
  const pages = [...files, "index.html"].map((file) => ({ file, code: readFileSync(new URL(file, root), "utf8") }));
  const asked = pages.flatMap(({ file, code }) => [...code.matchAll(/\bicon: "([^"]+)"|\bdata-icon="([^"]+)"/g)].map(([, inCode, inPage]) => ({ file, name: inCode ?? inPage })));
  assert.ok(asked.length > 200, `only ${asked.length} found`);
  assert.deepEqual(asked.filter(({ name }) => !names.has(name)), []);
  const pictures = css.split("\n").filter((line) => line.includes("--icon: "));
  assert.deepEqual(pictures.filter((line) => !/ \{ --icon: url\("data:image\/svg\+xml,%3Csvg [^"]+%3C\/svg%3E"\); \}$/.test(line)), []);
  assert.doesNotMatch(css, /\/icons\/(?!crown\.svg|lucide\/LICENSE)/, "an icon would be a download of its own");
  assert.deepEqual(pages.filter(({ code }) => /class(?:: |=|Name = )"button"/.test(code)).map(({ file }) => file), []);
});
