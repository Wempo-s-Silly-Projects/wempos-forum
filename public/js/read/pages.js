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

// Pages that are mostly text: the rules, the legal pages, about, published
// posts, and how to connect an AI app. How they look is in text-views.js.
import { api } from "../core/api.js";
import { renderText } from "../text/index.js";
import { ABOUT_PATH, RULES_PATH, aboutPage, legalPage, legalPath, mcpSetupPage, publishedPage, publishedPath, rulesPage } from "./text-views.js";

/** A page that is one answer, drawn. A published page that isn't there is a 404: the usual not-found page. */
const answered = (pathOf, view) => async ({ main, route, signal }) => {
  main.append(...view(await api(pathOf(route), { signal }), renderText));
};
export const legalText = (id) => answered(() => legalPath(id), (reply, draw) => legalPage(id, reply, draw));

export const PAGES = {
  rules: answered(() => RULES_PATH, rulesPage), about: answered(() => ABOUT_PATH, aboutPage), "published-page": answered(publishedPath, publishedPage),
  "mcp-setup": ({ main }) => main.append(...mcpSetupPage(location.origin)),
  terms: legalText("terms"), privacy: legalText("privacy"), copyright: legalText("copyright"),
};
