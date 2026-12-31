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

// The settings that keep an account safe, drawn on their own with the forum's
// answers played: two-step sign-in, backup codes, passkeys, API keys, devices,
// the recovery email, handing the forum over, and moving to Accounts v2.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { switchOn } from "./deep-page1-kit.js";
import { draw, fills, isRefused, isSaid, lastSent, lists, onAPlayedPage, press, pretendUser, says, sentOf } from "./deep-page2-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const PASSWORD = "a long enough password";
const main = (page) => page.locator("#main-content");
const MEMBER = { id: 9, username: "safe_one", role: "member", totpEnabled: false };
const goesAway = (locator, what) => eventually(what, async () => await locator.count() === 0);

test("two-step sign-in: the chosen kind of code, a picture to scan, and codes shown until they're put away", async () => {
  await onAPlayedPage("page2-two-step", ({ path }) => ({
    "/api/me/totp/setup": { secret: "ABCDEFGH", otpauth: "otpauth://totp/forum:safe_one?secret=ABCDEFGH" },
    "/api/me/totp/confirm": { totpEnabled: true }, "/api/me/totp/disable": { totpEnabled: false }, "/api/me/totp/backups/generate": { codes: ["one-1", "two-2"] },
  })[path], async (page, asked) => {
    const box = main(page).locator("[data-totp-panel]");
    for (const [ticked, algorithm] of [[false, "SHA1"], [true, "SHA256"]]) {
      await draw(page, "members/two-step", "twoStepPanel", false);
      await says(box.locator("h2"), say("twofa.title"));
      await box.locator("#totp-setup-password").fill(PASSWORD);
      await box.locator("#totp-setup-sha256").setChecked(ticked);
      await press(box, say("twofa.enable"));
      await isSaid(page, say("twofa.setupMessage"));
      await box.locator("#totp-confirm-code").waitFor();
      assert.deepEqual(lastSent(asked), ["POST /api/me/totp/setup", { currentPassword: PASSWORD, algorithm }]);
    }
    assert.deepEqual(await box.locator("input[readonly]").evaluateAll((all) => all.map(({ value }) => value)), ["ABCDEFGH", "otpauth://totp/forum:safe_one?secret=ABCDEFGH"]);
    const picture = await box.locator("svg.totp-qr").evaluate((svg) => {
      const [, , width, height] = svg.getAttribute("viewBox").split(" ").map(Number);
      return { width, height, dots: svg.querySelector("path").getAttribute("d") };
    });
    assert.equal(picture.width, picture.height);
    assert.ok((picture.width - 8 - 17) % 4 === 0, "a QR code's size with four dots of white around it");
    assert.ok(picture.dots.startsWith("M4 4h1v1h-1z"), "the first dot is where the white edge ends");
    await box.locator("#totp-confirm-code").fill("123456");
    await press(box, say("twofa.confirmButton"));
    await isSaid(page, say("twofa.nowOn"));
    assert.deepEqual(lastSent(asked), ["POST /api/me/totp/confirm", { code: "123456" }]);

    await draw(page, "members/two-step", "twoStepPanel", true);
    await box.locator("#totp-disable-code").fill(" 654321 ");
    await press(box, say("twofa.disable"));
    await isSaid(page, say("twofa.nowOff"));
    assert.deepEqual(lastSent(asked), ["POST /api/me/totp/disable", { code: "654321" }]);

    const codes = main(page).locator("[data-backup-panel]");
    const left = codes.locator(".backup-codes-left");
    for (const [count, level, words] of [[0, "none", say("account.backupNone")], [3, "low", `${say("account.backupLeft", { count: 3 })} ${say("account.backupLow")}`], [4, "ok", say("account.backupLeft", { count: 4 })]]) {
      await draw(page, "members/two-step", "backupPanel");
      await codes.evaluate(async (node, number) => { (await import("/js/members/two-step.js")).showCodesLeft(node, number); }, count);
      await says(left, words, `${count} codes`);
      assert.equal(await left.getAttribute("data-level"), level);
    }
    await press(codes, say("twofa.generateAsk"));
    await goesAway(left, "the count makes way for the question");
    await fills(codes, { "#totp-backups-password": PASSWORD, "#totp-backups-code": " 111222 " });
    await press(codes, say("twofa.generate"));
    await says(codes.locator(".backup-codes"), "one-1\ntwo-2");
    assert.deepEqual(lastSent(asked)[1], { currentPassword: PASSWORD, code: "111222" });
    await press(codes, say("common.done"));
    await goesAway(codes, "done draws the page again, without the codes");
  });
});

