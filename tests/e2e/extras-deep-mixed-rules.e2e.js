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

// The optional features, once more past their buttons: what's written down
// about a link, what a lock keeps shut, an answer that's no answer anymore,
// a search that follows an edit, and what "back after a while" goes by.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { DAY, asks, isTold, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { card, eventually, postAs, replyAs, saves } from "./kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const letters = (prefix) => unique(prefix).replace(/[^a-z]/gi, "").toLowerCase();

test("a screened link is written down as the page it is, with or without the slash at its end", async () => {
  const [member, admin] = [await newMember("slashes"), await openAdmin()];
  const LINKS = "/api/admin/screened-urls";
  const page = `${letters("slash")}.example/deal`;
  await withPeople("screened-slash", [admin, member.person], async () => {
    try {
      await asks(admin, "POST", LINKS, { url: `https://${page}/` }, 201);
      const entry = async () => (await asks(admin, "GET", LINKS)).entries.find(({ url }) => url === page);
      assert.ok(await entry(), "the list has it without the slash");
      const post = await postAs(member.person, `look https://${page}/ and https://${page}?from=me`);
      await eventually("the link was not counted", async () => (await entry()).matches === 1);
      const [{ link, postId, authorId }] = (await entry()).recent;
      assert.deepEqual({ link, postId, authorId }, { link: page, postId: post, authorId: member.id });
    } finally {
      await callAs(admin, "DELETE", `${LINKS}?url=${encodeURIComponent(page)}`);
    }
  });
});

test("your own menu links: another site can't pose as a page here", async () => {
  const { person } = await newMember("menulinks");
  await withPeople("menu-links", [person], async () => {
    const page = person.page;
    await person.goto("/?settings=appearance");
    const panel = page.locator(".menu-links-panel");
    await panel.waitFor();
    const sent = [];
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/sidebar-links")) sent.push(request.postData()); });
    const [name, where] = [panel.getByLabel(say("sidebarLinks.label")), panel.getByLabel(say("sidebarLinks.href"))];
    for (const href of ["//other.example/x", "http://other.example", "c/general", "/a b"]) {
      await name.fill("sneaky");
      await where.fill(href);
      await panel.locator(".menu-links-form button").click();
      await panel.getByText(say("sidebarLinks.invalid")).waitFor();
      assert.deepEqual(sent, [], `"${href}" went to the forum`);
      await isTold(person, 400, "forum path", "POST", "/api/sidebar-links", { scope: "mine", label: "sneaky", href });
      sent.length = 0;
      await person.goto("/?settings=appearance");
      await panel.waitFor();
    }
    assert.equal(await panel.locator(".menu-links-href").count(), 0);
  });
});

test("a locked post keeps its link for its writer, and an admin can still change it", async () => {
  const [author, admin] = [await newMember("lockedlink"), await openAdmin()];
  await withPeople("locked-link", [admin, author.person], async () => {
    const post = await postAs(author.person, unique("with a link"));
    const link = `/api/posts/${post}/featured-link`;
    const shown = async () => (await asks(author.person, "GET", `/api/posts/${post}`)).featuredLink ?? null;
    await asks(author.person, "PUT", link, { url: "https://example.org/first" });
    await asks(admin, "PUT", `/api/admin/threads/${post}/lock`, {});
    await isTold(author.person, 403, "this post is locked", "PUT", link, { url: "https://example.org/second" });
    await isTold(author.person, 403, "this post is locked", "DELETE", link);
    assert.equal(await shown(), "https://example.org/first");
    await asks(admin, "PUT", link, { url: "https://example.org/by-an-admin" });
    assert.equal(await shown(), "https://example.org/by-an-admin");
    await asks(admin, "DELETE", `/api/admin/threads/${post}/lock`);
    await asks(author.person, "DELETE", link);
    assert.equal(await shown(), null);
  });
});

test("a profile field that's gone can't be changed or deleted again", async () => {
  const owner = await openOwner();
  await withPeople("fields-gone", [owner], async () => {
    const FIELDS = "/api/admin/user-fields";
    const { id } = await asks(owner, "POST", FIELDS, { label: unique("field").slice(0, 30), kind: "text" }, 201);
    try {
      const label = unique("renamed").slice(0, 30);
      const changed = await asks(owner, "PATCH", `${FIELDS}/${id}`, { label, showOnProfile: false });
      assert.deepEqual([changed.id, changed.label, changed.showOnProfile], [id, label, false]);
      await isTold(owner, 400, "doesn't fit", "PATCH", `${FIELDS}/${id}`, { label: " " });
    } finally {
      await asks(owner, "DELETE", `${FIELDS}/${id}`);
    }
    for (const gone of [id, 999_999_999]) {
      await isTold(owner, 404, "couldn't find that field", "PATCH", `${FIELDS}/${gone}`, { label: "again" });
      await isTold(owner, 404, "couldn't find that field", "DELETE", `${FIELDS}/${gone}`);
    }
  });
});

