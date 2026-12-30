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

// Take-it-down requests and legal holds (public/js/read/removal-desk.js):
// anyone can ask, the owner is told, removes or declines, and can hold a
// post or an account so nobody can delete it. Pictures here are made fresh
// each run: removal blocks a file for good.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { addGif } from "./deep-read-kit.js";
import { card, cardControl, expectGone, freshMember, postAs, unique } from "./kit.js";
import { expectRefused, freshPicture, userId } from "./owner-kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

async function postPicture(person, body, picture) {
  const page = person.page;
  await person.goto("/");
  await page.fill("#post-create-new-body", body);
  await page.locator("form:has(#post-create-new-body) input[data-composer-input]").setInputFiles(picture);
  const made = await person.write("POST", /^\/api\/posts$/, () =>
    page.click('form:has(#post-create-new-body) button:has-text("post message")'));
  assert.equal(made.status, 201, `posting a picture: ${made.text}`);
  await person.expectClean("posting a picture");
  return (made.json()).id;
}

// Anyone fills in the form, signed in or not; returns the request's number.
async function askForRemoval(asker, path, signature, extraLine = "") {
  const page = asker.page;
  await asker.goto(path);
  const form = page.locator('form[data-form="take-it-down"]');
  const where = form.locator("textarea[name=locations]");
  if (extraLine) await where.fill(`${await where.inputValue()}\n${extraLine}`.trim());
  await form.getByText("someone i have permission to act for").click();
  await form.locator("input[name=goodFaith]").check();
  await form.locator("textarea[name=details]").fill(`details from ${signature}`);
  await form.locator("input[name=signature]").fill(signature);
  await form.locator("input[name=contact]").fill("someone@example.com");
  const sent = await asker.write("POST", /^\/api\/take-it-down$/, () => form.locator("button[type=submit]").click());
  assert.equal(sent.status, 201, `asking for removal: ${sent.text}`);
  const { id } = sent.json();
  await page.getByText(`got it. your request is number ${id}.`).waitFor();
  await asker.expectClean("asking for a removal");
  return id;
}

const requestRow = (owner, id) =>
  owner.page.locator(".take-it-down-item").filter({ has: owner.page.locator("h4", { hasText: `#${id} ·` }) });

// Removing, declining and releasing ask once more before they act.
async function clickTwice(row, name) {
  await row.getByRole("button", { name, exact: true }).click();
  await row.getByRole("button", { name: "sure? click again" }).click();
}

