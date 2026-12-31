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

// The desk's cases, queues and forms, with the forum's answers played: what a
// case says and may do, what waits in the queues, what each button sends, and
// what the page says after it.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { answersNext, draw, isRefused, isSaid, lastSent, lists, onAPlayedPage, press, pretendUser, says, sentOf, textsOf } from "./deep-page2-kit.js";
import { focusIsOn, switchOn } from "./deep-page1-kit.js";
import { eventually, waitForFocus } from "./kit.js";

after(closeBrowser);

const desk = (page) => page.locator("#main-content");
const OWNER = { id: 1, username: "wempo_owner", role: "owner" };
const ADMIN = { id: 2, username: "admin_c", role: "admin" };
const WHEN = "2026-04-05T06:07:08Z";
const day = /4\/5\/2026/;

const aCase = (more = {}) => ({
  id: "AB12", user: { id: 9, username: "odd_one" }, createdBy: 5, outcome: "ban", status: "active", suggestedHours: 0,
  infractions: [{ reason: "spam", snapshot: "buy my things" }, { reason: "spam" }, { reason: "personal_info" }],
  moderatorNote: "please stop", staffNote: "third time", effects: [], events: [{ createdAt: WHEN, actor: "admin_c", action: "open", reason: "ads" }, { createdAt: WHEN, action: "expire" }], ...more,
});

test("a case: everything it says once, who may undo it, and each form sends its own part", async () => {
  const answers = { confirm: aCase(), amend: aCase({ outcome: "warning" }), overturn: aCase({ status: "overturned" }), notes: aCase() };
  let mayAnswer = Promise.resolve();
  await onAPlayedPage("page2-case", async ({ path }) => {
    const action = /^\/api\/admin\/cases\/AB12\/(\w+)$/.exec(path)?.[1];
    if (action === "amend") await mayAnswer;
    return action && { case: answers[action] };
  }, async (page, asked) => {
    const show = (item) => draw(page, "desk/cases", "caseCard", item);
    const card = page.locator(".case-card");
    const forms = async () => (await card.locator("form").evaluateAll((all) => all.map((one) => one.dataset.form)));
    await pretendUser(page, ADMIN);
    await show(aCase({ status: "pending_review", suggestedHours: 72, effects: [{ skipped: "not_restorable" }] }));
    await says(card.locator("h3"), say("desk.cases.caseHead", { id: "AB12", username: "odd_one", outcome: say("modnotice.outcome.ban"), status: say("modnotice.status.pendingReview") }));
    assert.deepEqual(await textsOf(card.locator("> p:not([role])")), [
      say("modnotice.reasons", { list: `${say("modnotice.reason.spam")}, ${say("modnotice.reason.personalInfo")}` }), say("modnotice.note", { note: "please stop" }),
      say("desk.cases.staffNoteLine", { note: "third time" }), say("desk.cases.suggested", { hours: 72 }), say("modnotice.notRestorable"),
    ]);
    assert.deepEqual(await textsOf(card.locator("blockquote")), ["buy my things"]);
    const events = await textsOf(card.locator(".case-events li"));
    assert.match(events[0], /^4\/5\/2026.* · admin_c · open ads$/);
    assert.match(events[1], /· \? · expire$/);
    assert.deepEqual(await forms(), ["case-confirm", "case-amend", "case-overturn", "case-notes"]);
    assert.match(await card.locator("[data-form=case-overturn] [type=submit]").getAttribute("class"), /button-danger/);
    await show(aCase({ status: "pending_review" }));
    assert.equal((await textsOf(card.locator("> p"))).some((text) => text.startsWith(say("desk.cases.suggested", { hours: 0 }).split("0")[0])), false, "no hours to suggest");

    const confirm = card.locator("[data-form=case-confirm]");
    await confirm.locator("[name=reason]").fill(" looked at it ");
    await press(confirm, say("desk.cases.confirmButton"));
    await says(card.locator("> .desk-cases-status"), say("desk.cases.saved"));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/cases/AB12/confirm", { reason: "looked at it" }], "no hours, then none are sent");
    await eventually("the keyboard is on the new card", () => focusIsOn(card));
    assert.deepEqual(await forms(), ["case-amend", "case-overturn", "case-notes"]);
    const amend = card.locator("[data-form=case-amend]");
    assert.equal(await amend.locator("select").inputValue(), "ban");
    await amend.locator("select").selectOption("warning");
    await amend.locator("[name=hours]").fill("12");
    await amend.locator("[name=reason]").fill("less");
    // The answer brings a new card. What was typed in its other forms by then comes along, and so does the keyboard.
    const notes = card.locator("[data-form=case-notes]");
    const overturn = card.locator("[data-form=case-overturn]");
    await overturn.locator("[name=reason]").fill("half a thou");
    await card.evaluate((node) => { node.id = "before-it-was-amended"; });
    let letAnswer;
    mayAnswer = new Promise((done) => { letAnswer = done; });
    await press(amend, say("desk.cases.amendButton"));
    await notes.locator("[name=staffNote]").fill("fine now");
    letAnswer();
    await page.locator("#before-it-was-amended").waitFor({ state: "detached" });
    assert.deepEqual(lastSent(asked), ["POST /api/admin/cases/AB12/amend", { outcome: "warning", reason: "less", hours: 12 }]);
    assert.equal(await notes.locator("[name=staffNote]").inputValue(), "fine now", "the note being typed is still there");
    await waitForFocus(notes.locator("[name=staffNote]"));
    assert.equal(await overturn.locator("[name=reason]").inputValue(), "half a thou", "so is what was typed before");
    assert.equal(await amend.locator("[name=reason]").inputValue(), "", "what was sent is done");
    await eventually("the new outcome is picked", async () => await card.locator("[data-form=case-amend] select").inputValue() === "warning");
    assert.equal(await notes.locator("[name=moderatorNote]").inputValue(), "please stop");
    await card.evaluate((node) => { node.id = "before-the-notes"; });
    await press(notes, say("desk.cases.notesButton"));
    await eventually("the notes are sent", () => lastSent(asked)[0] === "PATCH /api/admin/cases/AB12/notes");
    assert.deepEqual(lastSent(asked)[1], { moderatorNote: "please stop", staffNote: "fine now" });
    await page.locator("#before-the-notes").waitFor({ state: "detached" });
    await card.locator("[data-form=case-overturn] [name=reason]").fill("was wrong");
    await press(card, say("desk.cases.overturnButton"));
    await lists(card.locator("form"), await textsOf(card.locator("[data-form=case-notes]")), "an overturned case");
    assert.deepEqual(lastSent(asked), ["POST /api/admin/cases/AB12/overturn", { reason: "was wrong" }]);

    for (const [who, item, isThere, why] of [
      [ADMIN, aCase({ createdBy: 2 }), false, "their own case"], [ADMIN, aCase({ user: { id: 2, username: "admin_c" } }), false, "a case about them"], [OWNER, aCase({ createdBy: 1 }), true, "the owner"],
    ]) {
      await pretendUser(page, who);
      await show(item);
      assert.equal((await forms()).includes("case-overturn"), isThere, why);
    }
  });
});