test("the saved replies say when nothing matches, and find words from the title and the text", async () => {
  const [admin, owner] = [await openAdmin(), await openOwner()];
  const REPLIES = "/api/admin/canned-replies";
  const [title, body] = [unique("rules"), `please ${unique("read")} this first ||psst||`];
  await withPeople("saved-replies", [owner, admin], async () => {
    try {
      await asks(owner, "POST", REPLIES, { title, body }, 201);
      const page = admin.page;
      await admin.goto("/");
      await page.locator("form:has(#post-create-new-body) .composer-tool-canned").click();
      const search = page.locator(".canned-replies-search:visible");
      const found = page.locator(".canned-replies-item:visible");
      const status = page.locator(".canned-replies-empty");
      await search.fill(`${body.split(" ")[1]} ${title}`);
      await found.filter({ hasText: title }).waitFor();
      assert.equal(await found.count(), 1);
      assert.equal(await status.first().innerText(), "");
      assert.doesNotMatch(await found.innerText(), /psst/, "a covered word shows in the picker");
      await search.fill(`${title} zzzzzz`);
      await status.filter({ hasText: say("cannedReplies.noMatches") }).waitFor();
      assert.equal(await found.count(), 0);
      await page.keyboard.press("Escape");
    } finally {
      const { replies } = (await callAs(owner, "GET", REPLIES)).data;
      for (const reply of replies) if (reply.title === title) await callAs(owner, "DELETE", `${REPLIES}?id=${reply.id}`);
    }
  });
});

test("another answer, or none: the reply that was the answer stops looking like it right away", async () => {
  const [asker, helper] = [await newMember("asks"), await newMember("helps")];
  await withPeople("another-answer", [asker.person, helper.person], async () => {
    const page = asker.person.page;
    const post = await postAs(asker.person, unique("how does it work"), "help");
    const [one, two] = [await replyAs(helper.person, post, "like this"), await replyAs(helper.person, post, "or like that")];
    await asker.person.goto(`/posts/${post}`);
    const answers = () => page.locator("article.post-card.solved-answer").evaluateAll((cards) => cards.map(({ dataset }) => Number(dataset.postId)));
    const press = (id, words, method, said) => async () => {
      await saves(asker.person, `${words} on ${id}`, method, /^\/api\/solved$/, () =>
        card(asker.person, id).locator(".solved-button", { hasText: say(words) }).click());
      await page.locator(".solved-status", { hasText: say(said) }).waitFor();
    };
    await press(one, "solved.mark", "PUT", "solved.saved")();
    assert.deepEqual(await answers(), [one]);
    await press(two, "solved.mark", "PUT", "solved.saved")();
    await card(asker.person, two).locator(".solved-answer-label").waitFor();
    assert.deepEqual(await answers(), [two], "the first answer still looks like one");
    await press(two, "solved.unmark", "DELETE", "solved.cleared")();
    assert.deepEqual(await answers(), [], "an answer without an answer");
    assert.equal(await page.locator(".solved-badge, .solved-answer-label").count(), 0);
  });
});

test("'back after a while' and 'first post' go by what everybody could read, never by a hidden post", async () => {
  const [away, fresh, reader] = [await newMember("longgone"), await newMember("onlyhidden"), await newMember("noticer")];
  await withPeople("back-again", [away.person, fresh.person, reader.person], async () => {
    const seen = async (id) => (await asks(reader.person, "GET", `/api/posts/${id}`)).notice ?? null;
    const hide = (id, days) => changeRows(["UPDATE posts SET visibility = 'hidden', created_at = created_at - ? WHERE id = ?", days * DAY, id]);
    const old = await postAs(away.person, unique("long ago"));
    await changeRows(["UPDATE posts SET created_at = created_at - ? WHERE id = ?", 700 * DAY, old]);
    await hide(await postAs(away.person, unique("hidden last week")), 7);
    const back = await seen(await postAs(away.person, unique("i'm back")));
    assert.equal(back?.type, "returning_user", "a hidden post counts as being here");
    const days = (now() - Date.parse(back.lastPostedAt) / 1000) / DAY;
    assert.ok(days > 699 && days < 701, `the last time was ${days} days ago`);
    await hide(await postAs(fresh.person, unique("never seen")), 1);
    assert.equal((await seen(await postAs(fresh.person, unique("hello all"))))?.type, "new_user", "the first one anybody can read");
  });
});

test("search in every word follows an edit, a hidden post and one that comes back", async () => {
  const [author, reader, admin] = [await newMember("edits"), await newMember("searches"), await openAdmin()];
  await withPeople("search-follows", [admin, author.person, reader.person], async () => {
    const [before, later] = [letters("quokka"), letters("wombat")];
    const post = await postAs(author.person, `${before} in the garden`);
    const finds = async (word) => (await asks(reader.person, "GET", `/api/search/full?q=${word}&sort=new`)).posts.map(({ id }) => Number(id));
    const becomes = (word, wanted, why) => eventually(why, async () => JSON.stringify(await finds(word)) === JSON.stringify(wanted));
    await becomes(before, [post], "a new post isn't found");
    await asks(author.person, "PATCH", `/api/posts/${post}`, { body: `${later} in the garden` });
    await becomes(later, [post], "the new words aren't found");
    assert.deepEqual(await finds(before), [], "the old words still find it");
    await asks(admin, "POST", `/api/admin/users/${author.id}/hide-recent`, { count: 1 });
    await becomes(later, [], "a hidden post is found");
    await asks(admin, "POST", "/api/admin/posts/unhide", { ids: [post] });
    await becomes(later, [post], "a post that's back isn't found");
  });
});
