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

// Every way in, drawn on its own with the forum's answers played: signing in
// and up, mails' links, the first owner, kids with a parent's ok, a ban with
// its appeal, and cutting a new picture to a square.
/* global document, location, history, createImageBitmap */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { answerOf, focusIsOn } from "./deep-page1-kit.js";
import { draw, drawPage, fills, isRefused, isSaid, lastSent, lists, onAPlayedPage, press, says, sentOf, textsOf, useSettings } from "./deep-page2-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const PASSWORD = "a long enough password";
const KEY = "abcdefghij_klmnopqrst-1";
const main = (page) => page.locator("#main-content");
/** Puts this behind the address, the way a mail's link has it. */
const cameWith = (page, hash) => page.evaluate((behind) => { history.replaceState(history.state, "", location.pathname + behind); }, hash);

test("signing in: a code that's asked for, a ban with its reason, a forgotten password and a mail's link", async () => {
  let login = [401, { error: "that's not right" }];
  let verify = {};
  await onAPlayedPage("page2-door", ({ path }) => ({
    "/api/auth/login": login, "/api/auth/totp": [401, { error: "wrong code" }], "/api/auth/recovery": { available: true }, "/api/auth/consent": {},
    "/api/auth/password/forgot": {}, "/api/auth/password/reset": {}, "/api/auth/email/verify": verify,
  })[path], async (page, asked) => {
    const show = (context) => drawPage(page, "members/sign-in", "signin", context);
    const enter = async () => {
      await fills(main(page), { "#signin-username": "door_one", "#signin-password": PASSWORD });
      await main(page).locator("[data-form=signin] button").click();
    };
    await show();
    await enter();
    await isRefused(page, "that's not right");
    login = { totpRequired: true, challenge: "once" };
    await enter();
    const code = main(page).locator("#signin-totp-code");
    await code.waitFor();
    assert.ok(await focusIsOn(code), "the keyboard is in the code's box");
    assert.equal(await page.locator("#error-message").textContent(), "");
    await code.fill("123456");
    await press(main(page).locator("#signin-totp-panel"), say("common.signIn"));
    await isRefused(page, "wrong code");
    assert.deepEqual(lastSent(asked), ["POST /api/auth/totp", { challenge: "once", code: "123456" }]);
    login = [403, { error: "banned", banned: true, reason: "too loud", expiresAt: null, caseId: "AB12" }];
    await show();
    await enter();
    await says(main(page).locator(".banned-reason"), "too loud");
    assert.deepEqual([await main(page).locator("#ban-appeal-username").inputValue(), await main(page).locator("#ban-appeal-password").inputValue()], ["door_one", PASSWORD]);

    await show();
    await press(main(page), say("auth.forgotLink"));
    const identity = main(page).locator("#forgot-identity");
    assert.ok(await focusIsOn(identity));
    await identity.fill("door_one");
    await press(main(page), say("auth.forgotSend"));
    await isSaid(page, say("auth.forgotSent"));
    await cameWith(page, `#reset=${KEY}`);
    await show();
    assert.equal(new URL(page.url()).hash, "", "the key leaves the address at once");
    const field = main(page).locator("#reset-password");
    const [meter, verdict] = [main(page).locator("meter"), main(page).locator(".strength-verdict")];
    const strength = async () => `${await meter.evaluate((node) => node.value)} ${await verdict.textContent()}`;
    for (const [typed, wanted] of [["password", `0 ${say("security.strength0")}`], ["violet kettle orbits 9 marshes", `4 ${say("security.strength4")}`], ["", "0 "]]) {
      await field.fill(typed);
      await eventually(`how hard "${typed}" is`, async () => await strength() === wanted);
    }
    await field.fill(PASSWORD);
    await press(main(page), say("auth.resetSave"));
    await isSaid(page, say("auth.resetDone"));
    assert.deepEqual(lastSent(asked), ["POST /api/auth/password/reset", { token: KEY, password: PASSWORD }]);
    await main(page).locator("#signin-username").waitFor();

    await cameWith(page, `#verify=${KEY}`);
    await show();
    await isSaid(page, say("recoveryEmail.verified"));
    assert.deepEqual(lastSent(asked), ["POST /api/auth/email/verify", { token: KEY }]);
    verify = [410, { error: "that link is too old" }];
    await cameWith(page, `#verify=${KEY}`);
    await show();
    await isRefused(page, "that link is too old");
    verify = {};
    await cameWith(page, `#verify=${KEY}`);
    await show({ user: { id: 9, username: "door_one" } });
    await page.waitForURL("**/?settings=security");
    await isSaid(page, say("recoveryEmail.verified"));
    await eventually("and stays there", async () => new URL(page.url()).search === "?settings=security" && await main(page).locator("*").count() > 0);
  });
});

