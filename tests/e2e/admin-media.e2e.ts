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

// The media desk: what members send in waits for an admin. Post pictures,
// profile pictures, gallery GIFs, community emoji and profile CSS, each
// approved once and rejected once, with what other members see afterwards.
// Every picture is its own random dots: the forum remembers approved bytes.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Locator } from "playwright";
import { closeBrowser, Person } from "./browser.ts";
import { deskGo, memberId, openAdminDesk, seeStatus } from "./admin-kit.ts";
import { card, freshMember, postAs, refused, saves, unique, uniquePicture } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const COMPOSER = "form:has(#post-create-new-body)";
const DECISIONS = ["approve", "reject"] as const;
type Decision = (typeof DECISIONS)[number];

async function decide(admin: Person, what: string, decision: Decision, page: string, item: Locator, control: string, path: RegExp, message: string): Promise<void> {
  await deskGo(admin, page);
  await item.waitFor();
  await saves(admin, `${what}: ${decision}`, "POST", path, () => item.locator(control).click());
  await seeStatus(admin, message);
  await deskGo(admin, page);
  assert.equal(await item.count(), 0, `a decided ${what} has left the queue`);
}

async function together(people: readonly Person[], body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } finally {
    for (const person of people) await person.close();
  }
}

const loads = (image: Locator): Promise<boolean> => image.evaluate(async (node) => {
  const img = node as unknown as { decode(): Promise<void>; naturalWidth: number };
  await img.decode();
  return img.naturalWidth > 0;
});

test("post pictures: an approved one shows to everybody, a rejected one to nobody", async () => {
  const { person: member, username } = await freshMember("snap");
  const reader = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  await together([member, reader], () => admin.run("admin-media-pictures", async () => {
    for (const decision of DECISIONS) {
      const body = unique(`picture to ${decision}`);
      await member.goto("/");
      await member.page.fill("#post-create-new-body", body);
      await member.page.locator(`${COMPOSER} input[data-composer-input]`).setInputFiles(uniquePicture());
      const made = await saves(member, "posting a picture", "POST", /^\/api\/posts$/, () =>
        member.page.click(`${COMPOSER} button:has-text("post message")`));
      const { id } = made.json() as { id: number };
      const picture = card(reader, id).locator("img.post-attachment");
      const look = async (shown: number): Promise<void> => {
        await reader.goto(`/posts/${id}`);
        await card(reader, id).getByText(body).first().waitFor();
        assert.equal(await picture.count(), shown, "pictures another member sees");
        if (shown) assert.ok(await loads(picture), "the approved picture loads");
        await reader.expectClean("reading a post with a picture");
      };
      await look(0);
      await decide(admin, "post picture", decision, "/admin/media", admin.page.locator(".attachment-queue .attachment-card", { hasText: username }),
        `form[data-form="admin-attachment-${decision}"] button`, new RegExp(`^/api/admin/attachments/[0-9a-f-]{36}/${decision}$`),
        decision === "approve" ? "admin.msg.imageApproved" : "admin.msg.imageRejected");
      await look(decision === "approve" ? 1 : 0);
    }
  }));
});

test("profile pictures: rejecting keeps the old face, approving shows the new one", async () => {
  const { person: member, username } = await freshMember("face");
  const reader = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  await together([member, reader], () => admin.run("admin-media-avatars", async () => {
    const id = await memberId(member, username);
    for (const decision of ["reject", "approve"] as const) {
      await member.goto("/?settings=profile");
      await member.page.setInputFiles("#profile-avatar", uniquePicture());
      await saves(member, "uploading a profile picture", "POST", /^\/api\/me\/avatar$/, async () => {
        await member.page.click('form[data-form="avatar"] button[type=submit]');
        await member.page.locator(".profile2-crop-dialog button.primary").click();
      });
      await decide(admin, "profile picture", decision, "/admin/media", admin.page.locator(".avatar-card", { hasText: username }),
        `form[data-form="admin-avatar-${decision}"] button`, new RegExp(`^/api/admin/avatars/${id}/${decision}$`),
        decision === "approve" ? "admin.msg.avatarApproved" : "admin.msg.avatarRejected");
      await reader.goto(`/users/${username}`);
      await reader.page.getByRole("heading", { name: username }).first().waitFor();
      const face = reader.page.locator(`img[src*="/api/avatars/${id}"]`);
      if (decision === "approve") assert.ok(await loads(face.first()), "the approved face loads");
      else assert.equal(await face.count(), 0, "a rejected face shows to nobody");
      await reader.expectClean("looking at a profile picture");
      await member.goto(`/users/${username}`);
      await member.page.getByRole("heading", { name: username }).first().waitFor();
      assert.equal(await member.page.locator(".avatar-pending-badge").count(), 0, "nothing waits after the decision");
    }
  }));
});