test("opening a case: reasons with a content that has to make sense, at most ten, and only what was ticked", async () => {
  let refuses = false;
  await onAPlayedPage("page2-open", ({ method, path }) => {
    if (path === "/api/admin/cases" && method === "POST") return refuses ? [500, {}] : { case: aCase({ id: "NEW1" }) };
    if (path === "/api/admin/cases/AB12") return { case: aCase() };
    if (path === "/api/admin/cases/P1") return { case: aCase({ id: "P1", status: "pending_review" }) };
    if (path === "/api/admin/moderation/member?username=odd%20one") {
      return { user: { username: "odd one" }, activePoints: 4, cases: [], archive: { bans: [{ createdAt: WHEN, reason: "long ago" }], automod: [{ createdAt: WHEN, action: "hide" }] } };
    }
    return undefined;
  }, async (page, asked) => {
    const data = { pending: [aCase({ id: "P1", status: "pending_review", suggestedHours: 48 })], events: [{ createdAt: WHEN, actor: "admin_c", action: "open", caseId: "P1", target: "odd_one", reason: "ads" }, { createdAt: WHEN, action: "tidy" }] };
    await draw(page, "desk/cases", "cases", data, OWNER);
    const log = await textsOf(page.locator(".desk-cases-log li"));
    assert.match(log[0], /· admin_c · open · case P1 · odd_one ads$/);
    assert.match(log[1], /· \? · tidy · case - · -$/);
    const form = page.locator("[data-form=case-open]");
    const status = page.locator(".desk-cases-open .desk-cases-status");
    const open = () => press(form, say("desk.cases.openButton"));
    await form.locator("[name=username]").fill(" odd_one ");
    await form.locator("[name=infReason]").selectOption("hate");
    await form.locator("[name=infSeverity]").selectOption("severe");
    for (const wrong of ["post", "post:x", "thing:4", "profile:7:name"]) {
      await form.locator("[name=infContent]").fill(wrong);
      await open();
      await says(status, say("desk.cases.contentInvalid", { example: "post:42" }), wrong);
      await form.locator("[name=infContent]").fill("");
    }
    assert.deepEqual(sentOf(asked), []);
    await form.locator("[name=infContent]").fill("profile:7:bio");
    const more = form.getByRole("button", { name: say("desk.cases.addReason") });
    await more.click();
    await form.locator("[name=infDetails]").nth(1).fill("said so");
    await form.locator("[name=moderatorNote]").fill("hey");
    await form.getByLabel(say("desk.cases.removeContent")).check();
    await open();
    await says(status, say("desk.cases.opened", { id: "NEW1" }));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/cases", {
      username: "odd_one", outcome: "removal", infractions: [
        { reason: "hate", severity: "severe", contentKind: "profile", contentId: 7, field: "bio" }, { reason: "spam", severity: "light", details: "said so" },
      ], moderatorNote: "hey", staffNote: null, removeContent: true, ipBan: false,
    }]);
    await page.locator(".desk-cases-found [data-case-id=NEW1]").waitFor();
    for (let times = 0; times < 10; times += 1) await more.click();
    assert.equal(await form.locator(".case-infraction").count(), 10);
    await form.locator("[name=outcome]").selectOption("ban");
    await form.locator("[name=hours]").fill("48");
    await form.getByLabel(say("desk.cases.ipBan")).check();
    refuses = true;
    await open();
    await says(status, say("api.requestFailed", { status: 500 }));
    assert.deepEqual([lastSent(asked)[1].hours, lastSent(asked)[1].ipBan, lastSent(asked)[1].infractions.length], [48, true, 10]);
    assert.equal(await form.getByRole("button", { name: say("desk.cases.openButton") }).isEnabled(), true);

    await page.locator("[data-form=case-find] input").fill(" ab12 ");
    await press(page.locator("[data-form=case-find]"), say("desk.cases.findButton"));
    await page.locator(".desk-cases-found [data-case-id=AB12]").waitFor();
    const waiting = page.locator(".case-row");
    assert.equal(await waiting.getByText(say("desk.cases.suggested", { hours: 48 })).count(), 1);
    await press(waiting, say("desk.cases.findButton"));
    await waiting.locator("[data-case-id=P1]").waitFor();
    await page.locator("[data-form=case-member] input").fill("odd one");
    await press(page.locator("[data-form=case-member]"), say("desk.cases.lookupButton"));
    const history = page.locator(".member-moderation");
    await says(history.locator("> p").first(), say("desk.cases.points", { username: "odd one", points: 4 }));
    assert.equal(await history.locator(".empty-state").count(), 1);
    await history.locator("summary").click();
    const old = await textsOf(history.locator(".v3-archive li"));
    assert.match(old[0], /: temporary ban: long ago$/);
    assert.match(old[1], /: AutoMod hide:$/);

    await draw(page, "desk/cases", "cases", { pending: [], events: [] }, ADMIN);
    assert.equal(await page.getByLabel(say("desk.cases.ipBan")).count(), 0, "only the owner bans a network");
    assert.deepEqual(await textsOf(page.locator(".empty-state")), [say("desk.cases.pendingEmpty"), say("desk.cases.logEmpty")]);
  });
});