test("passkeys: yours with their day, a new one with its name, one taken off, and signing in with one", async () => {
  let keys = [{ id: 4, name: "blue key", createdAt: 1_767_700_800 }];
  const wish = { challenge: "YWJjZGVmZ2hpamtsbW5vcA", rp: { name: "forum" }, user: { id: "OQ", name: "safe_one", displayName: "safe_one" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }], authenticatorSelection: { residentKey: "required" } };
  await onAPlayedPage("page2-passkeys", ({ method, path }) => {
    if (path === "/api/me/passkeys/options") return wish;
    if (path === "/api/me/passkeys" && method === "POST") { keys = [{ id: 5, name: "new key", createdAt: 1_767_700_800 }, ...keys]; return {}; }
    if (path === "/api/me/passkeys") return { passkeys: keys };
    if (path.startsWith("/api/me/passkeys/")) { keys = keys.filter(({ id }) => `/api/me/passkeys/${id}` !== path); return {}; }
    if (path === "/api/auth/passkey/options") return { challenge: wish.challenge };
    if (path === "/api/auth/passkey") return [401, { error: "not this one" }];
    return undefined;
  }, async (page, asked, person) => {
    const devtools = await person.context.newCDPSession(page);
    await devtools.send("WebAuthn.enable");
    await devtools.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const box = main(page).locator("[data-passkey-panel]");
    const rows = box.locator(".passkey-item");
    await pretendUser(page, { ...MEMBER, totpEnabled: true });
    await draw(page, "members/passkeys", "passkeyPanel");
    await lists(rows.locator(".passkey-name"), ["blue key"], "one passkey");
    await says(rows.locator(".muted"), say("security.passkeyAddedOn", { date: "1/6/2026" }));
    await fills(box, { "#passkey-add-password": PASSWORD, "#passkey-add-code": "123456", "#passkey-add-name": "new key" });
    await press(box, say("security.passkeyAdd"));
    await isSaid(page, say("security.passkeyAdded"));
    await lists(rows.locator(".passkey-name"), ["new key", "blue key"], "with the new one");
    const [first, [address, made]] = sentOf(asked);
    assert.deepEqual(first, ["POST /api/me/passkeys/options", { currentPassword: PASSWORD, code: "123456" }]);
    assert.deepEqual([address, made.name, made.response.type], ["POST /api/me/passkeys", "new key", "public-key"]);
    assert.equal(await box.locator("#passkey-add-password").inputValue(), "", "the form is empty again");
    await press(rows.first(), say("security.passkeyRemove"));
    await lists(rows.locator(".passkey-name"), ["blue key"], "after taking one off");
    await isSaid(page, say("security.passkeyRemoved"));
    await press(rows.first(), say("security.passkeyRemove"));
    await lists(box.locator(".passkey-list li"), [say("security.passkeyNone")], "none left");

    await pretendUser(page, MEMBER);
    await draw(page, "members/passkeys", "passkeyPanel");
    await box.locator("#passkey-add-password").waitFor();
    assert.equal(await box.locator("#passkey-add-code").count(), 0, "no code without two steps");
    await pretendUser(page, null);
    await draw(page, "members/passkeys", "passkeySignIn");
    const come = main(page).locator(".passkey-sign-in");
    await come.click();
    await isRefused(page, "not this one");
    assert.deepEqual([lastSent(asked)[0], lastSent(asked)[1].response.id], ["POST /api/auth/passkey", made.response.id]);
    await eventually("the button works again", () => come.isEnabled());
    await page.evaluate(() => { delete globalThis.PublicKeyCredential; });
    await draw(page, "members/passkeys", "passkeyPanel");
    await says(box.locator("p").last(), say("security.passkeyUnsupported"));
    assert.equal(await box.locator("form").count(), 0);
  });
});

