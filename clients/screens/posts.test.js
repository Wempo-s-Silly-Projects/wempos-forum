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

// What the post list says, and that the committed translations are up to date.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { inJavaScript } from "../translator/tests/run-screen.js";
import { madeScreens } from "./build.js";
import { STATES } from "./posts.states.js";

const SCREEN = join(import.meta.dirname, "posts.js");
const words = (piece) => (typeof piece === "string" ? piece : piece.children.map(words).join(" "));

it("the committed screens are up to date (node clients/screens/build.js)", () => {
  for (const { path, code } of madeScreens()) assert.ok(existsSync(path) && readFileSync(path, "utf8") === code, path);
});

const drawn = Object.fromEntries(await Promise.all(Object.entries(STATES).map(async ([name, state]) => [name, await inJavaScript(SCREEN, "posts", state)])));
const said = Object.fromEntries(Object.entries(drawn).map(([name, tree]) => [name, words(tree)]));
const find = (piece, fits) => (typeof piece === "string" ? [] : [...(fits(piece) ? [piece] : []), ...piece.children.flatMap((child) => find(child, fits))]);

it("a card has what the website's card has", () => {
  for (const text of ["Demo forum", "snack night is on friday", "mossgoblin42", "certified swamp dweller", "OWNER", "3 hours ago", "soup or sandwich?", "67%", "3 votes", "closes in 3 hours",
    "that's a snail", "stairs.example", "pixelpickle", "who's online", "recent activity", "newest"]) assert.ok(said.phone.toLowerCase().includes(text.toLowerCase()), text);
  assert.deepEqual(find(drawn.phone, ({ tag }) => tag === "img").map(({ props }) => props.src), ["/api/attachments/stairs?v=1", "/api/attachments/fish?v=1"]);
  assert.match(said.phone, /review/, "one still waits for a check, and says so");
});

it("a closed spoiler doesn't say what's in it", () => {
  assert.doesNotMatch(JSON.stringify(drawn.phone), /duck shaped|soup all along/);
  assert.match(said.opened, /a duck shaped sandwich/);
});

it("the menus, the other states and the things on top", () => {
  assert.match(said.desk, /leaderboard.*rules.*general chatter/s);
  assert.match(said.arabic, /العربية/);
  assert.equal(drawn.arabic.props.dir, "rtl");
  assert.match(said.failed, /no internet.*try again/s);
  assert.doesNotMatch(said.loading, /try again/);
  assert.match(said.leaving, /xn--stirs-9ta\.example/);
  assert.equal(find(drawn.picture, ({ props }) => props.class === "cover-picture").length, 1);
});

it("every icon is in the icon font", () => {
  const letters = new Set(Object.values(JSON.parse(readFileSync(join(import.meta.dirname, "../fonts/icons.json"), "utf8"))).map((code) => String.fromCodePoint(Number.parseInt(code, 16))));
  const used = [...readFileSync(SCREEN, "utf8").matchAll(/\\u(e[0-9a-f]{3})/g)].map(([, code]) => String.fromCodePoint(Number.parseInt(code, 16)));
  assert.ok(used.length > 20);
  assert.deepEqual(used.filter((letter) => !letters.has(letter)), []);
});