test("signing up: the country's own boxes, your pick over the forum's guess, waiting, and a refusal that stays", async () => {
  let register = { approval: "pending" };
  let guess = () => {};
  const asked = new Promise((resolve) => { guess = resolve; });
  let answers = asked;
  await onAPlayedPage("page2-sign-up", ({ path }) => {
    if (path === "/api/auth/consent") return answers;
    if (path === "/api/auth/recovery") return { available: false };
    return path === "/api/auth/register" ? register : undefined;
  }, async (page, calls) => {
    const form = main(page).locator("[data-form=signup]");
    const country = form.locator("#signup-consent-country");
    const boxes = () => form.locator(".consent-boxes input").evaluateAll((all) => all.map(({ name }) => name));
    await useSettings(page, { invite_only: true });
    await cameWith(page, "?invite=ABCDEFGHIJKLMNOPQRST");
    await drawPage(page, "members/sign-in", "signin");
    await form.waitFor();
    assert.equal(await main(page).locator(".forgot-password").isVisible(), false, "no mail, no button");
    assert.equal(await form.locator("#signup-invite").inputValue(), "ABCDEFGHIJKLMNOPQRST");
    await country.selectOption("DE");
    guess({ country: "BR", itemizedCountries: ["KR", "DE"] });
    await eventually("the forum's list is in", async () => (await boxes()).length === 4);
    assert.equal(await country.inputValue(), "DE", "what somebody picked stays");
    await country.selectOption("CN");
    await eventually("the forum's own list counts", async () => (await boxes()).join() === "agree");
    const names = (await textsOf(country.locator("option"))).slice(1);
    assert.deepEqual(names, names.toSorted(new Intl.Collator("en").compare), "countries by their name");
    assert.equal(await form.locator("#signup-password").getAttribute("minlength"), "12");
    await country.selectOption("KR");
    assert.deepEqual(await boxes(), ["agreeAll", "terms", "privacy", "overseas"]);
    const [all, terms] = [form.locator("[name=agreeAll]"), form.locator("[name=terms]")];
    await all.check();
    assert.equal(await form.locator(".consent-boxes input:checked").count(), 4);
    await terms.uncheck();
    assert.equal(await all.isChecked(), false, "not all any more");
    await terms.check();
    assert.equal(await all.isChecked(), true);
    const signUp = async () => {
      await fills(form, { "#signup-username": "door_two", "#signup-password": PASSWORD });
      await form.locator("[name=birthMonth]").selectOption("4");
      await form.locator("[name=birthYear]").selectOption("1990");
      await press(form, say("join.signUp"));
    };
    await signUp();
    await isSaid(page, say("auth.pendingApproval"));
    assert.deepEqual(lastSent(calls), ["POST /api/auth/register", {
      username: "door_two", password: PASSWORD, inviteCode: "ABCDEFGHIJKLMNOPQRST", age: { birthYear: 1990, birthMonth: 4 },
      consent: { country: "KR", terms: true, privacy: true, overseas: true }, region: "",
    }]);
    assert.equal(await form.locator("#signup-username").inputValue(), "", "the form is empty again");

    answers = { country: "BR", itemizedCountries: ["KR"] };
    await useSettings(page, {});
    await drawPage(page, "members/sign-in", "signin");
    await eventually("the forum's guess", async () => await country.inputValue() === "BR");
    assert.equal(await form.locator("#signup-invite").count(), 0);
    register = [403, { error: "ask a grown-up", code: "kid_consent_needed" }];
    await form.locator("[name=agree]").check();
    await signUp();
    await main(page).locator("#kid-parent-email").waitFor();
    assert.deepEqual(lastSent(calls)[1].consent, { country: "BR", agree: true });
    await drawPage(page, "members/sign-in", "signin");
    register = [403, { error: "not yet", code: "age_blocked" }];
    await eventually("the forum's guess", async () => await country.inputValue() === "BR");
    await form.locator("[name=agree]").check();
    await signUp();
    await says(main(page).locator(".signup-held"), say("errors.ageBlocked"));
    await drawPage(page, "members/sign-in", "signin");
    await says(main(page).locator(".signup-held"), say("errors.ageBlocked"), "a day long");
    assert.equal(await form.count(), 0);
  });
});