test("webhooks: added with what was ticked, the secret shown once, tested, switched off and deleted", async () => {
  const address = "https://bot.example/hook";
  let webhooks = [];
  let answer = { ok: false, status: 500 };
  await onAPlayedPage("page2-webhooks", ({ method, path }) => {
    if (!path.startsWith("/api/webhooks")) return undefined;
    if (path === "/api/webhooks/7/test") return answer;
    if (method === "POST") { webhooks = [{ id: 7, url: address, events: ["mention.created"], isOff: false }]; return { id: 7, secret: "whsec_made_up" }; }
    if (method === "DELETE") { webhooks = []; return {}; }
    return { webhooks, max: 1, events: ["post.created", "reply.created", "mention.created"] };
  }, async (page, asked) => {
    await draw(page, "members/security", "webhooksPanel");
    assert.equal(await main(page).locator(".panel").count(), 0, "nothing while the feature is off");
    await switchOn(page, "webhooks");
    await draw(page, "members/security", "webhooksPanel");
    const box = main(page).locator(".webhooks-panel");
    const row = box.locator(".api-key");
    const status = box.locator(".api-keys-status");
    await lists(box.locator(".api-keys-scope"), [say("boardWatch.first"), say("feed.repliesTitle"), say("notifPrefs.kindMention")], "what there is to hear about");
    assert.equal(await box.locator(".api-keys-scope input:checked").count(), 0, "nothing is ticked for you");
    await box.locator(".api-keys-name").fill(address);
    await box.locator(".api-keys-scope input").nth(2).check();
    await press(box, say("common.save"));
    await box.locator(".api-keys-token").waitFor();
    assert.equal(await box.locator(".api-keys-token").inputValue(), "whsec_made_up");
    assert.deepEqual(lastSent(asked), ["POST /api/webhooks", { url: address, events: ["mention.created"] }]);
    await says(row.locator("code"), address);
    assert.equal(await box.locator("form").isVisible(), false, "no room for a second one");
    await press(row, say("webhooks.test"));
    await says(status, say("webhooks.failed", { status: 500 }));
    webhooks = [{ ...webhooks[0], isOff: true }];
    await press(row, say("webhooks.test"));
    await says(row.locator("strong"), say("webhooks.off"));
    webhooks = [{ ...webhooks[0], isOff: false }];
    answer = { ok: true, status: 204 };
    await press(row, say("webhooks.test"));
    await says(status, say("webhooks.arrived"));
    await press(row, say("common.delete"));
    await eventually("it's gone, and there's room again", async () => (await row.count()) === 0 && box.locator("form").isVisible());
  });
});

test("API keys: made with the ticked rights, shown once, used or not, and deleted; the other devices", async () => {
  let keys = [{ id: 3, name: "old script", prefix: "aaaa", lastUsedAt: "2026-02-03T12:00:00Z" }, { id: 4, name: "never ran", prefix: "bbbb", lastUsedAt: null }];
  let refuses = false;
  await onAPlayedPage("page2-api-keys", ({ method, path }) => {
    if (path === "/api/me/sessions/sign-out-others") return { signedOut: 2 };
    if (!path.startsWith("/api/api-keys")) return undefined;
    if (refuses && method !== "GET") return [409, { error: "too many keys" }];
    if (method === "POST") { keys = [{ id: 5, name: "bot", prefix: "cccc", lastUsedAt: null }, ...keys]; return { token: "wk_cccc_whole" }; }
    if (method === "DELETE") { keys = keys.filter(({ id }) => path !== `/api/api-keys/${id}`); return {}; }
    return { keys, max: 5, scopes: ["whoami", "unread", "later"] };
  }, async (page, asked) => {
    await draw(page, "members/security", "apiKeysPanel");
    assert.equal(await main(page).locator(".panel").count(), 0, "nothing while the feature is off");
    await switchOn(page, "user-api-keys");
    await draw(page, "members/security", "apiKeysPanel");
    const box = main(page).locator(".api-keys-panel");
    const rows = box.locator(".api-key");
    await lists(rows.locator(".muted"), [say("apiKeys.lastUsed", { when: "2/3/2026" }), say("apiKeys.neverUsed")], "when they were used");
    await lists(rows.locator("code"), ["wk_aaaa…", "wk_bbbb…"], "how they start");
    await lists(box.locator(".api-keys-scope"), [say("apiKeys.scope.whoami"), say("apiKeys.scope.unread"), "later"], "the rights");
    assert.equal(await box.locator(".api-keys-reveal").isVisible(), false);
    await box.locator(".api-keys-name").fill("bot");
    assert.deepEqual(await box.locator(".api-keys-scope input").evaluateAll((boxes) => boxes.map(({ checked }) => checked)), [true, true, false], "what writes isn't ticked for you");
    await box.locator(".api-keys-scope input").nth(1).uncheck();
    await box.locator(".api-keys-scope input").nth(2).check();
    await press(box, say("apiKeys.create"));
    await box.locator(".api-keys-token").waitFor();
    assert.equal(await box.locator(".api-keys-token").inputValue(), "wk_cccc_whole");
    assert.deepEqual(lastSent(asked), ["POST /api/api-keys", { name: "bot", scopes: ["whoami", "later"] }]);
    await lists(rows.locator("strong"), ["bot", "old script", "never ran"], "the keys");
    await says(box.locator(".api-keys > p.muted").first(), say("apiKeys.count", { count: 3, max: 5 }));
    assert.equal(await box.locator(".api-keys-name").inputValue(), "");
    await press(rows.nth(1), say("common.delete"));
    await lists(rows.locator("strong"), ["bot", "never ran"], "one less");
    refuses = true;
    await press(rows.first(), say("common.delete"));
    await says(box.locator(".api-keys-status"), "too many keys");
    await eventually("it can be tried again", () => rows.first().getByRole("button").isEnabled());

    const showDevices = async (count) => {
      await draw(page, "members/security", "devicesPanel");
      await main(page).locator(".sessions-panel").evaluate(async (node, others) => { (await import("/js/members/security.js")).showDevices(node, others); }, count);
    };
    const [count, button] = [main(page).locator(".sessions-count"), main(page).getByRole("button", { name: say("account.sessionsSignOut") })];
    await showDevices(0);
    await says(count, say("account.sessionsNone"));
    assert.equal(await button.count(), 0, "nobody to sign out, no button");
    await showDevices(2);
    await says(count, say("account.sessionsCount", { count: 2 }));
    await button.click();
    await says(count, say("account.sessionsDone", { count: 2 }));
    await eventually("the button is gone", async () => await button.count() === 0);
  });
});

