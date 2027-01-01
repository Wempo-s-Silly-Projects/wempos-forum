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

// Posts that wait for staff: with post approval on, a post with a watched
// "hold for approval" word stays hidden until the owner lets it up, or not.
// Alone, because every new member's posts wait while the switch is on.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { sendsFile } from "./deep-server1-kit.js";
import { card, freshMember, unique, uniquePicture } from "./kit.js";
import { cleanUp, deskPage, ownerAtDesk, pressAndSee, saveSetting } from "./owner-kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const MODULE = "approve-post-count";

test("a held post is only up once the owner approves it, and a rejected one stays away", async () => {
  const owner = await ownerAtDesk("owner-held");
  const { person: author, username } = await freshMember("held");
  const reader = await Person.open("member_b", "member_b");
  const word = unique("holdthis").replace("_", "");
  try {
    await owner.run("owner-held-posts", async () => {
      const page = owner.page;
      await saveSetting(owner, MODULE, true);
      const added = await callAs(owner, "PUT", "/api/admin/watched-words", { action: "require_approval", word, replacement: "" });
      assert.equal(added.status, 200, JSON.stringify(added));

      const send = async (text) => {
        await author.goto("/");
        await author.page.fill("#post-create-new-body", `${text} ${word}`);
        const sent = await author.write("POST", /^\/api\/posts$/, () => author.page.click('form:has(#post-create-new-body) button:has-text("post message")'));
        assert.ok(sent.status === 201 || sent.status === 202, `${sent.status} ${sent.text}`);
        await author.page.getByText("an admin will take a quick look at your post before it goes up").waitFor();
        await author.expectClean("sending a post that waits");
        const { id } = sent.json();
        await hidden(id);
        return id;
      };
      const hidden = async (id) => {
        reader.allow({ method: "GET", path: new RegExp(`^/api/posts/${id}$`), status: 404 });
        assert.equal((await callAs(reader, "GET", `/api/posts/${id}`)).status, 404, "nobody else sees it");
      };
      await reader.goto("/about");
      const [yes, no] = [unique("let me in"), unique("not this one")];
      const yesId = await send(yes);
      const noId = await send(no);
      const pictured = await sendsFile(author, "/api/posts", "images", uniquePicture(), "POST", { body: `look, ${word}`, board: "general" });
      assert.deepEqual([pictured.status, pictured.data.held], [202, true], "one with a picture waits like any other");
      await hidden(pictured.data.id);

      const waiting = (text) => page.locator(".post-approvals-pending .post-approvals-row", { hasText: text });
      // Approving asks for the text that was read; a post somebody holds, or that still waits, isn't shown another way.
      const told = async (path, body, words) => {
        owner.allow({ method: "POST", path: new RegExp(`^${path}$`), status: 409 });
        const answer = await callAs(owner, "POST", path, body);
        assert.equal(answer.status, 409, `${path}: ${JSON.stringify(answer)}`);
        assert.ok(String(answer.data.error).includes(words), answer.data.error);
      };
      const approve = `/api/admin/post-approvals/${yesId}/approve`;
      const version = async () => (await callAs(owner, "GET", "/api/admin/post-approvals")).data.pending.find(({ id }) => id === yesId).version;
      const old = await version();
      await changeRows(["UPDATE posts SET body = body || ' really' WHERE id = ?", yesId]);
      await told(approve, { version: old }, "edited after you opened the list");
      await told("/api/admin/posts/unhide", { ids: [yesId] }, "nothing there is waiting");
      await hidden(yesId);
      await changeRows(["INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) VALUES ('post', ?, 'automod', 1, 1)", yesId]);
      await told(approve, { version: await version() }, "still holds that content");
      await hidden(yesId);
      await changeRows(["UPDATE mod_holds SET released_at = 2 WHERE target_kind = 'post' AND target_id = ?", yesId]);
      const status = page.locator(".post-approvals-status");
      await deskPage(owner, "held-posts", "held posts");
      await pressAndSee(owner, "POST", new RegExp(`^/api/admin/post-approvals/${yesId}/approve$`), waiting(yes).getByRole("button", { name: "approve" }),
        { status: 200, note: status, text: `${username}'s post is up!` });
      await waiting(yes).waitFor({ state: "detached" });
      await pressAndSee(owner, "POST", new RegExp(`^/api/admin/post-approvals/${noId}/reject$`), waiting(no).getByRole("button", { name: "reject" }),
        { status: 200, note: status, text: `${username}'s post was turned away.` });
      await deskPage(owner, "held-posts", "held posts");
      await page.locator(".post-approvals-rejected .post-approvals-row", { hasText: no }).waitFor();
      assert.equal(await waiting(yes).count() + await waiting(no).count(), 0, "nothing of theirs waits any more");
      await owner.expectClean("deciding on held posts");

      await reader.goto(`/posts/${yesId}`);
      await card(reader, yesId).getByText(yes).waitFor();
      await hidden(noId);
      await reader.expectClean("reading an approved post");
      await author.goto("/notifications");
      await author.page.getByText("an admin approved your post. it's up now!").first().waitFor();
      await author.expectClean("the author hears about it");

      const member = await Person.open("member_a", "member_a");
      await member.run("held-posts-member", async () => {
        await member.goto("/about");
        member.allow({ method: "GET", path: /^\/api\/admin\/post-approvals$/, status: 403 });
        assert.equal((await callAs(member, "GET", "/api/admin/post-approvals")).status, 403);
        await member.expectClean("a member asks for the queue");
      });
      await saveSetting(owner, MODULE, false);
    });
  } finally {
    for (const person of [author, reader, owner]) await person.close();
    await cleanUp(async (owner) => {
      await callAs(owner, "DELETE", `/api/admin/watched-words?action=require_approval&word=${word}`);
      await callAs(owner, "PUT", "/api/admin/modules", { id: MODULE, enabled: false });
    });
  }
});
