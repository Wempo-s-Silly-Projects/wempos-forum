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

// The check must never touch the live or beta site. A link to an outside page
// is refused by the route filter; this covers the way around it, a local
// answer that redirects outside. example.com is reserved for examples.
import { createServer } from "node:http";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { Person, closeBrowser } from "./browser.ts";

after(closeBrowser);

test("a redirect to an outside address never leaves this machine", async () => {
  const visitor = await Person.open("local-only");
  const seen: string[] = [];
  visitor.page.on("response", (response) => { seen.push(new URL(response.url()).hostname); });
  // Fulfilling the first hop here would hide the second one from the browser,
  // so a real server sends the redirect.
  const server = createServer((_request, response) => {
    response.writeHead(302, { Location: "https://example.com/" });
    response.end();
  });
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  try {
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    await visitor.context.route(`http://out.localhost:${port}/`, (route) => route.continue());
    await assert.rejects(visitor.page.goto(`http://out.localhost:${port}/`), /ERR_PROXY_CONNECTION_FAILED/);
    assert.deepEqual(seen.filter((host) => !host.endsWith(".localhost")), [], "no outside page answered");
    assert.deepEqual(visitor.problems, ["redirected outside: https://example.com/"]);
  } finally {
    server.close();
    await visitor.close();
  }
});