test("the recovery email: what's set, what waits, changing and removing it; and a new password", async () => {
  let answer = { available: true, twoFactor: true, email: "old@example.org", pending: { email: "new@example.org" } };
  await onAPlayedPage("page2-recovery", ({ method, path }) => {
    if (path === "/api/me/password") return {};
    if (path !== "/api/me/email") return undefined;
    if (method === "GET") return answer;
    answer = method === "DELETE" ? { available: true, twoFactor: false, email: null } : answer;
    return method === "POST" ? { pending: { email: "third@example.org" } } : {};
  }, async (page, asked) => {
    await draw(page, "members/security", "recoveryPanel");
    const box = main(page).locator(".recovery-email-panel");
    await says(box.locator(".recovery-email-status"), `${say("recoveryEmail.current", { email: "old@example.org" })} ${say("recoveryEmail.pending", { email: "new@example.org" })}`);
    await fills(box, { "#recovery-email-address": "third@example.org", "#recovery-email-password": PASSWORD, "#recovery-email-code": "123456" });
    await box.locator("#recovery-email-consent").check();
    await press(box, say("recoveryEmail.save"));
    await isSaid(page, say("recoveryEmail.sent", { email: "third@example.org" }));
    assert.deepEqual(lastSent(asked), ["POST /api/me/email", { email: "third@example.org", consent: true, currentPassword: PASSWORD, code: "123456" }]);
    const remove = box.locator(".recovery-email-remove");
    await fills(remove, { "#recovery-email-remove-password": PASSWORD, "#recovery-email-remove-code": "654321" });
    await press(remove, say("recoveryEmail.remove"));
    await isSaid(page, say("recoveryEmail.removed"));
    assert.deepEqual(lastSent(asked), ["DELETE /api/me/email", { currentPassword: PASSWORD, code: "654321" }]);
    await says(box.locator(".recovery-email-status"), say("recoveryEmail.none"));
    assert.equal(await remove.count(), 0, "nothing left to remove");
    assert.equal(await box.locator("[name=code]").count(), 0, "no code without two-step sign-in");
    answer = { available: false };
    await draw(page, "members/security", "recoveryPanel");
    await says(box.locator(".recovery-email-body"), say("errors.emailUnavailable"));

    await draw(page, "members/security", "passwordPanel");
    await fills(main(page), { "#current-password": PASSWORD, "#new-password": `${PASSWORD} two` });
    await press(main(page), say("feed.updatePassword"));
    await isSaid(page, say("profile.passwordChanged"));
    assert.deepEqual(lastSent(asked), ["PATCH /api/me/password", { currentPassword: PASSWORD, newPassword: `${PASSWORD} two` }]);
    assert.equal(new URL(page.url()).pathname, "/");
  });
});

