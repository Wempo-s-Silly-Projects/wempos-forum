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

// What goes into a post besides typing: a picture from the gallery, a pasted
// picture, a draft that survives a reload, and the full-size view of a
// picture. (member-posts-compose uploads to the gallery as a member.)
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person, STEP_MS } from "./browser.ts";
import { answering, card, eventually, expectStatus, postAs, saves, unique, uniquePicture } from "./kit.ts";

after(closeBrowser);

const COMPOSER = "form:has(#post-create-new-body)";

test("a gallery picture: the owner adds it, a member picks it, takes it off, and posts with it", async () => {
  const picture = uniquePicture("gallery.png");
  let gifId = "";
  const owner = await Person.open("owner", "owner");
  await owner.run("member-posts-gallery-add", async () => {
    const page = owner.page;
    await owner.goto("/");
    await page.locator(`${COMPOSER} [data-action="open-gif-picker"]`).click();
    await page.locator("#gif-picker[open]").waitFor();
    const chooser = page.waitForEvent("filechooser");
    await page.click('#gif-picker [data-action="choose-gif-upload"]');
    const added = await saves(owner, "the owner adds a gallery picture", "POST", /^\/api\/gifs$/, async () =>
      (await chooser).setFiles(picture));
    gifId = String((added.json() as { id: unknown }).id);
    await expectStatus(owner, "i've attached it for you!");
    await page.locator(`${COMPOSER} .gif-chip`).waitFor();
    await owner.expectClean("the added picture is attached");
  });

  const me = await Person.open("member_a", "member_a");
  await me.run("member-posts-gallery-pick", async () => {
    const page = me.page;
    const strip = page.locator(`${COMPOSER} [data-composer-strip="gifs"]`);
    const pick = async (): Promise<void> => {
      await page.locator(`${COMPOSER} [data-action="open-gif-picker"]`).click();
      await page.locator("#gif-picker[open]").waitFor();
      const thumb = page.locator(`#gif-picker .gif-grid-item[data-gif-id="${gifId}"]`);
      await thumb.click();
      assert.equal(await thumb.getAttribute("aria-pressed"), "true", "the picked picture shows as picked");
      await page.click('#gif-picker [data-action="confirm-gif-picker"]');
      await strip.locator(".gif-chip").waitFor();
    };
    await me.goto("/");
    await pick();
    await strip.locator('[data-action="remove-gif"]').click();
    await strip.locator(".gif-chip").waitFor({ state: "detached" });
    await me.expectClean("taking a gallery picture off");
    await pick();
    const body = `${unique("gif")} from the gallery`;
    await page.fill("#post-create-new-body", body);
    const made = await saves(me, "posting a gallery picture", "POST", /^\/api\/posts$/, () =>
      page.locator(COMPOSER).locator('button:has-text("post message")').click());
    const { id } = made.json() as { id: number };

    // It's approved already, so everybody sees it, full size too.
    const reader = await Person.open("member_b", "member_b");
    await reader.run("member-posts-gallery-read", async () => {
      await reader.goto(`/posts/${id}`);
      await card(reader, id).getByText(body).waitFor();
      const open = card(reader, id).locator('[data-action="expand-attachment"]');
      assert.equal(await open.count(), 1, "one picture, not two");
      await open.click();
      await reader.page.locator("#attachment-lightbox[open]").waitFor();
      await eventually("the full size picture loads", () => reader.page.locator("#attachment-lightbox-image").evaluate((image) => {
        const { complete, naturalWidth } = image as unknown as { complete: boolean; naturalWidth: number };
        return complete && naturalWidth > 0;
      }));
      await reader.page.keyboard.press("Escape");
      await reader.page.locator("#attachment-lightbox[open]").waitFor({ state: "detached" });
      await reader.expectClean("opening a picture full size");
    });
  });
});

