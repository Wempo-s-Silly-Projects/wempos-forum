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

import { after } from "node:test";
import { closeBrowser } from "./browser.js";
import { visiting } from "./visitor-kit.js";

after(closeBrowser);

// A page that isn't there says so, the same way every time. The optional
// pages count too: while their feature is off they don't exist.
for (const path of ["/no-such-page", "/posts/99999999", "/tag/zz-none", "/search", "/about-nothing", "/users", "/top", "/filter"]) {
  visiting(`${path} is a page-not-found page`, async (person) => {
    if (path.startsWith("/posts/")) person.allow({ method: "GET", path: /^\/api\/posts\/99999999/, status: 404, maybe: true });
    if (path.startsWith("/tag/")) person.allow({ method: "GET", path: /^\/api\/tags\//, status: 404, maybe: true });
    await person.goto(path);
    await person.page.locator("h1", { hasText: "page not found :(" }).waitFor();
    await person.page.getByRole("link", { name: "back to the home feed" }).waitFor();
    await person.expectClean(path);
  });
}
