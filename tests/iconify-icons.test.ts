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

// Owner, 2026-12-18: "new buttons- straight to iconify". New button icons are
// Iconify ids built by `pnpm icons`; the old hand-drawn kit and the hand-copied
// Lucide folder are frozen at what they held that day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import {
  buildIconify, iconClass, iconSvg, loadInstalledSet, resolveIcon, spliceBlock, staleIconify,
  type IconifySet, type LoadedSet,
} from "../scripts/iconify-icons.ts";

const { ICONIFY_ICONS, ICONIFY_SETS, iconifyParts } = await import("#client/iconify-list.js");
const { ICON_NAMES, VENDOR_ICON_NAMES, iconButton, iconifyIcon } = await import("#client/icons.js");

const doc = toDom(makeFakeDocument());
const HOW = "new button icons go through Iconify: add the id to ICONIFY_ICONS (src/client/iconify-list.ts) and run pnpm icons";

test("generated Iconify SVGs, CSS and REUSE entries match ICONIFY_ICONS", () => {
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

test("only Lucide (house set) and Tabler (fallback) are allowed, never Font Awesome", () => {
  assert.deepEqual([...ICONIFY_SETS], ["lucide", "tabler"]);
  assert.throws(() => buildIconify(["fa6-solid:house"], loadInstalledSet), /set "fa6-solid" isn't allowed/);
  for (const id of ICONIFY_ICONS) assert.ok((ICONIFY_SETS as readonly string[]).includes(iconifyParts(id).set), id);
});

test("a real Lucide icon builds into a same-origin SVG, mask rule and ISC REUSE entry", () => {
  const build = buildIconify(["lucide:trash-2"], loadInstalledSet);
  const svg = build.files.get("public/icons/iconify/lucide/trash-2.svg") ?? assert.fail("no svg");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="24" height="24" viewBox="0 0 24 24">/);
  assert.match(svg, /stroke="currentColor"/);
  assert.equal(build.css, '.iicon-lucide--trash-2 { -webkit-mask-image: url("/icons/iconify/lucide/trash-2.svg"); mask-image: url("/icons/iconify/lucide/trash-2.svg"); }');
  assert.match(build.reuse, /path = "public\/icons\/iconify\/lucide\/\*\*"\nprecedence = "override"\nSPDX-FileCopyrightText = "Lucide Contributors"\nSPDX-License-Identifier = "ISC"/);
});

const fakeSet = (icons: IconifySet["icons"], aliases: IconifySet["aliases"] = {}, spdx = "MIT"): LoadedSet => ({
  icons: { prefix: "tabler", icons, aliases, width: 24, height: 24 },
  info: { author: { name: "Someone" }, license: { spdx } },
});

test("the builder refuses bad licences, unsafe SVG, transformed aliases, repeats and unknown icons", () => {
  const ok = { body: '<path d="M1 1h2"/>' };
  assert.throws(() => buildIconify(["tabler:a"], () => fakeSet({ a: ok }, {}, "CC-BY-4.0")), /licence "CC-BY-4.0"/);
  for (const body of ['<script>x()</script>', '<path onload="x()"/>', '<use href="#a"/>', '<path fill="url(#g)"/>', "<foreignObject/>"]) {
    assert.throws(() => buildIconify(["tabler:a"], () => fakeSet({ a: { body } })), /unsafe SVG/, body);
  }
  assert.throws(() => buildIconify(["tabler:b"], () => fakeSet({ a: ok }, { b: { parent: "a", hFlip: true } })), /alias with hFlip/);
  assert.throws(() => buildIconify(["tabler:a", "tabler:a"], () => fakeSet({ a: ok })), /twice/);
  assert.throws(() => buildIconify(["tabler:zzz"], () => fakeSet({ a: ok })), /no such icon/);
  assert.throws(() => resolveIcon(fakeSet({}, { a: { parent: "b" }, b: { parent: "a" } }).icons, "a"), /alias loop/);
  assert.equal(resolveIcon(fakeSet({ a: ok }, { b: { parent: "a" } }).icons, "b"), ok);
  assert.equal(iconSvg(fakeSet({ a: ok }).icons, "a"), '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M1 1h2"/></svg>\n');
});

test("ids are set:name and map to one class", () => {
  assert.equal(iconClass("lucide:trash-2"), "iicon-lucide--trash-2");
  for (const bad of ["trash", "Lucide:x", "lucide:x y", "lucide:../x", "lucide:"]) assert.throws(() => iconifyParts(bad), /Not an Iconify id/, bad);
  assert.equal(spliceBlock("a\n<s>\nold\n<e>\nb", "<s>", "<e>", "new", "f"), "a\n<s>\nnew\n<e>\nb");
  assert.throws(() => spliceBlock("nothing", "<s>", "<e>", "", "f"), /f has no/);
});

test("iconButton routes set:name ids to iconifyIcon, which only knows listed icons", () => {
  assert.throws(() => iconButton(doc, "lucide:not-listed-yet", { ariaLabel: "x" }), /add it to ICONIFY_ICONS/);
  assert.throws(() => iconifyIcon(doc, "lucide:not-listed-yet"), /add it to ICONIFY_ICONS/);
  for (const id of ICONIFY_ICONS) {
    const span = iconifyIcon(doc, id);
    assert.equal(span.className, "vicon " + iconClass(id));
    assert.equal(span.getAttribute("aria-hidden"), "true");
  }
});
