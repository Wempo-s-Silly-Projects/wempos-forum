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

// The check checks itself. First: it must never touch the live or beta site. A link to an outside page
// is refused by the route filter; this covers the way around it, a local
// answer that redirects outside. example.com is reserved for examples.
/* global Image */
import { createServer } from "node:http";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { Person, closeBrowser } from "./browser.js";
import { newMember, now, putPosts } from "./deep-read-kit.js";
import { unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("a redirect to an outside address never leaves this machine", async () => {
  const visitor = await Person.open("local-only");
  const seen = [];
  visitor.page.on("response", (response) => { seen.push(new URL(response.url()).hostname); });
  // Fulfilling the first hop here would hide the second one from the browser,
  // so a real server sends the redirect.
  const server = createServer((_request, response) => {
    response.writeHead(302, { Location: "https://example.com/" });
    response.end();
  });
  await new Promise((ready) => { server.listen(0, "127.0.0.1", ready); });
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

// Other specs take posts and pictures away while a page is still loading
// them, so the check looks up whether a missing picture should be there.
test("a picture that should be there and isn't is a problem; one that was taken away isn't", async () => {
  const { person, id: author } = await newMember("lostpicture");
  await person.run("lost-picture", async () => {
    await person.goto("/about");
    const [post] = await putPosts([{ by: author, body: unique("a picture") }]);
    const name = unique("nobytes");
    await changeRows(["INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status) VALUES (?, ?, ?, ?, 'image/png', 'v1', 'approved')", name, post, author, now()]);
    const looks = (path) => person.page.evaluate((src) => new Promise((done) => {
      Object.assign(new Image(), { onload: () => done(true), onerror: () => done(false), src });
    }), `${path}?v=${unique("v")}`);
    const picture = `/api/attachments/${name}`;
    assert.equal(await looks(picture), false);
    await assert.rejects(person.expectClean("a picture without its bytes"), /answered 404, and the picture is up/);
    for (const taken of [["UPDATE posts SET visibility = 'hidden' WHERE id = ?", post], ["UPDATE attachments SET status = 'rejected' WHERE id = ?", name], ["DELETE FROM attachments WHERE id = ?", name]]) {
      await changeRows(["UPDATE posts SET visibility = 'public' WHERE id = ?", post], ["UPDATE attachments SET status = 'approved' WHERE id = ?", name], taken);
      assert.equal(await looks(picture), false);
      await person.expectClean(taken[0]);
    }

    const avatar = `/api/avatars/${author}`;
    assert.equal(await looks(avatar), false);
    await person.expectClean("somebody without a picture");
    await changeRows(["UPDATE users SET avatar_mime = 'image/png', avatar_data = x'89504e47', avatar_updated_at = ?, avatar_version = 'v1', avatar_status = 'approved' WHERE id = ?", now(), author]);
    await person.page.route(`**${avatar}?*`, (route) => route.fulfill({ status: 404 }));
    assert.equal(await looks(avatar), false);
    await assert.rejects(person.expectClean("a profile picture that doesn't come"), /answered 404, and the picture is up/);
    await changeRows(["UPDATE users SET avatar_mime = NULL, avatar_data = NULL, avatar_updated_at = NULL, avatar_version = NULL, avatar_status = NULL WHERE id = ?", author]);
  });
});
