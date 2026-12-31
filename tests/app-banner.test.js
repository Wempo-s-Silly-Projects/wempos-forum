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

// The "get the app" banner for people on a phone. The clicking is checked in a
// browser: tests/e2e/solo-owner-settings.e2e.js.
import assert from "node:assert/strict";
import { test } from "node:test";
import { appLink } from "../public/js/members/app-banner.js";

const LINKS = { android: "https://example.com/android", ios: "https://example.com/iphone" };
const phone = (userAgent, platform = "", maxTouchPoints = 5) => ({ userAgent, platform, maxTouchPoints });
const ANDROID = phone("Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0");
const IPHONE = phone("Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15");
const IPAD = phone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", "MacIntel");
const MAC = phone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", "MacIntel", 0);
const LINUX = phone("Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0", "Linux x86_64", 0);

test("every phone gets the link for its own app, and a computer gets none", () => {
  assert.equal(appLink(ANDROID, LINKS), LINKS.android);
  assert.equal(appLink(IPHONE, LINKS), LINKS.ios);
  assert.equal(appLink(IPAD, LINKS), LINKS.ios);
  assert.equal(appLink(MAC, LINKS), "");
  assert.equal(appLink(LINUX, LINKS), "");
});

test("a phone without an app of its own never gets the other one's", () => {
  assert.equal(appLink(IPHONE, { android: LINKS.android, ios: "" }), "");
  assert.equal(appLink(ANDROID, { android: "", ios: LINKS.ios }), "");
});

test("only a safe link is a link", () => {
  assert.equal(appLink(ANDROID, { android: "javascript:alert(1)", ios: "" }), "");
  assert.equal(appLink(ANDROID, { android: "http://example.com/app.apk", ios: "" }), "");
});