test("the first owner: what's still in the way, and the form with the forum's name", async () => {
  let done = [422, { error: "wrong key" }];
  await onAPlayedPage("page2-setup", ({ path }) => (path === "/api/setup" ? done : undefined), async (page, asked) => {
    const show = (setup, user = null) => draw(page, "members/sign-in", "homeAccess", setup, user);
    const locked = { required: true, passwordSecurityConfigured: false, secretConfigured: false };
    for (const [setup, words] of [[locked, "auth.lockedBody"], [{ ...locked, passwordSecurityConfigured: true }, "auth.lockedCode"], [{ ...locked, selfHosted: true }, "auth.lockedBodyServer"]]) {
      await show(setup);
      await says(main(page).locator("h2 + p"), say(words));
    }
    const ready = { required: true, passwordSecurityConfigured: true, secretConfigured: true };
    for (const [selfHosted, words] of [[true, "auth.setupSecretHelpServer"], [false, "auth.setupSecretHelp"]]) {
      await show({ ...ready, selfHosted });
      assert.ok((await main(page).locator("form").textContent()).includes(say(words)));
    }
    const key = "k".repeat(32);
    await fills(main(page), { "#setup-site-name": "fish club", "#setup-owner-name": "Kermit", "#setup-owner-contact": "hello@frog-pond.example", "#setup-username": "first_one", "#setup-password": PASSWORD, "#setup-key": key });
    await main(page).locator("#setup-locale").selectOption("nl");
    await press(main(page), say("auth.createOwner"));
    await isRefused(page, "wrong key");
    assert.deepEqual(lastSent(asked), ["POST /api/setup", { username: "first_one", password: PASSWORD, setupKey: key, siteName: "fish club", locale: "nl", ownerName: "Kermit", ownerContact: "hello@frog-pond.example" }]);
    done = {};
    await show(ready);
    await fills(main(page), { "#setup-owner-name": "Kermit", "#setup-owner-contact": "hello@frog-pond.example", "#setup-username": "first_one", "#setup-password": PASSWORD, "#setup-key": key });
    await main(page).locator("#setup-locale").selectOption("nl");
    await page.evaluate(() => { globalThis.sameLoad = true; });
    await press(main(page), say("auth.createOwner"));
    await page.waitForURL("**/");
    await eventually("a language needs a fresh page", () => page.evaluate(() => !globalThis.sameLoad).catch(() => false));
    await main(page).locator("*").first().waitFor({ state: "attached" });
    await show({ required: false, needsOwnerDetails: true }, { id: 1, username: "first_one", role: "owner" });
    await says(main(page).locator("h2 + p"), say("auth.detailsNeeded"));
    assert.match(await main(page).getByRole("link").getAttribute("href"), /\/admin\/settings$/);
    await show({ required: false });
    assert.equal(await main(page).getByRole("link", { name: say("common.signIn") }).getAttribute("href"), "/signin");
    await show({ required: false }, { id: 9 });
    assert.equal(await main(page).locator(".panel").count(), 0, "nothing for a member");
    await drawPage(page, "members/sign-in", "setup", { setup: { required: false } });
    await says(main(page).locator(".empty-state"), say("auth.setupDone"));
  });
});