test("a visitor asks for a removal; the owner is told, removes the post and its copies, and the file stays blocked", async () => {
  const { person: poster } = await freshMember("tidp");
  const { person: copier } = await freshMember("tidc");
  const reader = await Person.open("member_b", "member_b");
  const visitor = await Person.open("tid-visitor");
  const owner = await Person.open("owner-tid", "owner");
  try {
    const picture = freshPicture();
    const text = unique("a picture to take down");
    const postId = await postPicture(poster, text, picture);
    const copyText = unique("the same picture again");
    const copyId = await postPicture(copier, copyText, picture);
    const gifId = await addGif(copier, picture);
    const keptId = await postAs(poster, unique("another post that stays"));

    await owner.run("take-it-down-remove", async () => {
      const page = owner.page;
      // From the report link the form already names the post.
      const signature = unique("Sam Signer");
      const id = await askForRemoval(visitor, `/take-it-down?post=${postId}`, signature);

      await owner.goto("/notifications");
      await page.getByText("new take it down request. remove it within 48 hours").first().waitFor();
      await owner.expectClean("the owner reads about the request");

      await owner.goto("/take-it-down");
      const row = requestRow(owner, id);
      await row.getByText("open").first().waitFor();
      for (const seen of [`/posts/${postId}`, `details from ${signature}`, `signed: ${signature} · contact: someone@example.com`, "remove by"]) {
        await row.getByText(seen).first().waitFor();
      }
      const named = row.locator(".removal-post").filter({ hasText: `post #${postId}` });
      assert.equal(await named.getByRole("checkbox").isChecked(), true, "the post from the link is ticked");
      const numbers = row.getByLabel("other post numbers to remove (like 12, 15)");

      // A number that doesn't exist: refused by name, still open.
      const remove = new RegExp(`^/api/admin/take-it-down/${id}/remove$`);
      await numbers.fill("99999999");
      owner.allow({ method: "POST", path: remove, status: 404 });
      const wrong = await owner.write("POST", remove, () => clickTwice(row, "remove"));
      assert.equal(wrong.status, 404, wrong.text);
      await page.getByText("couldn't find post 99999999.").waitFor();
      await owner.expectClean("a removal with a wrong post number");
      await reader.goto(`/posts/${postId}`);
      await card(reader, postId).getByText(text).waitFor();
      await reader.expectClean("the post is still up after a refused removal");

      await owner.goto("/take-it-down");
      const removed = await owner.write("POST", remove, () => clickTwice(row, "remove"));
      assert.equal(removed.status, 200, `removing: ${removed.text}`);
      await page.getByText("done: 1 posts hidden, 1 other copies deleted.").waitFor();
      await owner.goto("/take-it-down");
      await row.getByText("removed").first().waitFor();
      await row.getByText("1 posts hidden, 1 other copies deleted").waitFor();
      for (const name of ["remove", "decline"]) assert.equal(await row.getByRole("button", { name, exact: true }).count(), 0, `a decided request has no ${name} button`);
      await owner.expectClean("removing a post");
    });

    await expectGone(reader, postId);
    await reader.goto(`/posts/${copyId}`);
    await card(reader, copyId).getByText(copyText).waitFor();
    assert.equal(await card(reader, copyId).locator('img[src*="/attachments/"], img[src*="/api/attachments"]').count(), 0, "the copy lost its picture");
    await reader.goto(`/posts/${keptId}`);
    await card(reader, keptId).waitFor();
    await reader.expectClean("reading after the removal");

    const [{ rows: gifs }] = await changeRows(["SELECT status FROM gifs WHERE id = ?", gifId]);
    assert.deepEqual(gifs, [], "the same file is gone from the GIFs too");

    // The same file can't come back.
    await copier.goto("/");
    await copier.page.fill("#post-create-new-body", unique("trying it once more"));
    await copier.page.locator("form:has(#post-create-new-body) input[data-composer-input]").setInputFiles(picture);
    copier.allow({ method: "POST", path: /^\/api\/posts$/, status: 400 });
    const again = await copier.write("POST", /^\/api\/posts$/, () =>
      copier.page.click('form:has(#post-create-new-body) button:has-text("post message")'));
    assert.equal(again.status, 400, `the blocked file: ${again.text}`);
    assert.ok((await copier.errorLine()).length > 0, "the member is told why");
  } finally {
    for (const person of [poster, copier, reader, visitor, owner]) await person.close();
  }
});

test("the owner declines a request and the post stays up", async () => {
  const { person: poster } = await freshMember("tidd");
  const owner = await Person.open("owner-tid-decline", "owner");
  const reader = await Person.open("member_b", "member_b");
  try {
    const text = unique("a post that stays");
    const postId = await postAs(poster, text);
    await owner.run("take-it-down-decline", async () => {
      const id = await askForRemoval(reader, `/take-it-down?post=${postId}`, unique("Dee Cline"));
      await owner.goto("/take-it-down");
      const row = requestRow(owner, id);
      const declined = await owner.write("POST", new RegExp(`^/api/admin/take-it-down/${id}/decline$`), () => clickTwice(row, "decline"));
      assert.equal(declined.status, 200, `declining: ${declined.text}`);
      await row.getByText("declined").first().waitFor();
      await owner.goto("/take-it-down");
      await row.getByText("declined").first().waitFor();
      await row.getByText("decided by wempo_owner").waitFor();
      await owner.expectClean("declining a request");
      await reader.goto(`/posts/${postId}`);
      await card(reader, postId).getByText(text).waitFor();
      await reader.expectClean("the post of a declined request");
    });
  } finally {
    for (const person of [poster, reader, owner]) await person.close();
  }
});