test("reports: what's claimed, how often a post was reported, who gets the owner's forms, and what the helpers did", async () => {
  const report = (id, postId, more) => ({ id, reporter: { username: "member_a" }, reason: "rude", post: { id: postId, author: { id: 40, username: "odd_one" }, body: "words" }, ...more });
  const posts = { name: "reports", field: "reports", items: [report(1, 7, { claiming: "required" }), report(2, 7, { claiming: "disabled" }), report(3, 8, { claiming: "optional", claim: { username: "admin_c" } }), report(4, 9, { claiming: "optional" })] };
  const profiles = { name: "profileReports", field: "profileReports", items: [{ id: 6, profileUsername: "odd one", profileUserId: 40, reporter: "member_b", reason: "bio" }] };
  const notes = [{ id: 88, body: "keep an eye", author: { username: "admin_c" }, createdAt: WHEN }];
  let holds = null;
  await onAPlayedPage("page2-reports", ({ path, body }) => {
    if (path === "/api/admin/posts/unhide") return holds && !body.release ? [409, { error: "still held", stillHeld: holds }] : { restored: 1 };
    if (path === "/api/admin/users/40/recent-posts") {
      return { member: { username: "odd_one" }, publicCount: 3, activeBan: { id: 1 }, posts: [{ threadId: 7, createdAt: WHEN, hidden: true, body: "one" }, { threadId: 8, createdAt: WHEN, hidden: false, body: "two" }] };
    }
    if (path.startsWith("/api/admin/members/40/notes")) {
      if (body?.body) notes.push({ id: 89, body: body.body, author: { username: "wempo_owner" }, createdAt: WHEN });
      return { member: { id: 40, username: "odd_one" }, notes };
    }
    return path.startsWith("/api/admin/") ? { hidden: 2 } : undefined;
  }, async (page, asked, person) => {
    const parts = async (viewer, view = "all") => {
      await page.evaluate(async ({ all, shown, who }) => {
        const { reports } = await import("/js/desk/reports.js");
        const loaded = await reports.load(async (path) => (path.endsWith("/reports") ? { reports: all[0].items } : { profileReports: all[1].items }), shown);
        document.querySelector("#main-content").replaceChildren(...reports.build(loaded, who));
      }, { all: [posts, profiles], shown: view, who: viewer });
    };
    await parts(OWNER);
    const cards = page.locator(".report-card");
    const views = page.locator(".desk-switch a");
    assert.deepEqual(await views.evaluateAll((all) => all.map((one) => [one.getAttribute("href"), one.getAttribute("aria-current")])), [["/admin/reports", "page"], ["/admin/reports?view=posts", null], ["/admin/reports?view=profiles", null]]);
    assert.deepEqual(await textsOf(page.locator(".report-repeat")), [2, 2].map((count) => say("desk.reports.repeat", { count })));
    assert.deepEqual(await textsOf(page.locator(".report-claim-hint")), [say("desk.claim.required")]);
    assert.deepEqual(await textsOf(page.locator(".report-claimed-by")), [say("desk.claim.claimedBy", { username: "admin_c" })]);
    assert.deepEqual(await page.locator(".report-claim button").evaluateAll((all) => all.map((one) => `${one.dataset.action} ${one.dataset.reportId}`)), ["report-claim 1", "report-release 3", "report-claim 4"]);
    assert.equal(await cards.first().locator("[data-form=admin-promote], [data-form=admin-demote], [name=ipBan]").count(), 3);
    await parts(ADMIN, "posts");
    assert.equal(await page.locator("[data-form=admin-promote], [data-form=admin-demote], [name=ipBan]").count(), 0, "an admin changes no roles");
    assert.equal(await page.locator(".desk-part").count(), 1);
    assert.equal(await views.nth(1).getAttribute("aria-current"), "page");
    await parts(ADMIN, "nonsense");
    assert.equal(await page.locator(".desk-part").count(), 2, "an address that isn't there shows everything");

    const peek = cards.first().locator("[data-action=member-peek]");
    await peek.click();
    await says(peek, say("desk.peek.hide"));
    const region = cards.first().locator(".member-peek-region");
    assert.equal(await region.locator(".member-peek > .muted").textContent(), `${say("desk.peek.publicCount.other", { count: 3 })} · ${say("desk.peek.banned")}`);
    assert.deepEqual((await textsOf(region.locator(".member-peek-meta"))).map((text) => text.endsWith(say("desk.peek.hiddenTag"))), [true, false]);
    assert.match((await textsOf(region.locator(".member-note-meta")))[0], day);
    await region.locator("[name=body]").fill("new note");
    await press(region, say("desk.notes.add"));
    await isSaid(page, say("desk.notes.added"));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/members/40/notes", { body: "new note" }]);
    assert.equal(await region.locator(".member-note-meta").count(), 2, "the new one is there");
    await region.getByRole("button", { name: say("desk.notes.delete"), exact: true }).first().click();
    await isSaid(page, say("desk.notes.deleted"));
    assert.equal(lastSent(asked)[0], "DELETE /api/admin/members/40/notes/88");
    assert.equal(await region.locator(".member-note-form").count(), 1, "the notes are drawn again");
    await peek.click();
    await says(peek, say("desk.peek.show"));
    assert.equal(await region.isVisible(), false);
    const times = asked.length;
    await peek.click();
    await region.waitFor();
    assert.equal(asked.length, times, "what was loaded isn't asked for again");

    await press(page.locator(".report-queue-item"), say("admin.resolve"));
    await isSaid(page, say("admin.msg.reportResolved"));
    assert.equal(await page.locator(".report-queue-item").count(), 0);
    assert.equal(lastSent(asked)[0], "POST /api/admin/profile-reports/6/resolve");
    for (const [selector, method, words] of [["report-claim", "POST", "claimed"], ["report-release", "DELETE", "released"]]) {
      await parts(OWNER);
      await page.locator(`[data-action=${selector}]`).first().click();
      await isSaid(page, say(`desk.claim.${words}`));
      assert.equal(lastSent(asked)[0], `${method} /api/admin/reports/${selector === "report-claim" ? 1 : 3}/claim`);
    }
    await parts(OWNER);
    await press(cards.nth(1), say("desk.reports.hidePost"));
    await isSaid(page, say("admin.msg.reportUpdated"));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/reports/2/resolve", { action: "hide_post" }]);
    await parts(OWNER);
    const recent = cards.first().locator(".hide-recent-form");
    await recent.locator("input").fill("2");
    let question = answersNext(person, false);
    const sent = sentOf(asked).length;
    await press(recent, say("desk.hideRecent.button"));
    assert.match((await question).words, /odd_one/);
    await isSaid(page, "");
    assert.equal(sentOf(asked).length, sent, "no is no");
    // On a page with a title, which is where the keyboard goes when the button is gone.
    await page.evaluate(async () => (await import("/js/core/router.js")).navigate("/recover-owner"));
    await parts(OWNER);
    await recent.locator("input").fill("2");
    question = answersNext(person, true);
    await press(recent, say("desk.hideRecent.button"));
    await question;
    await isSaid(page, say("admin.msg.hidRecent.other", { count: 2 }));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/users/40/hide-recent", { count: 2 }]);
    await eventually("the keyboard carries on at the title", async () => await desk(page).locator("h1").count() > 0 && await focusIsOn(desk(page).locator("h1").first()));

    const log = [
      { action: "hide", stillHidden: true, targetId: 70, target: { username: "odd_one" }, reason: "WempoGPT first pass: spam", createdAt: WHEN },
      { action: "hide", stillHidden: false, targetId: 71, target: {}, reason: "word list", createdAt: WHEN },
      { action: "ban", banHours: 24, target: { username: "odd_one" }, reason: "WempoGPTs", createdAt: WHEN }, { action: "report", target: { username: "odd_one" }, reason: "links", createdAt: WHEN },
    ];
    const drawLog = () => draw(page, "desk/reports", "automod", { actions: log });
    await drawLog();
    const heads = page.locator(".automod-entry .report-queue-head");
    assert.deepEqual((await textsOf(heads)).map((text) => text.split(" bot")[0].trim()).slice(1), [say("admin.automodHid", { user: "?" }), say("admin.automodBanned", { user: "odd_one", hours: 24 }), say("admin.automodReported", { user: "odd_one" })]);
    assert.deepEqual(await heads.evaluateAll((all) => all.map((one) => one.childElementCount)), [1, 0, 0, 0], "the helper's own work says so");
    assert.equal(await page.locator("[data-action=post-restore]").count(), 1, "what's back already can't be put back");
    await page.locator("[data-action=post-restore]").click();
    await isSaid(page, say("admin.msg.restored.one", { count: 1 }));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/posts/unhide", { ids: [70] }]);

    holds = [{ postId: 70, holds: [{ id: 3, holderKind: "staff", mayRelease: true }, { id: 4, holderKind: "automod", mayRelease: true }, { id: "C9", holderKind: "case", mayRelease: false }] }];
    await drawLog();
    await page.locator("[data-action=post-restore]").click();
    await isRefused(page, "still held");
    const release = page.locator(".release-holds");
    assert.equal(await release.getByText(say("desk.holds.caseHold", { id: "C9" })).count(), 1);
    await release.getByLabel(say("desk.holds.hold", { kind: "automod", id: 4 })).check();
    await release.locator("[name=reason]").fill("it's fine");
    await press(release, say("desk.holds.release"));
    await isSaid(page, say("admin.msg.restored.one", { count: 1 }));
    assert.deepEqual(lastSent(asked)[1], { ids: [70], release: [4], reason: "it's fine" }, "only what was ticked is let go");
    holds = [{ postId: 70, holds: [{ id: 5, holderKind: "owner", mayRelease: false }] }];
    await drawLog();
    await page.locator("[data-action=post-restore]").click();
    await isRefused(page, "still held");
    assert.equal(await release.count(), 0, "nothing to let go of");
    await draw(page, "desk/member-tools", "memberPeek", { member: { username: "new_one" }, publicCount: 0, activeBan: null, posts: [] });
    await says(page.locator(".member-peek .empty-state"), say("desk.peek.empty"));
  });
});

