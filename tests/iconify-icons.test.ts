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
// rows in src/client/svgkit-lucide.ts built by `pnpm icons`; the old
// hand-drawn kit and the hand-copied Lucide folder are frozen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import {
  CATALOGUE, buildIconify, iconSvg, loadInstalledSet, resolveIcon, spliceBlock, staleIconify, svgkitRows,
  type IconifySet, type LoadedSet,
} from "../scripts/iconify-icons.ts";

const { ICONIFY_SETS, SVGKIT_ICON_NAMES, SVGKIT_SOURCES, iconifyParts } = await import("#client/svgkit-lucide.js");
const { ICON_NAMES, VENDOR_ICON_NAMES, iconButton, svgkitIcon } = await import("#client/icons.js");

const doc = toDom(makeFakeDocument());
const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const HOW = "new icons are SVGKit rows filled from Iconify: add a row to src/client/svgkit-lucide.ts and run pnpm icons";

test("generated SVGKit SVGs, CSS, REUSE entries and catalogue match svgkit-lucide.ts", () => {
  assert.deepEqual(staleIconify(), [], "run pnpm icons");
});

test("the hand-drawn icon kit is frozen", () => {
  assert.deepEqual([...ICON_NAMES], [
    "logout", "bell", "bell-check", "person", "volume", "magnifier", "shield", "sun", "moon", "chat", "image",
    "eye", "lightbulb", "pin", "poll", "bookmark", "trophy", "thumbUp", "thumbDown", "flag", "trash", "pen",
    "open", "scroll", "bookmarks", "link", "copy", "sliders", "list", "home", "dots", "tag",
  ], HOW);
});

test("the hand-copied Lucide folder is frozen", () => {
  const frozen = [
    "ellipsis", "reply", "quote", "pin", "pin-off", "lock", "lock-open",
    "letter-b", "italic", "strikethrough", "code", "eye-off", "link", "text-quote", "list", "heading-1", "square-code",
    "paperclip", "images", "chart-column", "message-square-quote", "bell-off",
  ];
  assert.deepEqual([...VENDOR_ICON_NAMES], frozen, HOW);
  const files = readdirSync(new URL("../public/icons/lucide/", import.meta.url)).filter((f) => f.endsWith(".svg"));
  assert.deepEqual(files.sort(), frozen.map((name) => name + ".svg").sort(), HOW);
});

test("the first batch fills every group, with no clashes or duplicate sources", () => {
  assert.deepEqual(Object.keys(SVGKIT_SOURCES), [
    "navigation", "actions", "communication", "forum", "moderation", "accounts", "media", "formatting", "status", "admin", "reactions",
  ]);
  assert.ok(SVGKIT_ICON_NAMES.length >= 100 && SVGKIT_ICON_NAMES.length <= 150, `${SVGKIT_ICON_NAMES.length} icons`);
  assert.equal(new Set(SVGKIT_ICON_NAMES).size, SVGKIT_ICON_NAMES.length, "an SVGKit name is listed twice");
  for (const name of SVGKIT_ICON_NAMES) {
    assert.ok(!ICON_NAMES.includes(name) && !VENDOR_ICON_NAMES.includes(name), `${name} is already an SVGKit icon`);
  }
  const sources = svgkitRows().map((row) => row.id);
  assert.equal(new Set(sources).size, sources.length, "two SVGKit names point at the same Iconify icon");
  for (const id of sources) {
    const { set, name } = iconifyParts(id);
    assert.ok(!(set === "lucide" && VENDOR_ICON_NAMES.includes(name)), `${id} is already vendored as vendorIcon("${name}")`);
  }
});