test("a legal hold stops a post and an account from being deleted until it's released", async () => {
  const { person: member, username } = await freshMember("held");
  const owner = await Person.open("owner-holds", "owner");
  try {
    const text = unique("a post on hold");
    const postId = await postAs(member, text);
    await owner.run("legal-holds", async () => {
      const page = owner.page;
      const holds = page.locator(".take-it-down-holds");
      const HOLDS = /^\/api\/admin\/legal-holds$/;
      const hold = async (kind, target) => {
        await page.getByLabel("what to hold").selectOption({ label: kind });
        await page.getByLabel("post number or username").fill(target);
        return owner.write("POST", HOLDS, () => page.getByRole("button", { name: "put on hold" }).click());
      };
      await owner.goto("/take-it-down");
      owner.allow({ method: "POST", path: HOLDS, status: 404 });
      assert.equal((await hold("an account", unique("nobody"))).status, 404, "holding an account that isn't there");
      await page.locator(".take-it-down-owner").getByText("couldn't find that member.").waitFor();
      await owner.expectClean("a hold on nobody");

      const heldPost = await hold("a post", String(postId));
      assert.equal(heldPost.status, 201, `holding a post: ${heldPost.text}`);
      const postHold = holds.locator("li", { hasText: `post #${postId} by ${username}` });
      await postHold.waitFor();
      await owner.expectClean("holding a post");

      // The author can't delete it, is told so, and it stays.
      const deletePost = async () => {
        await member.goto(`/posts/${postId}`);
        await (await cardControl(member, postId, '[data-action="delete-post"]')).click();
        return member.write("DELETE", new RegExp(`^/api/posts/${postId}$`), () => member.page.click("#confirm-delete"));
      };
      member.allow({ method: "DELETE", path: new RegExp(`^/api/posts/${postId}$`), status: 409 });
      assert.equal((await deletePost()).status, 409, "deleting a held post");
      assert.equal(await member.errorLine(), "this can't be deleted right now. email the owner if you need help with it.");
      await member.goto(`/posts/${postId}`);
      await card(member, postId).getByText(text).waitFor();
      await member.expectClean("the held post is still there");

      // Now the account: the owner's own erase is refused too.
      const heldUser = await hold("an account", username);
      assert.equal(heldUser.status, 201, `holding an account: ${heldUser.text}`);
      await holds.locator("li", { hasText: `account ${username}` }).waitFor();
      const id = await userId(owner, username);
      const erasePath = new RegExp(`^/api/admin/users/${id}/erase$`);
      await owner.goto(`/users/${username}`);
      await page.locator("details.profile-erase summary").click();
      await page.fill("#profile-erase-confirm", username);
      owner.allow({ method: "POST", path: erasePath, status: 409 });
      const erased = await owner.write("POST", erasePath, () => page.click('form[data-form="admin-erase"] button[type=submit]'));
      assert.equal(erased.status, 409, `erasing a held account: ${erased.text}`);
      assert.equal(await owner.errorLine(), "this can't be deleted right now. email the owner if you need help with it.");

      // Releasing both (after a reload) lets the author delete it.
      await owner.goto("/take-it-down");
      for (const row of [postHold, holds.locator("li", { hasText: `account ${username}` })]) {
        const released = await owner.write("DELETE", /^\/api\/admin\/legal-holds\/\d+$/, () => clickTwice(row, "release"));
        assert.equal(released.status, 200, `releasing: ${released.text}`);
        await row.waitFor({ state: "detached" });
      }
      await owner.goto("/take-it-down");
      assert.equal(await holds.locator("li", { hasText: username }).count(), 0, "both holds are gone after a reload");
      await owner.expectClean("releasing the holds");
      const gone = await deletePost();
      assert.equal(gone.status, 200, `deleting after the release: ${gone.text}`);
      await member.expectClean("deleting the post after the release");
    });
  } finally {
    await member.close();
    await owner.close();
  }
});

test("the owner's queue and holds are nobody else's: no panel, and the server refuses", async () => {
  for (const who of ["admin_c", "member_a"]) {
    const person = await Person.open(who, who);
    await person.run("take-it-down-not-owner", async () => {
      // An admin can be a second responder and only the server knows, so an admin's page asks once. A member's never does.
      if (who === "admin_c") person.allow({ method: "GET", path: /^\/api\/admin\/take-it-down$/, status: 403 });
      await person.goto("/take-it-down");
      await person.page.locator('form[data-form="take-it-down"]').waitFor();
      assert.equal(await person.page.locator(".take-it-down-owner").count(), 0, `${who} gets no owner panel`);
      await expectRefused(person, [
        ["GET", "/api/admin/take-it-down"], ["GET", "/api/admin/legal-holds"],
        ["POST", "/api/admin/take-it-down/1/remove", { postIds: [] }], ["POST", "/api/admin/take-it-down/1/decline"],
        ["POST", "/api/admin/legal-holds", { kind: "user", target: "member_b" }], ["DELETE", "/api/admin/legal-holds/1"],
      ]);
    });
  }
});