test("kid accounts: a parent's email, their ok with each choice apart, the kid's own page, and the owner's list", async () => {
  let consent = { status: "waiting", notice: "dear parent" };
  let kid = { username: "kid_one", status: "live", consents: [{ method: "form", consentedAt: "2026-01-02", revokedAt: null }], changes: [{ at: "2026-01-03", change: "suspend", by: "parent" }], data: { posts: [1] } };
  let review = { active: false, requests: [{ id: 3, code: "C3", parentEmail: "p@example.org", region: "OH", status: "waiting" }, { id: 4, code: "C4", parentEmail: "q@example.org", region: "NL", status: "approved" }] };
  let fails = false;
  await onAPlayedPage("page2-kids", ({ method, path }) => {
    if (!/^\/api\/(kids|auth\/kid|admin\/kid)/.test(path)) return undefined;
    if (fails) return [409, { error: "not like that" }];
    if (method === "POST") return { code: "C9", days: 7, inbox: "in@example.org", form: "sign here" };
    if (path.startsWith("/api/kids/consent")) return consent;
    return path.startsWith("/api/kids/parent") ? kid : review;
  }, async (page, asked) => {
    const show = async (file, name, hash) => {
      await cameWith(page, hash);
      await drawPage(page, `members/${file}`, name);
    };
    await draw(page, "members/kids", "askParentPanel", { age: { birthYear: 2015, birthMonth: 1 }, country: "US", region: "OH" });
    await main(page).locator("#kid-parent-email").fill("p@example.org");
    await press(main(page), say("kids.sendToParent"));
    await says(main(page).locator("h2"), say("kids.sentTitle"));
    assert.ok((await main(page).textContent()).includes("C9"));
    assert.deepEqual(lastSent(asked), ["POST /api/auth/kid-request", { age: { birthYear: 2015, birthMonth: 1 }, country: "US", region: "OH", parentEmail: "p@example.org" }]);

    for (const name of ["kids-consent", "kids-setup"]) {
      await show("kids", name, "#token=short");
      await says(main(page).locator("p"), say("kids.linkMissing"), "half a link");
    }
    await show("kids", "kids-consent", `#token=${KEY}`);
    await says(main(page).locator(".kid-notice"), "dear parent");
    await main(page).locator("#kid-agree").check();
    await main(page).locator("#kid-dms").check();
    fails = true;
    await press(main(page), say("kids.consentNext"));
    await isRefused(page, "not like that");
    fails = false;
    await press(main(page), say("kids.consentNext"));
    await says(main(page).locator(".kid-form"), "sign here");
    assert.deepEqual(lastSent(asked), ["POST /api/kids/consent", { token: KEY, agree: true, publicPosts: false, dms: true }]);
    consent = { status: "approved" };
    await show("kids", "kids-consent", `#token=${KEY}`);
    await says(main(page).locator("p"), say("kids.alreadyApproved"));
    assert.equal(await main(page).locator("form").count(), 0);
    fails = true;
    await show("kids", "kids-setup", `#token=${KEY}`);
    await fills(main(page), { "#kid-username": "kid_one", "#kid-password": PASSWORD });
    await press(main(page), say("kids.setupSubmit"));
    await isRefused(page, "not like that");
    assert.deepEqual(lastSent(asked), ["POST /api/auth/kid-setup", { token: KEY, username: "kid_one", password: PASSWORD }]);
    fails = false;

    await show("kids", "kids-parent", "#");
    await main(page).locator("#kid-parent-username").fill("kid_one");
    await press(main(page), say("kids.parentSendLink"));
    await isSaid(page, say("kids.parentLinkSent"));
    assert.equal(await main(page).locator("#kid-parent-username").inputValue(), "");
    const buttons = async () => (await textsOf(main(page).locator(".kid-parent-actions button")));
    await show("kids", "kids-parent", `#token=${KEY}`);
    assert.deepEqual(await buttons(), ["kids.actionSuspend", "kids.actionTurned13", "kids.actionDelete"].map((key) => say(key)));
    await lists(main(page).locator(".kid-parent li"), ["form · 2026-01-02", "2026-01-03 · suspend · parent"], "what happened");
    const [file] = await Promise.all([page.waitForEvent("download"), press(main(page), say("kids.parentDownload"))]);
    assert.equal(file.suggestedFilename(), "kid_one-data.json");
    kid = { ...kid, status: "suspended" };
    await show("kids", "kids-parent", `#token=${KEY}`);
    assert.deepEqual(await buttons(), ["kids.actionResume", "kids.actionTurned13", "kids.actionDelete"].map((key) => say(key)));
    fails = true;
    await press(main(page), say("kids.actionDelete"));
    await isRefused(page, "not like that");
    assert.deepEqual(lastSent(asked)[1], { token: KEY, action: "delete", confirm: false }, "without the tick it isn't said to be there");
    fails = false;
    await main(page).locator("#kid-confirm-delete").check();
    await press(main(page), say("kids.actionDelete"));
    await main(page).locator("#kid-parent-username").waitFor();
    assert.deepEqual(lastSent(asked), ["POST /api/kids/parent", { token: KEY, action: "delete", confirm: true }]);

    await show("kids", "kids-review", "#");
    const rows = main(page).locator(".kid-review li");
    await lists(rows.locator("> p"), [`C3 · p@example.org · OH · ${say("kids.statusWaiting")}`, `C4 · q@example.org · NL · ${say("kids.statusApproved")}`], "the owner's list");
    assert.equal(await main(page).locator("> p.muted").textContent(), say("kids.reviewOff"));
    assert.deepEqual([await rows.nth(0).locator("form").count(), await rows.nth(1).locator("form").count()], [2, 0]);
    await rows.locator("#kid-review-refuse-3").fill("C3");
    await press(rows.nth(0), say("kids.refuse"));
    await says(rows.nth(0), `C3 · ${say("kids.refused")}`);
    assert.deepEqual(lastSent(asked), ["POST /api/admin/kid-requests/3/refuse", { code: "C3" }]);
    review = { active: true, requests: [] };
    await show("kids", "kids-review", "#");
    await lists(main(page).locator("> p"), [say("kids.reviewEmpty")], "switched on and empty");
  });
});