test("bans, the member search and appeals: what each says, and what the buttons send", async () => {
  const members = [
    { id: 40, username: "odd one", role: "member", banned: true, banReason: "ads", banExpiresAt: Date.parse(WHEN) / 1000 }, { id: 41, username: "gone_one", role: "member", banned: true },
    { id: 42, username: "fine_one", role: "admin", banned: false },
  ];
  await onAPlayedPage("page2-bans", ({ path }) => {
    if (path.startsWith("/api/admin/users/search")) return { members: path.endsWith("q=odd%20o") ? members : [] };
    return path.startsWith("/api/admin/") ? {} : undefined;
  }, async (page, asked) => {
    const drawBans = () => draw(page, "desk/people-pages", "bans", { bans: [{ user: { id: 40, username: "odd_one" }, reason: "ads", expiresAt: WHEN }, { user: { id: 41, username: "gone_one" }, reason: "worse" }] });
    await drawBans();
    const cards = page.locator(".ban-card");
    assert.deepEqual(await cards.evaluateAll((all) => all.map((one) => one.querySelectorAll(":scope > p").length)), [2, 1], "a ban for good has no end");
    assert.match(await cards.first().textContent(), day);
    const find = page.locator("[data-form=admin-member-search]");
    await find.locator("input").fill(" odd o ");
    await find.locator("input").press("Enter");
    const rows = page.locator(".member-search-row");
    await eventually("three members", async () => await rows.count() === 3);
    const info = await textsOf(page.locator(".member-search-ban-info"));
    assert.match(info[0], /^banned: ads — expires 4\/5\/2026/);
    assert.equal(info[1], say("desk.bans.bannedInfoPermanent", { reason: say("desk.bans.noReasonRecorded") }));
    assert.deepEqual(await rows.evaluateAll((all) => all.map((one) => one.querySelectorAll("[data-form=admin-unban]").length)), [1, 1, 0]);
    assert.equal(await rows.first().getByRole("link").getAttribute("href"), "/users/odd%20one");
    await find.locator("input").fill("nobody");
    await find.locator("input").press("Enter");
    await lists(page.locator(".member-search-results .empty-state"), [say("desk.bans.noMatch")]);
    await cards.first().locator("[name=reason]").fill("sorry");
    await press(cards.first(), say("desk.bans.unbanUser"));
    await isSaid(page, say("admin.msg.unbanned"));
    assert.deepEqual(lastSent(asked), ["DELETE /api/admin/users/40/bans", { reason: "sorry" }]);

    const drawAppeals = () => draw(page, "desk/people-pages", "appeals", { appeals: [
      { id: 1, username: "odd_one", kind: "ban", banReason: "ads", body: "please", status: "pending", createdAt: WHEN },
      { id: 2, username: "odd_one", kind: "case", caseId: "AB12", caseOutcome: "permanent_ban", body: "please", status: "approved", createdAt: WHEN, decidedAt: "2026-06-07T12:00:00Z" },
      { id: 3, username: "odd_one", kind: "old", body: "please", status: "denied", createdAt: WHEN, decidedAt: "2026-06-07T12:00:00Z" }, { id: 4, username: "odd_one", kind: "case", body: "please", status: "pending", createdAt: WHEN },
    ] });
    await drawAppeals();
    const appeals = page.locator(".appeal-card");
    const lines = await textsOf(appeals.locator(".muted"));
    assert.deepEqual(lines.filter((_, index) => index % 2 === 0), [say("desk.appeals.kindBan"), say("desk.appeals.kindCase", { id: "AB12", outcome: say("modnotice.outcome.permanentBan") }), say("desk.appeals.kindLegacy"), say("desk.appeals.kindCase", { id: "?", outcome: "?" })]);
    assert.match(lines[1], /^waiting for review, filed 4\/5\/2026/);
    assert.match(lines[3], /^approved 6\/7\/2026/);
    assert.match(lines[5], /^denied 6\/7\/2026/);
    assert.deepEqual(await appeals.evaluateAll((all) => all.map((one) => one.querySelectorAll("form").length)), [2, 0, 0, 2]);
    assert.equal(await appeals.nth(2).getByText(say("desk.appeals.banReason", { reason: say("desk.appeals.noReason") })).count(), 1);
    for (const [button, verdict, words] of [["approveButton", "approve", "approved"], ["denyButton", "deny", "denied"]]) {
      await drawAppeals();
      await press(appeals.last(), say(`desk.appeals.${button}`));
      await isSaid(page, say(`appeals.${words}`));
      assert.equal(lastSent(asked)[0], `POST /api/admin/appeals/4/${verdict}`);
    }
  });
});

