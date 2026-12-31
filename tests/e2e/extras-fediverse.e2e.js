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

// The fediverse pages: outside replies and threads, the desk page and a
// member's own yes. The outside posts are made-up rows; nothing leaves this machine.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { deskGo, say } from "./admin-kit.js";
import { freshMember, postAs, saves, unique } from "./kit.js";
import { ownerAtDesk } from "./owner-kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const SERVER = "https://lemmy.example";

async function outsidePost({ root = null, text, status = "visible", title = "" }) {
  const [actor, id] = [`${SERVER}/u/${unique("alice")}`, `${SERVER}/post/${unique("p")}`];
  await changeRows(
    ["INSERT INTO fedi_actors (id, domain, handle, name, inbox, fetched_at) VALUES (?, 'lemmy.example', 'alice@lemmy.example', 'Alice', ?, 1)", actor, `${SERVER}/inbox`],
    ["INSERT INTO fedi_remote_posts (ap_id, actor_id, domain, board, root_post_id, parent_post_id, title, text, status, created_at) VALUES (?, ?, 'lemmy.example', 'general', ?, ?, ?, ?, ?, 1700000000)",
      id, actor, root, root, title, text, status],
  );
}

test("an outside reply waits at the desk, shows under the post as plain text, and can be hidden there", async () => {
  const { person: author } = await freshMember("fedi");
  const visitor = await Person.open("visitor-fediverse");
  const owner = await ownerAtDesk("owner-fediverse");
  try {
    const postId = await postAs(author, unique("a post people answer from outside"));
    const text = `${unique("hello")} <img src=x onerror=alert(1)>`;
    await outsidePost({ root: postId, text, status: "pending" });
    await owner.run("extras-fediverse-desk", async () => {
      await visitor.goto(`/posts/${postId}`);
      assert.equal(await visitor.page.locator(".outside-post").count(), 0, "not before an admin said so");
      await deskGo(owner, "/admin/fediverse");
      const row = owner.page.locator(".outside-desk-post", { hasText: text });
      await saves(owner, "showing an outside reply", "POST", /\/remote-posts\/\d+\/approve$/, () => row.getByRole("button", { name: say("outside.desk.approve") }).click());
      await row.waitFor({ state: "detached" });
      await visitor.goto(`/posts/${postId}`);
      const shown = visitor.page.locator(".outside-post", { hasText: text });
      await shown.waitFor();
      assert.equal(await shown.locator("img").count(), 0);
      assert.match(await shown.getByRole("link", { name: say("outside.original") }).getAttribute("rel"), /nofollow/);
      assert.equal(await shown.locator(".outside-hide").count(), 0, "only admins get the button");
      await visitor.expectClean("reading an outside reply");
      await owner.page.locator(".outside-desk-state").selectOption("visible");
      await saves(owner, "hiding it again", "POST", /\/remote-posts\/\d+\/hide$/, () => row.getByRole("button", { name: say("outside.desk.hide"), exact: true }).click());
      await visitor.goto(`/posts/${postId}`);
      assert.equal(await visitor.page.locator(".outside-post").count(), 0);
    });
  } finally {
    await Promise.all([author, visitor, owner].map((person) => person.close()));
  }
});

test("an outside thread stands at the end of its board", async () => {
  const visitor = await Person.open("visitor-fediverse-board");
  try {
    const title = unique("soup talk");
    await outsidePost({ title, text: "what is your favourite soup" });
    await visitor.run("extras-fediverse-board", async () => {
      await visitor.goto("/c/general");
      await visitor.page.locator(".outside-post", { hasText: title }).waitFor();
      await visitor.expectClean("a board with outside posts");
    });
  } finally {
    await visitor.close();
  }
});

test("an admin hides an outside reply right under the post", async () => {
  const { person: author } = await freshMember("fedihide");
  const visitor = await Person.open("visitor-fediverse-hide");
  const owner = await ownerAtDesk("owner-fediverse-hide");
  try {
    const [postId, text] = [await postAs(author, unique("a post with a rude answer from outside")), unique("a rude answer")];
    await outsidePost({ root: postId, text });
    await owner.run("extras-fediverse-hide", async () => {
      await owner.goto(`/posts/${postId}`);
      const shown = owner.page.locator(".outside-post", { hasText: text });
      await saves(owner, "hiding it under the post", "POST", /\/remote-posts\/\d+\/hide$/, () => shown.locator(".outside-hide").click());
      await owner.page.locator(".outside-post").getByText(say("outside.hidden")).waitFor();
      assert.equal(await shown.count(), 0, "its words are gone right away");
      await owner.expectClean("hiding an outside reply under the post");
      await visitor.goto(`/posts/${postId}`);
      assert.equal(await visitor.page.locator(".outside-post").count(), 0, "and for everybody else");
    });
  } finally {
    await Promise.all([author, visitor, owner].map((person) => person.close()));
  }
});

