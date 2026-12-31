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

// The whole forum at once: reports nobody has to claim, a closed door that a
// passkey doesn't open either, a forum that closes itself, and the import command.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deskGo, openAdminDesk } from "./admin-kit.js";
import { openSettings, whoAmI } from "./account-kit.js";
import { BASE_URL, PASSWORD, Person, closeBrowser } from "./browser.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { DAY, asks, isTold, look, newMember, now, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { outside } from "./deep-server2-kit.js";
import { eventually, postAs, saves, uniquePicture } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("where claiming is off nobody can claim a report, and settling one works as ever", async () => {
  const [author, reporter, admin, owner] = [await newMember("noclaim"), await newMember("noclaimrep"), await openAdminDesk("/admin/reports"), await openOwner()];
  await withPeople("more-claiming", [admin, owner, author.person, reporter.person], async () => {
    const reason = unique("claim nothing");
    const post = await postAs(author.person, unique("reported"));
    await asks(reporter.person, "POST", `/api/posts/${post}/reports`, { reason }, 201);
    const [{ id }] = await look("SELECT id FROM reports WHERE reason = ?", reason);
    try {
      await asks(owner, "PUT", "/api/admin/settings", { key: "reviewable_claiming", value: "disabled" });
      await isTold(admin, 409, "report claiming is turned off.", "POST", `/api/admin/reports/${id}/claim`, {});
      await deskGo(admin, "/admin/reports");
      const card = admin.page.locator("article.report-card", { hasText: reason });
      await card.waitFor();
      assert.equal(await card.locator('[data-action="report-claim"]').count(), 0);
    } finally {
      await asks(owner, "PUT", "/api/admin/settings", { key: "reviewable_claiming", reset: true });
    }
    await asks(admin, "POST", `/api/admin/reports/${id}/claim`);
  });
});

test("a passkey opens nothing while the forum is being worked on", async () => {
  const [me, owner] = [await newMember("keyupkeep"), await openOwner()];
  await withPeople("more-upkeep", [me.person, owner], async () => {
    const { person } = me;
    const { page } = person;
    const devtools = await person.context.newCDPSession(page);
    await devtools.send("WebAuthn.enable");
    await devtools.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await openSettings(person, "twofactor");
    await page.fill("#passkey-add-password", PASSWORD);
    await page.fill("#passkey-add-name", "upkeep key");
    await saves(person, "adding a passkey", "POST", /^\/api\/me\/passkeys$/, () => page.locator("form:has(#passkey-add-password) button[type=submit]").click());
    await person.context.clearCookies();
    await person.goto("/signin");
    const button = page.locator('[data-action="passkey-sign-in"]').first();
    await button.waitFor();
    try {
      await asks(owner, "PUT", "/api/admin/maintenance", { enabled: true });
      person.allow({ method: "GET", path: /./, status: 503, maybe: true });
      person.allow({ method: "POST", path: /^\/api\/auth\/passkey$/, status: 503 });
      const no = await person.write("POST", /^\/api\/auth\/passkey$/, () => button.click());
      assert.equal(no.status, 503, no.text);
      await page.getByText("only the owner can sign in right now").first().waitFor();
    } finally {
      await asks(owner, "PUT", "/api/admin/maintenance", { enabled: false });
    }
    await person.goto("/signin");
    await saves(person, "signing in again", "POST", /^\/api\/auth\/passkey$/, () => page.locator('[data-action="passkey-sign-in"]').first().click());
    assert.equal(await whoAmI(person), me.username);
  });
});

test("the posts sent to other servers can't be taken back from a forum that needs signing in", async () => {
  const owner = await openOwner();
  await withPeople("more-recall", [owner], async () => {
    await asks(owner, "PUT", "/api/admin/settings", { key: "login_required", value: true });
    try {
      await isTold(owner, 409, "the fediverse switch has to be on", "POST", "/api/admin/fediverse/recall", {});
      assert.deepEqual(await look("SELECT key FROM site_settings WHERE key = 'fediverse.recall'"), []);
    } finally {
      await asks(owner, "PUT", "/api/admin/settings", { key: "login_required", reset: true });
    }
  });
});

