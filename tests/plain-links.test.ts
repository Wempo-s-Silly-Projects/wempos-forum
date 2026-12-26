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

// Links from accounts younger than 7 days show as text; the rest stay links.
import test from "node:test";
import assert from "node:assert/strict";
import { FakeNode, asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { defaultGlobal, setGlobal } from "./helpers/globals.ts";

setGlobal("document", { ...makeFakeDocument(), querySelector: () => new FakeNode("div") });
defaultGlobal("window", { location: { assign() {}, origin: "https://wempos-forum.com", hostname: "wempos-forum.com" } });
const { renderWallBody } = await import("#client/wall.js");
const { renderBodyBlocks } = await import("#client/render.js");
const { renderProfileSocials } = await import("#client/profile-editor.js");
const { hasPlainLinks } = await import("#client/plain-links.js");

const NEW = { isNew: true, role: "member" };
const BODY = "hi [free stuff](https://bad.example/x) and\n\n> [quoted](https://bad.example/y)\n\nand [rules](/rules) @wempo";
const linksOf = (node: unknown) => Array.from(asFake(node).querySelectorAll("a"), (a) => String(a.href));

test("a new account's outbound links become text that shows the address", () => {
  // Arrange + Act
  const node = renderWallBody(makeFakeDocument(), BODY, NEW);
  // Assert
  assert.deepEqual(linksOf(node), ["/rules", "/users/wempo"]);
  assert.match(String(node.textContent), /free stuff \(https:\/\/bad\.example\/x\)/);
  assert.match(String(node.textContent), /quoted \(https:\/\/bad\.example\/y\)/);
});

test("everyone else's links stay links", () => {
  for (const author of [null, { isNew: false, role: "member" }, { isNew: true, role: "admin" }, { isNew: true, role: "owner" }]) {
    assert.equal(linksOf(renderWallBody(makeFakeDocument(), BODY, author)).length, 4);
    assert.equal(hasPlainLinks(author), false);
  }
});

test("a new account's link never turns into an embed, and links above the body are left alone", () => {
  const doc = makeFakeDocument();
  const card = doc.createElement("article");
  const profileLink = doc.createElement("a");
  profileLink.href = "https://wempos-forum.com/users/new";
  card.append(profileLink);
  renderBodyBlocks({ body: "[https://www.youtube.com/watch?v=dQw4w9WgXcQ](https://www.youtube.com/watch?v=dQw4w9WgXcQ)", author: NEW }, doc, card as unknown as Element);
  assert.deepEqual(linksOf(card), ["https://wempos-forum.com/users/new"]);
  assert.equal(asFake(card).children.length, 2);
  assert.equal(asFake(card).children[1]?.tagName?.toLowerCase(), "p");
});

test("a new account's profile links are text too", () => {
  const profile = { socials: { github: "octo" }, role: "member" };
  assert.equal(linksOf(renderProfileSocials(makeFakeDocument(), { ...profile, isNew: true })).length, 0);
  assert.equal(linksOf(renderProfileSocials(makeFakeDocument(), { ...profile, isNew: false })).length, 1);
});

test("a new account's JSON block has no tree button, because the tree draws its own links", () => {
  const body = "```json\n" + JSON.stringify(Object.fromEntries(Array.from({ length: 20 }, (_, n) => ["k" + n, "https://bad.example/" + n])), null, 2) + "\n```";
  const buttons = (author: typeof NEW) => {
    const doc = makeFakeDocument();
    const card = doc.createElement("article");
    renderBodyBlocks({ body, author }, doc, card as unknown as Element);
    return Array.from(asFake(card).querySelectorAll("button")).length;
  };
  assert.equal(buttons(NEW), 1, "just copy");
  assert.equal(buttons({ isNew: false, role: "member" }), 2, "copy and tree");
});
