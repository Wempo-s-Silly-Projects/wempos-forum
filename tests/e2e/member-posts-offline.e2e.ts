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

// A reply written with no signal waits on the device and goes out by itself
// once the member is back online (src/client/offline-outbox.ts).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { card, expectStatus, freshMember, postAs, unique } from "./kit.ts";

after(closeBrowser);

test("a reply written offline waits, then goes out once the member is back online", async () => {
  const { person: me } = await freshMember("offline");
  const reader = await Person.open("visitor-offline");
  await me.run("member-posts-offline", async () => {
    const { page } = me;
    const threadId = await postAs(me, unique("a post to answer on the train"));
    await me.goto(`/posts/${threadId}`);
    const words = unique("written in a tunnel");
    await me.context.setOffline(true);
    await page.fill(`#reply-${threadId}-body`, words);
    await page.locator(`form[data-form="reply"][data-post-id="${threadId}"] button[type=submit]`).click();
    await expectStatus(me, "you're offline, so your reply is waiting to send.");
    await reader.goto(`/posts/${threadId}`);
    await card(reader, threadId).waitFor();
    assert.equal(await reader.page.getByText(words).count(), 0, "nothing went out yet");

    const sent = await me.write("POST", new RegExp(`^/api/posts/${threadId}/replies$`), () => me.context.setOffline(false));
    assert.equal(sent.status, 201, sent.text);
    await expectStatus(me, "your waiting replies went out!");
    await page.getByText(words).first().waitFor();
    await me.expectClean("sending a waiting reply");
    await reader.goto(`/posts/${threadId}`);
    await reader.page.getByText(words).first().waitFor();
    assert.equal(await reader.page.getByText(words, { exact: true }).count(), 1, "it went out once");
    await reader.expectClean("reading a reply that was written offline");
  });
  await reader.close();
});
