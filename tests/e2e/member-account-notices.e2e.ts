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

// What a member sees of moderation: a warning they must read before they can
// post again, a removal notice, their history, and appeals with either end.
// The cases themselves are set up by an admin through the API.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy } from "./account-kit.ts";
import { closeBrowser, type Person } from "./browser.ts";
import { freshMember, postAs, refused, saves } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const openCase = async (admin: Person, body: Record<string, unknown>): Promise<string> => {
  const made = await callAs(admin, "POST", "/api/admin/cases", body);
  assert.equal(made.status, 201, `setup case: ${JSON.stringify(made)}`);
  return String((made.data as { case: { id: string | number } }).case.id);
};
const decide = async (admin: Person, username: string, verdict: "approve" | "deny", words: string): Promise<void> => {
  const queue = await callAs(admin, "GET", "/api/admin/appeals");
  const mine = (queue.data as { appeals: { id: number; username: string; body: string; status: string }[] }).appeals
    .find((appeal) => appeal.username === username && appeal.status === "pending");
  assert.equal(mine?.body, words, "the appeal an admin reads");
  const done = await callAs(admin, "POST", `/api/admin/appeals/${mine?.id}/${verdict}`);
  assert.equal(done.status, 200, JSON.stringify(done));
};

test("a warned member can't post until they say they understand, and may appeal it once", async () => {
  const { person, username } = await freshMember("warn");
  await person.run("warning", async () => {
    const page = person.page;
    let caseId = "";
    await seenBy("admin_c", "warning-case", async (admin) => {
      caseId = await openCase(admin, {
        username, outcome: "warning", moderatorNote: "please slow down",
        infractions: [{ reason: "spam", severity: "light" }],
      });
    });
    await person.goto("/");
    const notice = page.locator(`#mod-notices .mod-notice[data-case-id="${caseId}"]`);
    await notice.filter({ hasText: say("modnotice.warningTitle") }).waitFor();
    const text = await notice.innerText();
    assert.ok(text.includes(say("modnotice.reason.spam")) && text.includes("please slow down"), text);
    await refused(person, "posting with an unread warning", "POST", "/api/posts", { body: "but I want to" }, 403);
    await seenBy("member_a", "warning-other", async (other) => {
      await refused(other, "answering somebody else's warning", "POST", `/api/me/cases/${caseId}/acknowledge`, {}, 404);
    });

    await saves(person, "understanding a warning", "POST", new RegExp(`^/api/me/cases/${caseId}/acknowledge$`), () =>
      notice.getByRole("button", { name: say("modnotice.understand") }).click());
    await notice.waitFor({ state: "detached" });
    await person.goto("/");
    await page.locator("article.post-card").first().waitFor();
    assert.equal(await notice.count(), 0, "the warning is back after a reload");
    await postAs(person, `a calmer thread ${username}`);

    await openSettings(person, "moderation");
    const row = page.locator(".mod-history .mod-history-item", { hasText: caseId });
    await row.locator("textarea").fill("that was my cat");
    await saves(person, "appealing a warning", "POST", new RegExp(`^/api/me/cases/${caseId}/appeal$`), () => row.locator("button[type=submit]").click());
    await row.filter({ hasText: say("modnotice.appealSent") }).waitFor();
    await openSettings(person, "moderation");
    await row.filter({ hasText: say("modnotice.appealPending") }).waitFor();
    assert.equal(await row.locator("form").count(), 0, "a second appeal is offered");
    await refused(person, "a second appeal", "POST", `/api/me/cases/${caseId}/appeal`, { body: "and my dog" }, 409);
    await seenBy("admin_c", "warning-deny", (admin) => decide(admin, username, "deny", "that was my cat"));
    await openSettings(person, "moderation");
    await row.filter({ hasText: say("appeals.denied") }).waitFor();
    await person.expectClean("the history after a denied appeal");
  });
});

test("a member sees what was removed, appeals it, and gets the thread back", async () => {
  const { person, username } = await freshMember("gone");
  await person.run("removal", async () => {
    const page = person.page;
    const body = `a thread somebody disliked ${username}`;
    const threadId = await postAs(person, body);
    let caseId = "";
    await seenBy("admin_c", "removal-case", async (admin) => {
      caseId = await openCase(admin, {
        username, outcome: "removal", removeContent: true,
        infractions: [{ reason: "advertising", severity: "light", contentKind: "post", contentId: threadId }],
      });
    });
    const feedHas = async (): Promise<boolean> => {
      let count = 0;
      await seenBy(null, "removal-feed", async (visitor) => {
        await visitor.goto("/");
        await visitor.page.locator("article.post-card").first().waitFor();
        count = await visitor.page.locator(`article.post-card[data-post-id="${threadId}"]`).count();
        await visitor.expectClean("the feed around a removal");
      });
      return count > 0;
    };
    assert.equal(await feedHas(), false, "the removed thread is still in the feed");

    await person.goto("/");
    const notice = page.locator(`#mod-notices .mod-notice[data-case-id="${caseId}"]`);
    await notice.filter({ hasText: say("modnotice.removalTitle") }).waitFor();
    await notice.locator(".mod-case-snapshot", { hasText: body }).waitFor();
    await postAs(person, `a removal doesn't stop me ${username}`);
    await notice.locator("textarea").fill("it was a joke");
    await saves(person, "appealing a removal", "POST", new RegExp(`^/api/me/cases/${caseId}/appeal$`), () => notice.locator("form button[type=submit]").click());
    await notice.filter({ hasText: say("modnotice.appealPending") }).waitFor();
    await saves(person, "putting the notice away", "POST", new RegExp(`^/api/me/cases/${caseId}/seen$`), () =>
      notice.getByRole("button", { name: say("modnotice.gotIt") }).click());
    await notice.waitFor({ state: "detached" });
    await person.goto("/");
    await page.locator("article.post-card").first().waitFor();
    assert.equal(await notice.count(), 0, "a notice that was put away is back");

    await seenBy("admin_c", "removal-approve", (admin) => decide(admin, username, "approve", "it was a joke"));
    await openSettings(person, "moderation");
    await page.locator(".mod-history .mod-history-item", { hasText: caseId }).filter({ hasText: say("modnotice.status.overturned") }).waitFor();
    assert.equal(await feedHas(), true, "the thread isn't back after a won appeal");
    await person.expectClean("the history after a won appeal");
  });
});