test("gallery GIFs: approved ones are offered to everybody, rejected ones aren't", async () => {
  const { person: member, username } = await freshMember("gif");
  const reader = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  await together([member, reader], () => admin.run("admin-media-gifs", async () => {
    for (const decision of DECISIONS) {
      await member.goto("/");
      await member.page.click(`${COMPOSER} [data-action="open-gif-picker"]`);
      await member.page.locator("#gif-picker[open]").waitFor();
      const chooser = member.page.waitForEvent("filechooser");
      await member.page.click('#gif-picker [data-action="choose-gif-upload"]');
      const sent = await saves(member, "sending in a GIF", "POST", /^\/api\/gifs$/, async () => (await chooser).setFiles(uniquePicture()));
      const gifId = String((sent.json() as { id: unknown }).id);
      const offered = async (): Promise<number> => {
        await reader.goto("/");
        await reader.page.click(`${COMPOSER} [data-action="open-gif-picker"]`);
        await reader.page.locator("#gif-picker[open]").waitFor();
        await reader.settle();
        const count = await reader.page.locator(`#gif-picker .gif-grid-item[data-gif-id="${gifId}"]`).count();
        await reader.expectClean("opening the GIF picker");
        return count;
      };
      assert.equal(await offered(), 0, "a waiting GIF is offered to nobody else");
      await decide(admin, "GIF", decision, "/admin/media", admin.page.locator(".gif-review-card", { hasText: username }),
        `[data-action="gif-${decision}"]`, new RegExp(`^/api/admin/gifs/[^/]+/${decision}$`),
        decision === "approve" ? "admin.msg.gifApproved" : "admin.msg.gifRejected");
      assert.equal(await offered(), decision === "approve" ? 1 : 0, `a GIF after ${decision}`);
    }
  }));
});

test("community emoji: approved ones work in posts, rejected ones stay plain text", async () => {
  const { person: member } = await freshMember("emo");
  const admin = await openAdminDesk();
  await together([member], () => admin.run("admin-media-emoji", async () => {
    for (const decision of DECISIONS) {
      const name = unique(decision === "approve" ? "yay" : "nay");
      await member.goto("/?settings=fun");
      const form = member.page.locator(".community-emoji-form");
      await form.locator(".community-emoji-name").fill(name);
      await form.locator(".community-emoji-file").setInputFiles(uniquePicture());
      await saves(member, "sending in an emoji", "POST", /^\/api\/emoji$/, () => form.locator('button[type="submit"]').click());
      await member.page.locator(".community-emoji-mine", { hasText: `:${name}:` }).waitFor();
      await decide(admin, "emoji", decision, "/admin/media", admin.page.locator(".emoji-review-card", { hasText: `:${name}:` }),
        `[data-action="emoji-${decision}"]`, new RegExp(`^/api/admin/emoji/[^/]+/${decision}$`),
        decision === "approve" ? "admin.msg.emojiApproved" : "admin.msg.emojiRejected");
      // A reader with nothing remembered from before gets the current list.
      const postId = await postAs(member, `look :${name}: there`);
      const reader = await Person.open("member_b", "member_b");
      await reader.run(`admin-media-emoji-${decision}`, async () => {
        await reader.goto(`/posts/${postId}`);
        const painted = card(reader, postId).locator("img.emoji-custom");
        if (decision === "approve") assert.ok(await loads(painted.first()), "the approved emoji loads in a post");
        else {
          await card(reader, postId).getByText(`:${name}:`).first().waitFor();
          assert.equal(await painted.count(), 0, "a rejected emoji isn't painted");
        }
        await reader.expectClean("reading a post with an emoji");
      });
    }
  }));
});

test("profile CSS: approved it styles the profile for others, rejected it doesn't", async () => {
  const { person: member, username } = await freshMember("style");
  const reader = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  await together([member, reader], () => admin.run("admin-media-css", async () => {
    const id = await memberId(member, username);
    for (const decision of ["reject", "approve"] as const) {
      await member.goto("/?settings=profile");
      await member.page.fill("#profile-css-input", `p { letter-spacing: ${decision === "approve" ? 4 : 5}px; }`);
      await saves(member, "sending in CSS", "POST", /^\/api\/me\/css$/, () => member.page.click('[data-action="save-profile-css"]'));
      await decide(admin, "profile CSS", decision, "/admin/css", admin.page.locator(".css-queue-item", { hasText: username }),
        `[data-action="css-${decision}"]`, new RegExp(`^/api/admin/css/${id}/${decision}$`),
        decision === "approve" ? "admin.msg.cssApproved" : "admin.msg.cssRejected");
      await reader.goto(`/users/${username}`);
      await reader.page.getByRole("heading", { name: username }).first().waitFor();
      const sheet = reader.page.locator('link[href*="/profile.css"]');
      if (decision === "approve") await sheet.first().waitFor({ state: "attached" });
      else assert.equal(await sheet.count(), 0, "rejected CSS styles nothing");
      await reader.expectClean("looking at a styled profile");
    }
  }));
});

test("a plain member can't see or decide any media queue", async () => {
  const member = await Person.open("member_b", "member_b");
  await member.run("admin-media-refused", async () => {
    const id = await memberId(member, "member_a");
    const uuid = randomUUID();
    for (const [queue, item] of [["attachments", uuid], ["avatars", id], ["gifs", uuid], ["emoji", 1], ["css", id]] as const) {
      await refused(member, `reading ${queue}`, "GET", `/api/admin/${queue}`, {}, 403);
      for (const decision of DECISIONS) await refused(member, `${decision} in ${queue}`, "POST", `/api/admin/${queue}/${item}/${decision}`, {}, 403);
    }
    assert.equal((await callAs(member, "GET", "/api/session")).status, 200, "still signed in");
  });
});