test("who and what waits for a yes: turned away once, still let in later, and posts handed to somebody", async () => {
  const entry = (id, more = {}) => ({ id, username: `new_${id}`, createdAt: WHEN, ...more });
  let queue = { pending: [entry(1), entry(2)], rejected: [entry(3, { decidedAt: "2026-06-07T12:00:00Z" })] };
  let handed = { mine: [], all: [{ id: 50, rootId: 49, isReply: true, author: "member_a", preview: "look here", assignee: { username: "admin_c" }, assignedAt: WHEN }] };
  let fails = false;
  await onAPlayedPage("page2-waiting", ({ method, path }) => {
    if (fails && method !== "GET") return [500, {}];
    if (path === "/api/admin/member-approvals") return queue;
    if (path === "/api/admin/assignments") return handed;
    return path.startsWith("/api/admin/") ? {} : undefined;
  }, async (page, asked) => {
    await draw(page, "desk/people-pages", "approvals", queue);
    const [pending, rejected] = ["pending", "rejected"].map((part) => page.locator(`.member-approvals-${part}`));
    const status = page.locator(".member-approvals-status");
    assert.deepEqual(await textsOf(pending.locator(".muted")), Array(2).fill(say("memberApprovals.signedUp", { date: "4/5/2026" })));
    assert.deepEqual(await textsOf(rejected.locator(".muted")), [say("memberApprovals.rejectedOn", { date: "6/7/2026" })]);
    assert.deepEqual(await textsOf(rejected.getByRole("button")), [say("memberApprovals.approve")], "a no isn't said twice");
    queue = { pending: [entry(2)], rejected: [entry(1), entry(3)] };
    await press(pending.locator("li").first(), say("memberApprovals.reject"));
    await says(status, say("memberApprovals.rejected", { username: "new_1" }));
    assert.equal(lastSent(asked)[0], "POST /api/admin/member-approvals/1/reject");
    assert.ok(await focusIsOn(pending));
    queue = { pending: [], rejected: [entry(1)] };
    await press(rejected.locator("li").last(), say("memberApprovals.approve"));
    await says(status, say("memberApprovals.approved", { username: "new_3" }));
    await lists(pending.locator("li"), [say("memberApprovals.nonePending")]);
    fails = true;
    await press(rejected, say("memberApprovals.approve"));
    await says(status, say("api.requestFailed", { status: 500 }));

    await draw(page, "desk/people-pages", "heldPosts", { pending: [entry(8, { isReply: true, preview: "a reply" })], rejected: [] });
    const held = page.locator(".post-approvals-pending");
    assert.equal((await held.locator(".muted").textContent()).trim(), say("postApprovals.meta", { kind: say("postApprovals.reply"), date: "4/5/2026" }));
    assert.equal(await held.getByRole("link").getAttribute("href"), "/posts/8");
    await lists(page.locator(".post-approvals-rejected li"), [say("postApprovals.noneRejected")]);

    await draw(page, "desk/people-pages", "assigned", handed);
    const parts = page.locator(".assignment-list");
    assert.deepEqual(await parts.evaluateAll((all) => all.map((one) => one.querySelectorAll("li").length)), [0, 1]);
    await lists(parts.first().locator("p"), [say("assign.empty")]);
    const link = parts.last().locator(".assignment-link");
    assert.deepEqual([await link.getAttribute("href"), await link.textContent()], ["/posts/49", say("assign.reply", { author: "member_a" })]);
    assert.equal(await parts.last().locator(".assignment-meta").textContent(), `${say("assign.with", { assignee: "admin_c" })} · 4/5/2026`);
    await parts.getByRole("button").click();
    await says(parts.getByRole("button"), say("assign.failed"));
    fails = false;
    handed = { mine: [], all: [] };
    await parts.getByRole("button").click();
    await eventually("it's let go", async () => await parts.locator("p").count() === 2);
    assert.equal(lastSent(asked)[0], "DELETE /api/admin/assignments/post/50");
  });
});