test("a ban's own page: until when, ticking on, the case, and an appeal that asks for a code when it has to", async () => {
  let answer = [401, { error: "a code too, please", totpRequired: true }];
  await onAPlayedPage("page2-banned", ({ path }) => (path === "/api/appeals" ? answer : undefined), async (page, asked) => {
    const show = (route) => drawPage(page, "members/banned", "banned", { route });
    const time = main(page).locator(".banned-countdown");
    await show({ reason: "", expiresAt: null });
    await says(main(page).locator(".banned-reason"), say("banned.noReason"));
    await says(time, say("banned.noReactivation"));
    assert.equal(await main(page).locator(".banned-case").count(), 0);
    const now = Date.now();
    await show({ reason: "too loud", caseId: "AB12", expiresAt: Math.round(now / 1000) + 3 * 86_400, username: "loud_one", password: PASSWORD });
    assert.ok(await focusIsOn(main(page).locator("h1")));
    await says(main(page).locator(".banned-case"), say("banned.caseId", { id: "AB12" }));
    const first = await time.textContent();
    assert.notEqual(first, say("banned.noReactivation"));
    await page.clock.setFixedTime(now + 86_400_000);
    await eventually("the time ticks on", async () => await time.textContent() !== first);
    await main(page).locator("#ban-appeal-body").fill("sorry");
    await press(main(page), say("banned.appealButton"));
    await isRefused(page, "a code too, please");
    const code = main(page).locator("#ban-appeal-code");
    assert.ok(await focusIsOn(code));
    await code.fill("123456");
    answer = {};
    await press(main(page), say("banned.appealButton"));
    await isSaid(page, say("appeals.filed"));
    await says(main(page).locator("form"), say("appeals.received"));
    assert.deepEqual(lastSent(asked), ["POST /api/appeals", { username: "loud_one", password: PASSWORD, body: "sorry", code: "123456" }]);
    answer = [500, {}];
    await show({ reason: "x" });
    await fills(main(page), { "#ban-appeal-username": "loud_one", "#ban-appeal-password": PASSWORD, "#ban-appeal-body": "sorry" });
    await press(main(page), say("banned.appealButton"));
    await isRefused(page, say("api.requestFailed", { status: 500 }));
    assert.equal(sentOf(asked).length, 3);
    assert.equal(await code.count(), 0, "no code unless it's asked for");
  });
});