test("handing the forum over: who sees what, and the way back in", async () => {
  const until = "2026-05-06T12:00:00Z";
  let offer = null;
  let refuses = false;
  await onAPlayedPage("page2-ownership", ({ path }) => {
    if (path === "/api/ownership") return { offer };
    if (path === "/api/auth/owner-recovery") return { username: "wempo_owner" };
    if (!path.startsWith("/api/ownership/")) return undefined;
    return refuses ? [403, { error: "switch it on first", code: "staff_2fa_required" }] : {};
  }, async (page, asked) => {
    const box = main(page).locator(".ownership-panel");
    const show = (role, totpEnabled) => draw(page, "members/ownership", "ownershipPanel", { id: 3, role, totpEnabled });
    for (const [role, two] of [["member", true], ["admin", false], ["admin", true]]) {
      await show(role, two);
      assert.equal(await box.count(), 0, `${role} without an offer`);
    }
    await show("owner", false);
    await says(box.locator(".muted"), say("ownership.needsTwoStep"));
    assert.equal(await box.getByRole("link", { name: say("ownership.setUpTwoStep") }).getAttribute("href"), "/?settings=twofactor");

    await show("owner", true);
    await says(box.locator(".muted").first(), say("ownership.offerNote"));
    refuses = true;
    await fills(box, { "#ownership-heir": " heir_one ", "#ownership-offer-password": PASSWORD, "#ownership-offer-code": "123456" });
    for (let turn = 0; turn < 2; turn += 1) {
      await press(box, say("ownership.offer"));
      await isRefused(page, "switch it on first");
      await box.locator(".ownership-two-step").waitFor();
      assert.equal(await box.locator(".ownership-two-step").count(), 1, "the link comes once");
    }
    refuses = false;
    await press(box, say("ownership.offer"));
    await isSaid(page, say("ownership.offered", { name: "heir_one" }));
    assert.deepEqual(lastSent(asked), ["POST /api/ownership/offer", { username: "heir_one", currentPassword: PASSWORD, code: "123456" }]);

    offer = { to: { username: "heir_one" }, from: { username: "wempo_owner" }, expiresAt: until };
    await show("owner", true);
    await says(box.locator(".muted"), say("ownership.waiting", { name: "heir_one", date: "May 6, 2026" }));
    await press(box, say("ownership.takeBack"));
    await isSaid(page, say("ownership.gone"));
    assert.equal(lastSent(asked)[0], "POST /api/ownership/cancel");
    await show("admin", true);
    await says(box.locator(".muted"), say("ownership.invited", { name: "wempo_owner", date: "May 6, 2026" }));
    await box.getByRole("button", { name: say("ownership.decline") }).waitFor();
    await fills(box, { "#ownership-accept-password": PASSWORD, "#ownership-accept-code": "222333" });
    await press(box, say("ownership.accept"));
    await isSaid(page, say("ownership.accepted"));
    assert.deepEqual(lastSent(asked), ["POST /api/ownership/accept", { currentPassword: PASSWORD, code: "222333" }]);
  });
});

