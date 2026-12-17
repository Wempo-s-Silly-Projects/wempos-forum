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

// Wave 24 F1b–c: wall bodies render per block (like maskSpoilers), and the
// lightbox skips imageless thumbnails.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FakeNode, asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { defaultGlobal, setGlobal } from "./helpers/globals.ts";

setGlobal("document", { ...makeFakeDocument(), querySelector: () => new FakeNode("div") });
defaultGlobal("window", { location: { assign() {}, origin: "https://wempos-forum.com", hostname: "wempos-forum.com" } });
const { maskSpoilers } = await import("#client/markdown.js");
const { renderWallBody } = await import("#client/wall.js");
const { openLightbox } = await import("#client/lightbox.js");

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const collect = (node: FakeNode, className: string, out: FakeNode[] = []): FakeNode[] => {
  if (String(node.className ?? "").split(" ").includes(className)) out.push(node);
  for (const child of node.children ?? []) collect(child as FakeNode, className, out);
  return out;
};

// --- F1b: wall renders per block, matching maskSpoilers -----------------------

test("wall: a '||' split across a paragraph and a list renders the same spoilers maskSpoilers hides", () => {
  const body = "see ||x\n- ||y|| end";
  const node = renderWallBody(makeFakeDocument(), body);
  const spoilers = collect(asFake(node), "spoiler").map((span) => span.textContent);
  assert.deepEqual(spoilers, ["y"]);
  assert.equal(maskSpoilers(body).includes("y"), false);
  assert.equal(maskSpoilers(body).includes("x"), true);
  assert.equal(collect(asFake(node), "md-list").length, 1);
});

test("wall: the body keeps its wall-post-body class and uses the shared block renderer", () => {
  const node = renderWallBody(makeFakeDocument(), "plain **bold**");
  assert.match(node.className, /\bwall-post-body\b/);
  assert.match(read("public/js/wall.js"), /renderBodyBlocks\(/);
});

// --- F1c: lightbox skips thumbnails without an <img> --------------------------

const buildStrip = (withImage: boolean[]) => {
  const strip = new FakeNode("div");
  strip.className = "post-attachments";
  const thumbs = withImage.map((has, index) => {
    const thumb = new FakeNode("button");
    thumb.className = "attachment-expand";
    if (has) {
      const img = new FakeNode("img");
      img.src = `/api/attachments/a${index}?v=1`;
      thumb.append(img);
    }
    strip.append(thumb);
    return thumb;
  });
  new FakeNode("article").append(strip);
  return thumbs;
};
const buildDialog = () => {
  const dialog = new FakeNode("dialog");
  dialog.open = false;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatch("close"); };
  dialog.append(new FakeNode("img"));
  return dialog;
};

test("lightbox: Next steps past a thumbnail with no image instead of sticking on the previous one", () => {
  const thumbs = buildStrip([true, false, true]);
  const dialog = buildDialog();
  openLightbox(dialog, thumbs[0], makeFakeDocument());
  dialog.querySelector(".lightbox-next")?.dispatch("click");
  assert.equal(dialog.querySelector("img")?.src, "/api/attachments/a2?v=1");
  assert.equal(dialog.querySelector(".lightbox-next")?.disabled, true);
});

test("lightbox: opening an imageless thumbnail never shows the previous image", () => {
  const thumbs = buildStrip([true, false]);
  const dialog = buildDialog();
  openLightbox(dialog, thumbs[0], makeFakeDocument());
  (dialog.close as () => void)();
  openLightbox(dialog, thumbs[1], makeFakeDocument());
  assert.equal(dialog.open, false, "no viewer opens on the stale image");
});