test("a pasted picture waits for a yes, and only its sender sees it before review", async () => {
  const me = await Person.open("member_a", "member_a");
  await me.run("member-posts-paste", async () => {
    const page = me.page;
    await me.context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await me.goto("/");
    const form = page.locator(COMPOSER);
    const paste = async (): Promise<void> => {
      await page.evaluate(`(async (base64) => {
        const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
      })(${JSON.stringify(uniquePicture().buffer.toString("base64"))})`);
      await page.locator("#post-create-new-body").press("Control+V");
      await form.locator(".composer-pending-note", { hasText: "1 image ready to attach" }).waitFor();
    };
    await paste();
    await form.locator('[data-action="dismiss-pending-files"]').click();
    await form.locator(".composer-pending").waitFor({ state: "hidden" });
    assert.equal(await form.locator('[data-composer-strip="images"] .composer-file').count(), 0, "a dismissed picture is not attached");
    await me.expectClean("dismissing a pasted picture");
    await paste();
    await form.locator('[data-action="attach-pending-files"]').click();
    await form.locator('[data-composer-strip="images"] .composer-file').waitFor();
    const body = `${unique("paste")} with a pasted picture`;
    await page.fill("#post-create-new-body", body);
    const made = await saves(me, "posting a pasted picture", "POST", /^\/api\/posts$/, () =>
      form.locator('button:has-text("post message")').click());
    const { id } = made.json() as { id: number };
    await me.goto(`/posts/${id}`);
    await card(me, id).locator(".post-attachments img").waitFor();

    const reader = await Person.open("member_b", "member_b");
    await reader.run("member-posts-paste-reader", async () => {
      await reader.goto(`/posts/${id}`);
      await card(reader, id).getByText(body).waitFor();
      assert.equal(await card(reader, id).locator(".post-attachments img").count(), 0, "a picture waiting for review is not shown to others");
      await reader.expectClean("reading a post whose picture is waiting");
    });
  });
});

test("an unsent draft comes back after a reload, can be thrown away, and is gone once sent", async () => {
  const author = await Person.open("member_a", "member_a");
  const threadId = await postAs(author, `${unique("draft")} a thread for drafts`);
  await author.close();
  const me = await Person.open("member_b", "member_b");
  await me.run("member-posts-drafts", async () => {
    const page = me.page;
    const box = page.locator(`#reply-${threadId}-body`);
    const type = async (words: string): Promise<void> => {
      await box.fill(words);
      // The browser keeps the draft a moment after the last key. (Text, not a
      // function: these checks are typed without the browser's own globals.)
      await page.evaluate(`(async (text) => {
        const wait = (request) => new Promise((done, fail) => {
          request.onsuccess = () => done(request.result);
          request.onerror = () => fail(request.error);
        });
        const db = await wait(indexedDB.open("wempos-forum-drafts"));
        try {
          for (const end = Date.now() + ${STEP_MS}; Date.now() < end;) {
            const kept = await wait(db.transaction("drafts").objectStore("drafts").getAll());
            if (JSON.stringify(kept).includes(text)) return;
            await new Promise(requestAnimationFrame);
          }
          throw new Error("the draft was never kept");
        } finally {
          db.close();
        }
      })(${JSON.stringify(words)})`);
    };
    await me.goto(`/posts/${threadId}`);
    const first = unique("unsent");
    await type(first);
    await me.goto(`/posts/${threadId}`);
    await page.locator(".draft-notice").waitFor();
    assert.equal(await box.inputValue(), first, "the draft came back");
    await answering(me, [true], () => page.click(".draft-notice-discard"));
    assert.equal(await box.inputValue(), "", "thrown away");
    await me.goto(`/posts/${threadId}`);
    await box.waitFor();
    assert.equal(await box.inputValue(), "", "still gone after a reload");
    await me.expectClean("throwing a draft away");

    const second = unique("sent");
    await type(second);
    await saves(me, "sending a draft", "POST", new RegExp(`^/api/posts/${threadId}/replies$`), () =>
      page.locator(`form[data-form="reply"][data-post-id="${threadId}"] button[type=submit]`).click());
    await me.goto(`/posts/${threadId}`);
    await page.locator(".replies-list article.post-card", { hasText: second }).waitFor();
    assert.equal(await box.inputValue(), "", "a sent reply leaves no draft behind to send twice");
    await me.expectClean("after sending the draft");
  });
});