test("moving to Accounts v2: the days that are left, the last day, and the bar that goes when it's done", async () => {
  // The last second before March 2 where the forum lives.
  const deadline = Date.parse("2030-03-02T05:00:00Z") / 1000;
  await onAPlayedPage("page2-upgrade", ({ path }) => ({ "/api/me/accounts-v2/upgrade": {}, "/api/me/cases": { cases: [] } })[path], async (page, asked) => {
    const bar = page.locator(".accounts-v2-banner");
    const box = main(page).locator(".accounts-v2-panel");
    const showBar = (status) => page.evaluate(async (what) => { (await import("/js/members/account.js")).showUpgradeBanner(what); }, status);
    await showBar({ version: 2, deadline });
    assert.equal(await bar.count(), 0, "nothing for somebody who moved");
    const soon = await page.evaluate(() => Math.round(Date.now() / 1000) + 2.5 * 86_400);
    const day = await page.evaluate((end) => new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "America/New_York" }).format(end * 1000 - 1000), soon);
    await showBar({ version: 1, deadline: soon });
    await says(bar.locator("> span"), say("accountsV2.bannerCountdown", { date: day, count: 3 }));
    await showBar({ version: 1, deadline: soon });
    assert.equal(await bar.count(), 1);
    await press(bar, say("accountsV2.dismiss"));
    await goesAway(bar, "put away");
    await showBar({ version: 1, deadline: 1000 });
    await says(bar.locator("> span"), say("accountsV2.bannerLimited"));

    await draw(page, "members/account", "upgradePanel", { version: 1, deadline });
    await says(box.locator("h2 + p"), say("accountsV2.panelNote", { date: "March 1, 2030" }));
    await says(box.locator(".accounts-v2-perk-badge"), say("accountsV2.perkBadge", { date: "March 1, 2030" }));
    await fills(box, { "#accounts-v2-current": PASSWORD, "#accounts-v2-new": `${PASSWORD} two` });
    await press(box, say("accountsV2.upgradeButton"));
    await isSaid(page, say("accountsV2.upgraded"));
    assert.deepEqual(lastSent(asked)[1], { currentPassword: PASSWORD, newPassword: `${PASSWORD} two` });
    assert.equal(await bar.count(), 0, "the bar went with it");
    await draw(page, "members/account", "upgradePanel", { version: 1, deadline: 1000, deadlinePassed: true });
    await says(box.locator("h2 + p"), say("accountsV2.panelNoteLate"));
    assert.equal(await box.locator(".accounts-v2-perk-badge").count(), 0, "too late for the badge");
    await draw(page, "members/account", "upgradePanel", { version: 2, deadline });
    await says(box.locator("h2 + p"), say("accountsV2.panelDone"));
    assert.equal(await box.locator("form").count(), 0);

    const visit = () => page.evaluate(async (accountsV2) => {
      await (await import("/js/members/index.js")).default.onSession({ id: 9, username: "safe_one", accountsV2 });
    }, { version: 1, deadline: soon });
    await visit();
    await press(bar, say("accountsV2.dismiss"));
    await visit();
    assert.equal(await bar.count(), 0, "put away for the rest of the visit");
  });
});

test("taking your data with you: posts and replies apart, pictures with their ending, and a word about lost ones", async () => {
  const [here, gone] = ["0a1b2c3d-1111-4222-8333-444455556666", "0a1b2c3d-1111-4222-8333-444455557777"];
  const data = {
    profile: { id: 9, username: "safe_one", avatarStatus: "approved" }, settings: { a: 1 }, uploads: [{ id: here, mime: "image/webp" }, { id: gone, mime: "image/png" }, { id: "../x", mime: "image/png" }],
    posts: [{ id: 1, body: "a post", parentId: null }, { id: 2, body: "a reply", parentId: 1 }],
  };
  await onAPlayedPage("page2-export", ({ path }) => {
    if (path === "/api/me/export") return data;
    if (path === "/api/me/delete") return {};
    return path === `/api/attachments/${gone}` ? [404, { error: "gone" }] : undefined;
  }, async (page, asked) => {
    for (const [address, type] of [[`/api/attachments/${here}`, "image/webp"], ["/api/avatars/9", "image/png"]]) await page.route(`**${address}`, (route) => route.fulfill({ contentType: type, body: "picture" }));
    await draw(page, "members/account", "exportPanel");
    const button = main(page).locator(".data-export-panel button");
    const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
    assert.equal(file.suggestedFilename(), "wempos-forum-data.zip");
    await isSaid(page, say("data.imagesMissing", { count: 1 }));
    await eventually("the button works again", () => button.isEnabled());
    const zip = (await readFile(await file.path())).toString("latin1");
    const inside = (name) => { const at = zip.indexOf(name) + name.length; return JSON.parse(zip.slice(at, zip.indexOf("PK", at)).replace(/[^\]}]*$/, "")); };
    assert.deepEqual(inside("posts.json").map(({ body }) => body), ["a post"]);
    assert.deepEqual(inside("replies.json").map(({ body }) => body), ["a reply"]);
    assert.deepEqual(inside("profile.json"), { profile: data.profile, settings: data.settings });
    for (const name of ["images/avatar.png", `images/uploads/${here}.webp`]) assert.ok(zip.includes(name), name);
    assert.ok(!zip.includes(`images/uploads/${gone}`), "a picture that's gone isn't in it");

    await draw(page, "members/account", "deletePanel");
    await main(page).locator("#delete-account-password").fill(PASSWORD);
    await press(main(page), say("feed.deleteAccount"));
    const question = page.locator("#confirm-dialog[open]");
    await question.waitFor();
    assert.equal(sentOf(asked).length, 0, "it asks first");
    await question.locator("#confirm-delete").click();
    await isSaid(page, say("profile.accountDeleted"));
    assert.deepEqual(lastSent(asked), ["POST /api/me/delete", { currentPassword: PASSWORD }]);
  });
});