test("pictures, styles and hidden posts: each says what it is, sends its version, and only what staff hid can come back", async () => {
  const pixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  await onAPlayedPage("page2-media", ({ path }) => (path.startsWith("/api/admin/") ? {} : undefined), async (page, asked) => {
    const lists4 = () => [
      [{ id: 5, postId: 50, uploader: "member_a", createdAt: WHEN, chunkCount: 2, mime: "image/png", sizeBytes: 1500 }],
      [{ userId: 40, username: "odd_one", uploadedAt: WHEN, avatarUrl: pixel, pendingVersion: "v7" }, { userId: 41, username: "new_one", uploadedAt: WHEN, avatarUrl: pixel }],
      [{ id: 6, uploader: "member_b", createdAt: WHEN, previewUrl: pixel }], [{ id: 7, name: "blob", uploader: "member_b", createdAt: WHEN, previewUrl: pixel }],
    ];
    const show = () => draw(page, "desk/media", "media", lists4());
    await show();
    assert.match((await textsOf(page.locator(".attachment-queue .muted")))[0], /image\/png.*\b2 KB/i);
    const gif = page.locator(".gif-review-card");
    const play = gif.locator(".still-gif-toggle");
    const look = () => gif.locator("img").evaluate((image) => [image.hidden, image.hasAttribute("src")]);
    assert.deepEqual([await play.textContent(), await look()], ["▶", [true, false]], "less motion: it waits");
    await play.click();
    assert.deepEqual([await play.textContent(), await play.getAttribute("aria-pressed"), await look()], ["⏸", "true", [false, true]]);
    await play.click();
    assert.deepEqual([await play.textContent(), await play.getAttribute("aria-pressed"), await look()], ["▶", "false", [true, false]]);
    assert.deepEqual(await page.locator(".emoji-review-previews img").evaluateAll((all) => all.map(({ width, alt }) => [width, alt])), [[24, say("desk.media.emojiAlt", { name: "blob" })], [96, ""]]);
    for (const [selector, path, words, body] of [
      ["[data-form=admin-attachment-approve] button", "attachments/5/approve", "imageApproved"], ["[data-form=admin-attachment-reject] button", "attachments/5/reject", "imageRejected"],
      [".avatar-card:first-child [data-form=admin-avatar-approve] button", "avatars/40/approve", "avatarApproved", { pendingVersion: "v7" }], [".avatar-card:last-child [data-form=admin-avatar-reject] button", "avatars/41/reject", "avatarRejected", {}],
      ["[data-action=gif-approve]", "gifs/6/approve", "gifApproved"], ["[data-action=gif-reject]", "gifs/6/reject", "gifRejected"],
      ["[data-action=emoji-approve]", "emoji/7/approve", "emojiApproved"], ["[data-action=emoji-reject]", "emoji/7/reject", "emojiRejected"],
    ]) {
      await show();
      await page.locator(selector).click();
      await isSaid(page, say(`admin.msg.${words}`));
      assert.deepEqual(lastSent(asked), [`POST /api/admin/${path}`, body ?? null], path);
    }
    const showCss = () => draw(page, "desk/media", "css", { cssSubmissions: [{ username: "odd_one", bytes: 12, css: "a { b: c }", userId: 40, version: "x/1" }] });
    for (const [button, verdict, words] of [["approve", "approve", "cssApproved"], ["reject", "reject", "cssRejected"]]) {
      await showCss();
      await press(desk(page), say(`admin.${button}`));
      await isSaid(page, say(`admin.msg.${words}`));
      assert.equal(lastSent(asked)[0], `POST /api/admin/css/40/${verdict}?version=x%2F1`);
    }
    const post = (id, more) => ({ id, threadId: 70, author: { username: "odd_one" }, body: `words ${id}`, createdAt: WHEN, visibility: "hidden", ...more });
    await draw(page, "desk/media", "hidden", { hidden: [
      post(70, { autoModReason: "links" }), post(71, { banReason: "ads", autoModReason: "links" }), post(72, { banReason: "ads", banExpiresAt: "2026-06-07T12:00:00Z", visibility: "public" }), post(73, { staged: true }),
    ] });
    const heads = await textsOf(page.locator(".hidden-post-head"));
    assert.deepEqual([heads[0], heads[1], heads[3]], [say("admin.hiddenByAutoMod", { author: "odd_one", reason: "links" }), say("admin.hiddenBanPermanent", { author: "odd_one", reason: "ads" }), say("admin.hiddenPostPermanent", { author: "odd_one" })]);
    assert.match(heads[2], /^odd_one — ban: ads \(until 6\/7\/2026/);
    assert.deepEqual(await page.locator("[data-action=post-restore]").evaluateAll((all) => all.map((one) => one.dataset.postId)), ["70", "71"]);
  });
});

test("the staff's buttons on a post: a pin's last whole day, a lock's reason, a notice that changed or didn't", () => onAPlayedPage("page2-buttons", ({ path }) => (path === "/api/banner" ? { banner: { postId: 12, excerpt: "look here" } } : path.startsWith("/api/admin/") ? {} : undefined), async (page, asked, person) => {
  await switchOn(page, "banner");
  const button = async (action, data = {}) => {
    await page.evaluate(({ name, more }) => {
      const made = Object.assign(document.createElement("button"), { type: "button", id: "tried", textContent: "try" });
      Object.assign(made.dataset, { action: name, postId: "12", ...more });
      document.querySelector("#main-content").replaceChildren(made);
    }, { name: action, more: data });
    await page.locator("#tried").click();
  };
  for (const [action, method, path, words] of [
    ["thread-pin", "POST", "threads/12/pin", "admin.msg.threadPinned"], ["thread-unpin", "POST", "threads/12/unpin", "admin.msg.threadUnpinned"], ["thread-unlock", "DELETE", "threads/12/lock", "threadLock.unlocked"],
    ["thread-unlist", "PUT", "threads/12/unlist", "unlist.unlisted"], ["thread-relist", "DELETE", "threads/12/unlist", "unlist.relisted"], ["banner-set", "PUT", "banner", "banner.made"], ["banner-clear", "DELETE", "banner", "banner.removed"],
  ]) {
    await button(action);
    await isSaid(page, say(words));
    assert.equal(lastSent(asked)[0], `${method} /api/admin/${path}`);
    if (action !== "banner-set") continue;
    assert.deepEqual(lastSent(asked)[1], { postId: 12 });
    await says(page.locator(".site-banner-text"), "look here", "the banner at once");
  }
  const nothingSent = async (run) => {
    const before = sentOf(asked).length;
    await run();
    await page.evaluate(() => new Promise((done) => { setTimeout(done); }));
    assert.equal(sentOf(asked).length, before);
  };
  await nothingSent(async () => {
    const question = answersNext(person, null);
    await button("thread-lock");
    assert.equal((await question).words, say("threadLock.reasonPrompt"));
  });
  let question = answersNext(person, "off topic");
  await button("thread-lock");
  await question;
  await isSaid(page, say("threadLock.locked"));
  assert.deepEqual(lastSent(asked), ["PUT /api/admin/threads/12/lock", { reason: "off topic" }]);
  await nothingSent(async () => {
    question = answersNext(person, " same words ");
    await button("post-notice-edit", { noticeText: "same words" });
    assert.equal((await question).usual, "same words");
  });
  for (const [answer, method, body, words] of [["new words", "PUT", { text: "new words" }, "postNotices.saved"], [" ", "DELETE", null, "postNotices.cleared"]]) {
    question = answersNext(person, answer);
    await button("post-notice-edit", { noticeText: "same words" });
    await question;
    await isSaid(page, say(words));
    assert.deepEqual(lastSent(asked), [`${method} /api/admin/post-notices/12`, body]);
  }

  // The day of a pin, with the option for it switched on.
  const pin = async (typed, atHome) => {
    await switchOn(page, "pin-options");
    page.removeAllListeners("dialog");
    const answers = [typed, atHome];
    const heard = async (dialog) => {
      const answer = answers.shift();
      if (answer === null || answer === false) await dialog.dismiss();
      else await dialog.accept(answer === true ? undefined : answer);
    };
    page.on("dialog", heard);
    await button("thread-pin");
  };
  for (const wrong of ["2027-02-30", "tomorrow", "2027-13-01"]) {
    await nothingSent(async () => {
      await pin(wrong, true);
      await isRefused(page, say("pinOptions.badDate"));
    });
    await page.evaluate(() => { document.querySelector("#error-message").textContent = ""; });
  }
  await nothingSent(() => pin(null, true));
  assert.equal(await page.locator("#error-message").textContent(), "", "changing your mind isn't a mistake");
  await pin("2027-01-31", false);
  await isSaid(page, say("admin.msg.threadPinned"));
  assert.deepEqual(lastSent(asked), ["PUT /api/admin/threads/12/pin-options", { until: Date.UTC(2027, 1, 1) / 1000, global: false }]);
  await pin("", true);
  await eventually("a pin without an end", () => lastSent(asked)[1].until === null);
  assert.equal(lastSent(asked)[1].global, true);
}));

test("what staff do to an account: a ban's length, a role with or without a reason, an account erased", () => onAPlayedPage("page2-account", ({ path }) => (path.startsWith("/api/admin/") ? {} : undefined), async (page, asked) => {
  const ban = () => draw(page, "desk/member-tools", "banForm", { id: 40, username: "odd_one" }, OWNER);
  await ban();
  await desk(page).locator("[name=reason]").fill("ads");
  await press(desk(page), say("desk.bans.banButton"));
  await isSaid(page, say("admin.msg.banned"));
  assert.deepEqual(lastSent(asked), ["POST /api/admin/users/40/bans", { reason: "ads" }]);
  await ban();
  assert.deepEqual(await desk(page).locator("option").evaluateAll((all) => all.map(({ value }) => value)), ["0", "24", "72", "168", "720"]);
  await desk(page).locator("[name=reason]").fill("ads");
  await desk(page).locator("[name=duration]").selectOption("72");
  await desk(page).locator("[name=ipBan]").check();
  await press(desk(page), say("desk.bans.banButton"));
  await isSaid(page, say("admin.msg.bannedTimed"));
  const { expiresAt, ipBan } = lastSent(asked)[1];
  assert.equal(ipBan, true);
  assert.ok(Math.abs(expiresAt - Date.now() / 1000 - 72 * 3600) < 60, "three days from now");
  for (const [form, reason, body, words] of [["admin-promote", "", {}, "promoted"], ["admin-demote", "asked for it", { reason: "asked for it" }, "demoted"]]) {
    await draw(page, "desk/member-tools", "reasonForm", form, 40, "why", "go");
    await desk(page).locator("[name=reason]").fill(reason);
    await press(desk(page), "go");
    await isSaid(page, say(`admin.msg.${words}`));
    assert.deepEqual(lastSent(asked), [`POST /api/admin/users/40/${form.slice(6)}`, body]);
  }
  const plainForm = (name, field, value) => page.evaluate((call) => {
    const made = document.createElement("form");
    Object.assign(made.dataset, { form: call.name, userId: "40" });
    made.append(Object.assign(document.createElement("input"), { name: call.field, value: call.value }), Object.assign(document.createElement("button"), { textContent: "go" }));
    document.querySelector("#main-content").replaceChildren(made);
  }, { name, field, value });
  await plainForm("admin-age-hold", "ageGroup", "adult");
  await press(desk(page), "go");
  await isSaid(page, say("admin.msg.ageHoldCleared"));
  assert.deepEqual(lastSent(asked), ["POST /api/admin/users/40/age-hold", { ageGroup: "adult" }]);
  await plainForm("admin-erase", "confirm", " odd_one ");
  await press(desk(page), "go");
  await isSaid(page, say("admin.msg.erased"));
  assert.deepEqual(lastSent(asked), ["POST /api/admin/users/40/erase", { confirm: "odd_one" }]);
  assert.equal(new URL(page.url()).pathname, "/", "the page about them is gone");
}));