test("when the forum closes itself, every page and program hears it's upkeep, and it opens again", async () => {
  const guest = await Person.open("more-closed");
  await withPeople("more-closed", [guest], async () => {
    await guest.goto("/about");
    const heard = () => guest.page.evaluate(async () => {
      const answer = await fetch("/api/posts", { cache: "no-store" });
      const { code, scene } = await answer.json();
      return [answer.status, answer.headers.get("retry-after"), code ?? null, scene ?? null];
    });
    const [before] = await look("SELECT active FROM automatic_maintenance_state WHERE id = 1");
    guest.allow({ method: "GET", path: /./, status: 503, maybe: true });
    try {
      await changeRows(["INSERT INTO automatic_maintenance_state (id, active) VALUES (1, 1) ON CONFLICT(id) DO UPDATE SET active = 1"]);
      await eventually("the forum is closed", async () => (await heard())[0] === 503);
      assert.deepEqual(await heard(), [503, "300", "maintenance_mode", "upkeep"]);
      const page = await outside("/about", { headers: { Accept: "text/html" } });
      assert.equal(page.status, 503);
      assert.match(page.text, /data-scene="upkeep"/);
    } finally {
      await changeRows(["UPDATE automatic_maintenance_state SET active = ? WHERE id = 1", Number(before?.active ?? 0)]);
    }
    await eventually("the forum is open", async () => (await outside("/api/posts")).status === 200);
    await guest.goto("/about");
    await guest.page.locator(".header-inner").waitFor();
  });
});

test("the import command: one file per import, an empty one is no file, and only its key opens the door", async () => {
  const owner = await openOwner();
  await withPeople("more-import-command", [owner], async () => {
    const PATH = "/api/admin/import/upload";
    const consent = { ownerOfForum: true, membersTold: true };
    const { key, jobId } = await asks(owner, "POST", `${PATH}/start`, { source: "phpbb", communityName: "command club", oldSiteUrl: "https://old.example/", consent, command: true }, 201);
    try {
      const said = async (fileBytes, withKey = key) => {
        const { status, text } = await outside(`${PATH}/attach`, { method: "POST", headers: { "X-Import-Key": withKey, "Content-Type": "application/json" }, body: JSON.stringify({ fileBytes }) });
        return [status, JSON.parse(text)];
      };
      const [empty, no] = await said(0);
      assert.deepEqual([empty, no.code], [400, "import_file"]);
      const [first, job] = await said(1000);
      assert.deepEqual([first, job.jobId, job.source, job.communityName, job.oldSiteUrl], [200, jobId, "phpbb", "command club", "https://old.example/"]);
      assert.equal((await said(1000))[0], 200, "the same file again");
      const [other, why] = await said(1001);
      assert.deepEqual([other, why.code], [409, "import_other_file"]);
      assert.ok([401, 403, 404].includes((await said(1000, "x".repeat(key.length)))[0]), "a made-up key");
    } finally {
      await asks(owner, "POST", "/api/admin/import/cancel", {});
    }
  });
});

test("the owner's own patterns cover the word and nothing beside it, spaces at the ends or not", async () => {
  const [me, owner] = [await newMember("patterned"), await openOwner()];
  await withPeople("more-patterns", [me.person, owner], async () => {
    const PATH = "/api/admin/filter";
    const before = await asks(owner, "GET", PATH);
    try {
      await asks(owner, "PUT", PATH, { words: "/\\s*zorbl[eo]\\s*/" });
      const read = async (body) => (await asks(me.person, "GET", `/api/posts/${await postAs(me.person, body)}`)).body;
      for (const [typed, seen] of [["a z0rble b", "a ###### b"], ["z0rblo", "######"], ["so many z0rblo", "so many ######"]]) assert.equal(await read(typed), seen);
    } finally {
      await asks(owner, "PUT", PATH, { words: before.words });
    }
  });
});

test("nobody decided in a day: the post and its picture go away by themselves, and declining brings both back", async () => {
  const [author, owner] = [await newMember("oneday"), await openOwner()];
  await withPeople("more-clock", [author.person, owner], async () => {
    const post = await postAs(author.person, unique("nobody looked"));
    const [picture, hash] = [randomUUID(), randomBytes(32).toString("hex")];
    await changeRows(
      ["INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'one', 'approved', ?)", picture, post, author.id, now(), hash],
      ["INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, unhex(?))", picture, uniquePicture().buffer.toString("hex")],
    );
    const { id } = await asks(author.person, "POST", "/api/take-it-down", {
      locations: `/posts/${post}`, actingFor: "self", goodFaith: true, signature: "Olive Oneday", contact: `${unique("day")}@example.com`, details: "",
    }, 201);
    await changeRows(["UPDATE ncii_requests SET hide_after = ?, alert_step = 1, next_alert_at = ? WHERE id = ?", now() - 5, now() + DAY, id]);
    const state = async () => {
      const [{ visibility }] = await look("SELECT visibility FROM posts WHERE id = ?", post);
      const gone = await look("SELECT hash FROM revoked_attachment_hashes WHERE hash = ?", hash);
      return [visibility, gone.length];
    };
    assert.deepEqual(await state(), ["public", 0]);
    await eventually("the clock hides it", async () => {
      await firstAnswer(`${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
      return (await state())[0] === "hidden";
    });
    assert.deepEqual(await state(), ["hidden", 1]);
    await asks(owner, "POST", `/api/admin/take-it-down/${id}/decline`, {});
    assert.deepEqual(await state(), ["public", 0]);
  });
});
