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

// Bug sweep 2026-12-16: three faults a Chromium crawl of beta and release
// found as the owner. Each test reproduces the fault before its fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as constants from "../constants.mjs";
import { forumDocumentSecurityHeaders } from "../api/core/http.mjs";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.mjs";
import { enhanceProfileColours } from "../public/js/profile-colours.js";
import { markSessionKnown, sessionKnown, state } from "../public/js/state.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

// ---------------------------------------------------------------- Coloris

// The ESM build of Coloris builds its picker DOM in init(); configuring it
// before init() threw "Cannot read properties of undefined (reading
// 'setAttribute')" on Settings (beta) and the profile page (release).
const fakeColoris = () => {
  const calls = [];
  const coloris = (options) => {
    if (!coloris.ready) throw new TypeError("Cannot read properties of undefined (reading 'setAttribute')");
    calls.push(options);
  };
  coloris.ready = false;
  coloris.init = () => { calls.push("init"); coloris.ready = true; };
  return { coloris, calls };
};

const colourEditor = () => {
  const doc = makeFakeDocument();
  const parent = new FakeNode("div");
  const banner = new FakeNode("input");
  banner.ownerDocument = doc;
  banner.value = "#336699";
  parent.append(banner);
  // Release's fake DOM predates node.after(); the contrast note needs it.
  if (typeof banner.after !== "function") banner.after = (...nodes) => parent.append(...nodes);
  return { ownerDocument: doc, querySelector: (selector) => (selector === "#profile-banner-color" ? banner : null) };
};

test("the colour picker is initialised before it is configured", async () => {
  const { coloris, calls } = fakeColoris();
  const wired = await enhanceProfileColours(colourEditor(), { loadPicker: async () => coloris });
  assert.equal(wired, true, "the picker wires up instead of crashing");
  assert.equal(calls[0], "init");
  assert.equal(typeof calls[1], "object");
});

// ---------------------------------------------------------------- TypeIt CSP

// TypeIt injects one static <style> (even with cursor: false); without its
// hash the document CSP blocked it and logged a violation on every home load.
const typeItStyleHash = () => {
  const source = read("public/js/vendor/typeit.umd.js");
  const attribute = source.match(/const s="([a-z-]+)"/)?.[1];
  assert.equal(attribute, "data-typeit-id", "the vendored TypeIt still keys its style on data-typeit-id");
  const body = source.match(/o=`\[\$\{s\}\]([^`$]*)`/)?.[1];
  assert.ok(body, "the vendored TypeIt still injects its one static :before style");
  return "sha256-" + createHash("sha256").update(`[${attribute}]${body}`).digest("base64");
};

test("TYPEIT_STYLE_HASH is the CSP hash of TypeIt's static style and style-src admits it", () => {
  assert.equal(constants.TYPEIT_STYLE_HASH, typeItStyleHash());
  const csp = forumDocumentSecurityHeaders().get("Content-Security-Policy");
  const styleSrc = csp.split(";").map((part) => part.trim()).find((part) => part.startsWith("style-src "));
  assert.ok(styleSrc.split(/\s+/).includes(`'${constants.TYPEIT_STYLE_HASH}'`), styleSrc);
});

// ---------------------------------------------------------------- guest chat probe

// Signed-out pages called GET /api/dm/threads just to learn they were
// signed out: a 401 and a console error on every guest page load.
test("sessionKnown settles once the app has read the session", async () => {
  let settled = false;
  const waiting = sessionKnown().then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false, "nothing is known before the first session read");
  state.currentUser = null;
  markSessionKnown();
  await waiting;
  assert.equal(settled, true);
});

test("the chat widget waits for the session and never probes DMs for a guest", () => {
  const widget = read("public/js/chat-widget.js");
  const boot = widget.slice(widget.indexOf("const boot = async"), widget.indexOf("const togglePanel = "));
  const wait = boot.indexOf("await sessionKnown()");
  const gate = boot.indexOf("if (!state.currentUser) return;");
  const probe = boot.indexOf("loadThreads()");
  assert.ok(wait > 0 && gate > wait && probe > gate, "boot waits for the session, returns for guests, then probes");
  const app = read("public/js/app.js");
  assert.ok(app.indexOf("markSessionKnown()") > app.indexOf("state.currentUser = session.user;"), "app.js settles it right after the user is known");
});
