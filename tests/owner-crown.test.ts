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

// Owner crown: only the owner's avatar is wrapped in span.avatar-crowned (the
// stylesheet draws our own SVG crown as ::after); members and admins keep a bare <img>.
import { test } from "node:test";
import assert from "node:assert/strict";
import { toDom } from "./helpers/fake-dom.ts";
import { readFileSync } from "node:fs";
import { crownOwnerAvatar } from "#client/profile-identity.js";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

const fakeDoc = () => ({
  createElement(tag: string) {
    return {
      tagName: tag.toUpperCase(),
      className: "",
      children: [] as unknown[],
      append(...nodes: unknown[]) { this.children.push(...nodes); },
    };
  },
});
type FakeSpan = ReturnType<ReturnType<typeof fakeDoc>["createElement"]>;

test("the owner's avatar is wrapped in a crowned span", () => {
  const image = { tagName: "IMG" };
  const out = crownOwnerAvatar(toDom(fakeDoc()), toDom(image), "owner") as unknown as FakeSpan;
  assert.equal(out.tagName, "SPAN");
  assert.equal(out.className, "avatar-crowned");
  assert.deepEqual(out.children, [image]);
});

test("admins, members, bots and missing roles get no crown", () => {
  for (const role of ["admin", "member", null, undefined, "", "Owner", "moderator"]) {
    const image = { tagName: "IMG" };
    assert.equal(crownOwnerAvatar(toDom(fakeDoc()), toDom(image), role), image, String(role));
  }
});

test("post cards and the profile heading crown the owner's avatar", () => {
  assert.match(read("public/js/render.js"), /crownOwnerAvatar\(document, avatar, post\.author\.role\)/);
  assert.match(read("public/js/routes/profile.js"), /crownOwnerAvatar\(document, image, profile\.role\)/);
});

test("the crown is a stylesheet ::after on the owner only, drawn from our own SVG", () => {
  const css = read("public/styles.css");
  assert.match(css, /\.avatar-crowned::after,\s*\.chat-widget-avatar\.role-badge-owner::after\s*\{[^}]*background: url\("\/icons\/crown\.svg"\)/);
  assert.doesNotMatch(css, /1F451|👑/, "no emoji crown left");
  assert.doesNotMatch(css, /role-badge-admin::after\s*\{[^}]*crown/);
});

test("the crown SVG is self-hosted, decorative and script-free", () => {
  const svg = read("public/icons/crown.svg");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.doesNotMatch(svg, /<script|href=|url\(|on\w+=/i);
});