test("cutting a new picture: the middle to start with, moved and zoomed by key, never past its edge", async () => {
  await onAPlayedPage("page2-crop", () => undefined, async (page) => {
    // Red on the left, white on the right, and a blue strip along the top.
    const crop = (type, look = "") => page.evaluate(async ([kind, isClear]) => {
      const { cropPicture } = await import("/js/members/avatar-crop.js");
      const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
      const pen = canvas.getContext("2d");
      for (const [colour, ...box] of [["#fff", 0, 0, 300, 200], ["#f00", 0, 0, 150, 200], ["#00f", 0, 0, 300, 16]]) {
        if (isClear) break;
        pen.fillStyle = colour;
        pen.fillRect(...box);
      }
      const blob = await new Promise((done) => { canvas.toBlob(done, kind); });
      globalThis.cropped = cropPicture(new File([blob], "a", { type: kind })).then(async (file) => {
        if (!file) return null;
        const picture = await createImageBitmap(file);
        const paper = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height }).getContext("2d");
        paper.drawImage(picture, 0, 0);
        const dots = paper.getImageData(0, 0, picture.width, picture.height).data;
        const count = { red: 0, blue: 0, clear: 0 };
        for (let at = 0; at < dots.length; at += 4) {
          if (dots[at + 3] < 250) count.clear += 1;
          else if (dots[at + 1] < 100) count[dots[at] > 150 ? "red" : "blue"] += 1;
        }
        const total = dots.length / 4;
        return { type: file.type, size: [picture.width, picture.height], red: count.red / total, blue: count.blue / total, clear: count.clear };
      });
    }, [type, look === "clear"]);
    const dialog = page.locator(".profile2-crop-dialog");
    const use = dialog.getByRole("button", { name: say("profile2.cropUse") });
    const cut = async (type, ...keys) => {
      await crop(type);
      await eventually("the picture is there", () => use.isEnabled());
      for (const key of keys) await page.keyboard.press(key);
      await use.click();
      const answer = await page.evaluate(() => globalThis.cropped);
      assert.equal(await dialog.count(), 0);
      return answer;
    };
    const middle = await cut("image/png");
    assert.deepEqual([middle.type, middle.size, middle.clear], ["image/png", [512, 512], 0]);
    assert.ok(Math.abs(middle.red - 0.46) < 0.02 && Math.abs(middle.blue - 0.08) < 0.02, JSON.stringify(middle));
    const left = await cut("image/webp", ...Array(5).fill("ArrowLeft"));
    assert.equal(left.type, "image/webp");
    assert.ok(left.red > middle.red + 0.02, "more of the left side");
    const right = await cut("image/jpeg", ...Array(5).fill("ArrowRight"));
    assert.ok(right.red < middle.red - 0.02, "less of it");
    const edge = await cut("image/png", ...Array(60).fill("ArrowLeft"));
    assert.equal(edge.clear, 0, "nothing from beside the picture");
    assert.ok(edge.red < 0.72, JSON.stringify(edge));
    const near = await cut("image/png", "+", "+", "+");
    assert.ok(near.blue < 0.01, "closer, so the strip is out of sight");
    const back = await cut("image/png", "+", "+", "+", "-", "-", "-");
    assert.ok(Math.abs(back.blue - middle.blue) < 0.03, "and back again");
    await crop("image/avif", "clear");
    await eventually("the picture is there", () => use.isEnabled());
    await use.click();
    const seeThrough = await page.evaluate(() => globalThis.cropped);
    assert.deepEqual([seeThrough.type, seeThrough.red, seeThrough.blue], ["image/jpeg", 0, 0], "what you can see through turns white, not black");
    for (const leave of [() => page.keyboard.press("Escape"), () => press(dialog, say("common.cancel"))]) {
      await crop("image/png");
      await eventually("the picture is there", () => use.isEnabled());
      await leave();
      assert.equal(await page.evaluate(() => globalThis.cropped), null);
    }
    for (const [type, wanted] of [["image/png", true], ["image/gif", false], ["text/plain", false]]) assert.equal(await answerOf(page, "/js/members/avatar-crop.js", "canCrop", { size: 3, type }), wanted);
  });
});