test("only Lucide (house source) and Tabler (fallback) are allowed, never Font Awesome", () => {
  assert.deepEqual([...ICONIFY_SETS], ["lucide", "tabler"]);
  assert.throws(() => buildIconify([{ name: "house", id: "fa6-solid:house", category: "x" }], loadInstalledSet), /set "fa6-solid" isn't allowed/);
  for (const { id } of svgkitRows()) assert.ok((ICONIFY_SETS as readonly string[]).includes(iconifyParts(id).set), id);
});

test("a real Lucide icon builds into a same-origin 24px SVG, mask rule, ISC REUSE entry and catalogue row", () => {
  const build = buildIconify([{ name: "bin", id: "lucide:trash-2", category: "actions" }], loadInstalledSet);
  const svg = build.files.get("public/icons/svgkit/bin.svg") ?? assert.fail("no svg");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="24" height="24" viewBox="0 0 24 24">/);
  assert.match(svg, /stroke="currentColor"/);
  assert.equal(build.css, '.svgkit-bin { -webkit-mask-image: url("/icons/svgkit/bin.svg"); mask-image: url("/icons/svgkit/bin.svg"); }');
  assert.match(build.reuse, /path = \[\n {2}"public\/icons\/svgkit\/bin\.svg",\n\]\nprecedence = "override"\nSPDX-FileCopyrightText = "Lucide Contributors"\nSPDX-License-Identifier = "ISC"/);
  assert.match(build.catalogue, /\| Lucide \| `@iconify-json\/lucide` \| \d+\.\d+\.\d+ \| ISC \| Lucide Contributors \| 1 \|/);
  assert.match(build.catalogue, /\| !\[bin\]\(\.\.\/public\/icons\/svgkit\/bin\.svg\) \| `bin` \| `lucide:trash-2` \| ISC \|/);
});

const fakeSet = (icons: IconifySet["icons"], aliases: IconifySet["aliases"] = {}, spdx = "MIT"): LoadedSet => ({
  icons: { prefix: "tabler", icons, aliases, width: 24, height: 24 },
  info: { name: "Tabler", author: { name: "Someone" }, license: { spdx } },
  version: "1.0.0",
});
const row = (name: string, source = name) => ({ name, id: "tabler:" + source, category: "x" });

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

test("the catalogue lists every SVGKit icon from svgkit-lucide.ts", () => {
  const catalogue = read(CATALOGUE);
  for (const name of SVGKIT_ICON_NAMES) assert.ok(catalogue.includes(`| \`${name}\` |`), name);
});

test("every literal icon name the client asks for exists in SVGKit", () => {
  const dir = new URL("../src/client/", import.meta.url);
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
  const missing: string[] = [];
  let seen = 0;
  for (const file of files) {
    const text = readFileSync(new URL(file, dir), "utf8");
    for (const [, fn, name] of text.matchAll(/\b(createIcon|svgkitIcon|iconButton|vendorIcon)\(\s*[\w.]+\s*,\s*"([^"]+)"/g)) {
      seen++;
      const known = fn === "vendorIcon" ? VENDOR_ICON_NAMES.includes(name ?? "")
        : fn === "createIcon" ? ICON_NAMES.includes(name ?? "")
          : ICON_NAMES.includes(name ?? "") || SVGKIT_ICON_NAMES.includes(name ?? "");
      if (!known) missing.push(`${file}: ${fn}("${name}")`);
    }
  }
  assert.ok(seen > 10, `only ${seen} literal icon calls found; is the scan broken?`);
  assert.deepEqual(missing, []);
});

test("svgkitIcon gives the inline SVG for hand-drawn names and a masked span for the rest", () => {
  assert.equal(svgkitIcon(doc, "bell").tagName.toLowerCase(), "svg");
  for (const name of SVGKIT_ICON_NAMES) {
    const span = svgkitIcon(doc, name);
    assert.equal(span.className, "vicon svgkit-" + name);
    assert.equal(span.getAttribute("aria-hidden"), "true");
  }
  assert.throws(() => svgkitIcon(doc, "not-an-icon"), /svgkit-lucide\.ts/);
  const button = iconButton(doc, "user-plus", { ariaLabel: "add" });
  assert.equal(button.getAttribute("aria-label"), "add");
  assert.equal(button.firstElementChild?.className, "vicon svgkit-user-plus");
  assert.throws(() => iconButton(doc, "not-an-icon"), /No such icon/);
});