test("an admin takes a follower off a board", async () => {
  const owner = await ownerAtDesk("owner-fediverse-followers");
  try {
    const actor = `${SERVER}/u/${unique("follower")}`;
    await changeRows(["INSERT INTO fedi_followers (board, actor_id, inbox, created_at) VALUES ('general', ?, ?, 1)", actor, `${SERVER}/inbox`]);
    await owner.run("extras-fediverse-followers", async () => {
      await deskGo(owner, "/admin/fediverse");
      const row = owner.page.locator(".outside-desk-followers li", { hasText: actor });
      await saves(owner, "taking a follower off", "DELETE", /\/fediverse\/followers\/\d+$/, () => row.getByRole("button", { name: say("outside.desk.remove"), exact: true }).click());
      await row.waitFor({ state: "detached" });
      await owner.expectClean("the followers on the fediverse desk page");
    });
    const [{ rows }] = await changeRows(["SELECT id FROM fedi_followers WHERE actor_id = ?", actor]);
    assert.deepEqual(rows, [], "it's gone from the list for good");
  } finally {
    await owner.close();
  }
});

test("a member's posts stay here until they say yes in the settings", async () => {
  const { person: member } = await freshMember("fediyes");
  try {
    await member.run("extras-fediverse-choice", async () => {
      const box = member.page.locator(".fediverse-panel input[type=checkbox]");
      const open = async () => {
        await member.goto("/?settings=account");
        await box.waitFor();
      };
      await open();
      assert.equal(await box.isChecked(), false);
      await saves(member, "saying yes", "PUT", /^\/api\/me\/fediverse$/, () => box.check());
      await member.page.getByText(say("outside.me.in")).waitFor();
      await open();
      assert.equal(await box.isChecked(), true);
      await saves(member, "taking it back", "PUT", /^\/api\/me\/fediverse$/, () => box.uncheck());
      await member.page.getByText(say("outside.me.out")).waitFor();
      await member.expectClean("choosing about the fediverse");
    });
  } finally {
    await member.close();
  }
});

test("a member is asked with two equal buttons, and nothing is picked for them", async () => {
  for (const [name, press, answer, text] of [["fediask", "outside.ask.yes", false, "outside.me.in"], ["fedikeep", "outside.ask.no", true, "outside.ask.out"]]) {
    const { person: member } = await freshMember(name);
    try {
      await member.run("extras-fediverse-ask", async () => {
        await member.goto("/");
        const ask = member.page.locator(".fediverse-ask");
        await ask.waitFor();
        assert.equal(await ask.locator("input").count(), 0, "nothing is ticked already");
        const [yes, no] = await Promise.all(["outside.ask.yes", "outside.ask.no"].map((key) => ask.getByRole("button", { name: say(key), exact: true }).boundingBox()));
        assert.deepEqual([yes.height, yes.y], [no.height, no.y], "no is as easy to press as yes");
        await member.expectClean("being asked about the fediverse");
        const sent = member.page.waitForRequest((request) => request.method() === "PUT" && request.url().endsWith("/api/me/fediverse"));
        await saves(member, "answering", "PUT", /^\/api\/me\/fediverse$/, () => ask.getByRole("button", { name: say(press), exact: true }).click());
        assert.deepEqual((await sent).postDataJSON(), { optOut: answer });
        await ask.getByText(say(text)).waitFor();
        await member.goto("/?settings=account");
        await member.page.locator(".fediverse-panel").waitFor();
        assert.equal(await ask.count(), 0, "asked once");
      });
    } finally {
      await member.close();
    }
  }
});

test("blocking a server, and the owner's two clicks to stop for good", async () => {
  const owner = await ownerAtDesk("owner-fediverse-stop");
  try {
    await owner.run("extras-fediverse-stop", async () => {
      await deskGo(owner, "/admin/fediverse");
      const [panel, server] = [owner.page.locator(".outside-desk-blocks"), `${unique("spam").replaceAll("_", "-")}.example`];
      await panel.locator(".outside-desk-value").fill(server);
      await saves(owner, "blocking a server", "POST", /\/fediverse\/blocks$/, () => panel.getByRole("button", { name: say("outside.desk.block"), exact: true }).click());
      const row = panel.locator("li", { hasText: server });
      await saves(owner, "unblocking it", "DELETE", /\/fediverse\/blocks\/\d+$/, () => row.getByRole("button").click());
      await row.waitFor({ state: "detached" });
      const stop = owner.page.locator(".outside-desk-stop");
      await stop.click();
      await stop.getByText(say("outside.desk.stopSure")).waitFor();
      await saves(owner, "stopping for good", "POST", /\/fediverse\/recall$/, () => stop.click());
      await owner.page.getByText(say("outside.desk.stopping")).waitFor();
      await owner.expectClean("the fediverse desk page");
    });
  } finally {
    await changeRows(["DELETE FROM site_settings WHERE key = 'fediverse.recall'"]);
    await owner.close();
  }
});
