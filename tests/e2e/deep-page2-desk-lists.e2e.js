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

// The desk's own lists and switches, with the forum's answers played: watched
// words, fields for profiles, silences, posts handled in one go, the staff
// log, everything that opens under a site setting, the settings themselves
// and the owner's own wording.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { draw, lastSent, lists, onAPlayedPage, press, says, sentOf, textsOf } from "./deep-page2-kit.js";
import { focusIsOn } from "./deep-page1-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const desk = (page) => page.locator("#main-content");
/** A small server for one list: rows() is what it holds, change() what a write does to it. */
const listServer = (path, rows, change = () => ({})) => ({ method, path: asked, body }) => {
  if (!asked.startsWith(path)) return undefined;
  return method === "GET" ? rows() : change({ method, path: asked, body });
};

test("watched words: groups in the picker's order, a swap only where it means something, and what goes wrong is said", async () => {
  let words = [
    { action: "link", word: "wiki", replacement: "https://wiki.example/" }, { action: "block", word: "bad one" }, { action: "nonsense", word: "x" },
    { action: "block", word: "worse one" }, { action: "flag", word: "" },
  ];
  let fails = false;
  await onAPlayedPage("page2-words", listServer("/api/admin/watched-words", () => ({ words }), ({ method, body }) => {
    if (fails) return [500, {}];
    if (method === "PUT") words = [body];
    else words = [];
    return {};
  }), async (page, asked) => {
    await draw(page, "desk/word-lists", "watchedWords", { words });
    const list = page.locator(".watched-words-list");
    const status = page.locator(".watched-words-status");
    assert.deepEqual(asked, [], "a list the page brought along isn't asked for again");
    await lists(list.locator("h4"), [say("watchedWords.action.block"), say("watchedWords.action.link")]);
    await lists(list.locator("code"), ["bad one", "worse one", "wiki", "https://wiki.example/"]);
    const swap = page.getByLabel(say("watchedWords.replacement"));
    const kind = page.locator(".watched-words-action");
    for (const [action, isShown] of [["block", false], ["replace", true], ["flag", false], ["link", true], ["require_approval", false]]) {
      await kind.selectOption(action);
      assert.equal(await swap.isVisible(), isShown, action);
      assert.equal(await swap.getAttribute("placeholder"), action === "link" ? "https://" : "", action);
    }
    await kind.selectOption("replace");
    await swap.fill(" other words ");
    await kind.selectOption("block");
    await page.locator("[name=word]").fill("  rude  ");
    await press(desk(page), say("watchedWords.add"));
    await says(status, say("watchedWords.saved"));
    assert.deepEqual(lastSent(asked), ["PUT /api/admin/watched-words", { action: "block", word: "rude", replacement: "" }], "a hidden swap isn't sent");
    assert.equal(await page.locator("[name=word]").inputValue(), "");
    await kind.selectOption("replace");
    await page.locator("[name=word]").fill("cat & dog");
    await swap.fill(" pets ");
    await press(desk(page), say("watchedWords.add"));
    await lists(list.locator("code"), ["cat & dog", "pets"]);
    assert.equal(lastSent(asked)[1].replacement, "pets");

    fails = true;
    await press(list, say("watchedWords.remove"));
    await says(status, say("api.requestFailed", { status: 500 }));
    assert.equal(await list.getByRole("button").isEnabled(), true, "and it can be tried again");
    fails = false;
    await press(list, say("watchedWords.remove"));
    await lists(list, [say("watchedWords.none")]);
    assert.equal(lastSent(asked)[0], "DELETE /api/admin/watched-words?action=replace&word=cat+%26+dog");
  });
});

test("fields for profiles: choices only for a pick, a full list takes no more, and removing asks twice", async () => {
  let fields = [
    { id: 4, label: "Favourite game", kind: "dropdown", options: ["Chess", "Go"], filled: 12, showOnProfile: true, editable: false },
    { id: 5, label: "Likes cats", kind: "checkbox", options: [], filled: 0, showOnProfile: false, editable: true },
    { id: 6, label: "From the future", kind: "hologram" },
  ];
  const max = 3;
  await onAPlayedPage("page2-fields", listServer("/api/admin/user-fields", () => ({ fields, max }), ({ method, path }) => {
    if (method === "DELETE") fields = fields.filter(({ id }) => !path.endsWith(`/${id}`));
    if (method === "POST") fields = [...fields, { id: 9, label: "new", kind: "text" }];
    return {};
  }), async (page, asked) => {
    await draw(page, "desk/user-fields", "userFields", { fields, max });
    const text = (name, vars) => say(`userFields.desk.${name}`, vars);
    const rows = page.locator(".user-fields-row");
    const add = desk(page).getByRole("button", { name: text("add") });
    assert.equal(await rows.count(), 2, "a kind this page doesn't know stays away");
    assert.deepEqual(await textsOf(rows.locator(".chip")), [text("kindDropdown"), text("kindCheckbox")]);
    assert.deepEqual(await textsOf(rows.locator(".user-fields-options")), ["Chess · Go"]);
    assert.deepEqual(await textsOf(rows.locator(".user-fields-head .muted")), [text("filled", { count: 12 }), text("filled", { count: 0 })]);
    assert.deepEqual(await rows.locator("input").evaluateAll((boxes) => boxes.map(({ checked }) => checked)), [true, false, false, true]);
    assert.equal(await add.isDisabled(), true, "the list is full");

    const remove = rows.first().getByRole("button");
    await remove.click();
    await says(remove, text("removeConfirm"));
    assert.deepEqual(sentOf(asked), [], "one click removes nothing");
    await remove.click();
    await eventually("the field is gone", async () => await rows.count() === 1);
    assert.deepEqual(sentOf(asked), [["DELETE /api/admin/user-fields/4", null]]);
    await eventually("there's room again", () => add.isEnabled());
    await rows.getByLabel(text("showOnProfile")).check();
    await eventually("a tick is sent", () => sentOf(asked).length === 2);
    assert.deepEqual(lastSent(asked), ["PATCH /api/admin/user-fields/5", { showOnProfile: true }]);

    const form = page.locator(".user-fields-form");
    const choices = form.locator("[name=options]");
    assert.equal(await choices.isVisible(), false);
    await form.locator("select").selectOption("dropdown");
    await choices.fill(" red \n\n blue\n");
    await form.locator("[name=label]").fill(" Colour ");
    await form.getByLabel(text("editable")).uncheck();
    await add.click();
    await says(page.locator(".user-fields-status"), say("userFields.saved"));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/user-fields", { label: "Colour", kind: "dropdown", showOnProfile: true, editable: false, options: ["red", "blue"] }]);
    assert.deepEqual([await choices.inputValue(), await form.locator("[name=label]").inputValue()], ["", ""], "ready for the next one");
    assert.equal(await add.isDisabled(), true, "full again");
    fields = fields.slice(1);
  });
});

test("silences, posts hidden in one go and a moved reply: what's sent, and what each says after it", async () => {
  let silences = [{ userId: 31, username: "loud_one", expiresAt: "2031-02-03T04:05:06.000Z" }];
  await onAPlayedPage("page2-panels", ({ method, path }) => {
    if (path === "/api/admin/silence" && method === "GET") return { silences };
    if (path.startsWith("/api/admin/silence/")) silences = [];
    if (path === "/api/admin/bulk-hide") return { hidden: 2, skipped: 1 };
    if (path === "/api/admin/posts/unhide") return { restored: 3 };
    if (path === "/api/admin/move-reply") return [400, {}];
    return path.startsWith("/api/admin/") ? {} : undefined;
  }, async (page, asked) => {
    await draw(page, "desk/staff-panels", "silence", { silences });
    const [name, hours, reason] = ["name", "hours", "reason"].map((part) => page.locator(`.silence-${part}`));
    assert.match((await textsOf(page.locator(".silence-row")))[0], /^loud_one · until 2031-02-03 04:05/);
    assert.equal(await hours.getAttribute("max"), "8784");
    await name.fill(" other_one ");
    await hours.fill("36");
    await reason.fill("too loud");
    await reason.press("Enter");
    await eventually("the fields are empty again", async () => (await name.inputValue()) + (await hours.inputValue()) + (await reason.inputValue()) === "");
    assert.deepEqual(lastSent(asked), ["POST /api/admin/silence", { username: "other_one", hours: 36, reason: "too loud" }]);
    await press(desk(page), say("staffTools.lift"));
    await lists(page.locator(".silence-list li"), [say("staffTools.none")]);
    assert.equal(lastSent(asked)[0], "DELETE /api/admin/silence/31");

    await draw(page, "desk/staff-panels", "bulkActions");
    const status = page.locator(".bulk-panel [role=status]");
    const before = sentOf(asked).length;
    for (const wrong of ["12 and 13", "0", Array.from({ length: 51 }, (_, index) => index + 1).join(" ")]) {
      await page.locator(".bulk-ids").fill(wrong);
      await press(desk(page), say("staffTools.hide"));
      await says(status, say("staffTools.postIds"));
      await page.evaluate(() => { document.querySelector(".bulk-panel [role=status]").textContent = ""; });
    }
    assert.equal(sentOf(asked).length, before, "nothing wrong was sent");
    await page.locator(".bulk-ids").fill("12, 15\n12 18");
    await page.locator(".bulk-reason").fill("a wave of ads");
    await press(desk(page), say("staffTools.hide"));
    await says(status, say("staffTools.bulkDone", { count: 2, skipped: 1 }));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/bulk-hide", { ids: [12, 15, 18], reason: "a wave of ads" }]);
    await press(desk(page), say("staffTools.restore"));
    await says(status, say("staffTools.bulkDone", { count: 3, skipped: 0 }));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/posts/unhide", { ids: [12, 15, 18] }]);

    await draw(page, "desk/staff-panels", "moveReply");
    await page.locator(".move-reply").fill("77");
    await page.locator(".move-root").fill("70");
    await page.locator(".move-reason").fill("wrong thread");
    await press(desk(page), say("staffTools.move"));
    await says(page.locator(".move-panel [role=status]"), say("api.requestFailed", { status: 400 }));
    assert.deepEqual(lastSent(asked)[1], { replyId: 77, rootId: 70, reason: "wrong thread" });
    assert.equal(await desk(page).getByRole("button").isEnabled(), true);
  });
});

test("the staff log goes back a page at a time until there is no more", () => onAPlayedPage("page2-log", ({ path }) => {
  if (path === "/api/admin/actions?before=50") return { actions: [{ at: "2026-02-01T10:00:00Z", method: "PUT", path: "/two" }], nextBefore: 20 };
  if (path === "/api/admin/actions?before=20") return { actions: [{ at: "2026-01-01T10:00:00Z", actor: { username: "wempo_owner" }, method: "DELETE", path: "/three" }], nextBefore: null };
  return undefined;
}, async (page, asked) => {
  await draw(page, "desk/staff-log", "staffLog", { actions: [{ at: "2026-03-01T10:00:00Z", actor: { username: "admin_c" }, method: "POST", path: "/one" }], nextBefore: 50 });
  const older = desk(page).getByRole("button", { name: say("chat.loadOlder") });
  const rows = page.locator(".desk-cases-events li");
  await older.click();
  await eventually("the second page is there", async () => await rows.count() === 2);
  await older.click();
  await eventually("the third page is there", async () => await rows.count() === 3);
  assert.deepEqual((await textsOf(rows)).map((text) => text.replace(/^.*?[AP]M/, "")), [" · admin_c · POST /one", " · ? · PUT /two", " · wempo_owner · DELETE /three"]);
  await older.waitFor({ state: "hidden" });
  assert.equal(asked.length, 2);
  await draw(page, "desk/staff-log", "staffLog", { actions: [], nextBefore: null });
  await lists(page.locator("#main-content .empty-state"), [say("desk.cases.logEmpty")]);
  await draw(page, "desk/staff-log", "staffLog", { actions: [{ at: "2026-03-01T10:00:00Z", method: "POST", path: "/one" }], nextBefore: null });
  assert.equal(await page.locator("#main-content button").isVisible(), false, "a short log has nothing older");
}));

/** Draws what opens under one setting. */
const drawPanel = (page, key) => page.evaluate(async (setting) => {
  const { SETTING_PANELS } = await import("/js/desk/setting-panels.js");
  document.querySelector("#main-content").replaceChildren(SETTING_PANELS[setting]());
}, key);

test("under a setting: invite codes with their link, permalinks to three places, and screened links that say what was reported", async () => {
  const held = {
    "/api/admin/invite-codes": { codes: [{ id: 3, left: 2, expiresAt: "2031-05-06T12:00:00Z", by: "admin_c" }, { id: 4, left: 1, expiresAt: "2031-05-07T12:00:00Z" }] },
    "/api/admin/permalinks": { permalinks: [{ from: "/t/a b/1", to: { kind: "post", value: 12 } }, { from: "/old", to: { kind: "path", value: "/rules" } }] },
    "/api/admin/screened-urls": { entries: [
      { url: "spam.example", action: "flag", matches: 2, recent: [
        { link: "https://spam.example/a", postId: 5, reported: true, at: "2026-04-05T06:07:08Z" }, { link: "https://spam.example/b", postId: 6 },
      ] },
      { url: "odd.example", action: "watch", matches: 0, recent: [] },
    ] },
  };
  await onAPlayedPage("page2-under", ({ method, path }) => {
    const [address] = path.split("?");
    if (method === "GET") return held[address];
    return path === "/api/admin/invite-codes" ? { code: "ABC-123" } : {};
  }, async (page, asked) => {
    await drawPanel(page, "invite_only");
    const rows = page.locator(".invite-codes-list li");
    await eventually("both codes are there", async () => await rows.count() === 2);
    assert.deepEqual((await textsOf(rows)).map((text) => text.replace(/\s+/g, " ")), [`2 uses left, expires 5/6/2031 @admin_c${say("inviteCodes.revoke")}`, `1 uses left, expires 5/7/2031${say("inviteCodes.revoke")}`]);
    await page.getByLabel(say("inviteCodes.uses")).fill("5");
    await page.getByLabel(say("inviteCodes.days")).fill("7");
    await press(desk(page), say("inviteCodes.create"));
    const { origin } = new URL(page.url());
    await says(page.locator(".invite-codes-fresh"), say("inviteCodes.created", { code: "ABC-123", link: `${origin}/register?invite=ABC-123` }));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/invite-codes", { uses: 5, days: 7 }]);
    await rows.first().getByRole("button").click();
    await eventually("the code is taken back", () => lastSent(asked)[0] === "DELETE /api/admin/invite-codes/3");

    await drawPanel(page, "permalinks");
    const links = page.locator(".permalinks-list li");
    await eventually("both links are there", async () => await links.count() === 2);
    assert.deepEqual((await textsOf(links)).map((text) => text.replace(say("permalinks.delete"), "")), [`/t/a b/1 → ${say("permalinks.toPost", { id: 12 })}`, "/old → /rules"]);
    const [from, target] = [page.getByLabel(say("permalinks.from")), page.getByLabel(say("permalinks.target"), { exact: true })];
    for (const [kind, words, body] of [["post", " 14 ", { postId: 14 }], ["path", "/rules", { path: "/rules" }], ["url", "https://good.example/", { url: "https://good.example/" }]]) {
      await from.fill(" /was/here ");
      await page.locator(".permalinks select").selectOption(kind);
      await target.fill(words);
      await press(desk(page), say("permalinks.create"));
      await eventually(`${kind} is sent`, async () => await from.inputValue() === "" && await target.inputValue() === "");
      assert.deepEqual(lastSent(asked), ["POST /api/admin/permalinks", { from: "/was/here", ...body }]);
    }
    await links.first().getByRole("button").click();
    await eventually("the link is taken away", () => lastSent(asked)[0] === "DELETE /api/admin/permalinks?from=%2Ft%2Fa%20b%2F1");

    await drawPanel(page, "screened-urls");
    const entries = page.locator(".screened-urls .permalinks-list > li");
    await eventually("both addresses are there", async () => await entries.count() === 2);
    assert.deepEqual(await textsOf(entries.locator("> span:not(.muted)")), [say("screenedUrls.actionFlag"), say("screenedUrls.actionWatch")]);
    assert.deepEqual(await textsOf(entries.locator("> .muted")), [say("screenedUrls.matches", { count: 2 }), say("screenedUrls.matches", { count: 0 })]);
    const recent = await textsOf(page.locator(".screened-urls-recent li"));
    assert.match(recent[0], /^https:\/\/spam\.example\/a · #5 · 4\/5\/2026.* · reported$/);
    assert.equal(recent[1], "https://spam.example/b · #6");
    assert.equal(await page.locator(".screened-urls-recent a").first().getAttribute("href"), "/posts/5");
    await page.getByLabel(say("screenedUrls.url")).fill(" new.example ");
    await page.locator(".screened-urls select").selectOption("flag");
    await press(desk(page), say("screenedUrls.create"));
    await says(page.locator(".permalinks-status"), say("screenedUrls.saved"));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/screened-urls", { url: "new.example", action: "flag" }]);
    await entries.nth(1).getByRole("button").click();
    await eventually("the address is taken away", () => lastSent(asked)[0] === "DELETE /api/admin/screened-urls?url=odd.example");
  });
});

test("under a setting: a canned reply is changed or left alone, a template comes back the way it was kept, and the legal log says what was decided", async () => {
  let replies = [{ id: "r1", title: "Hello", body: "hello\nthere", uses: 4 }, { id: "r2", title: "Bye", body: "bye" }];
  await onAPlayedPage("page2-canned", ({ method, path, body }) => {
    if (path.startsWith("/api/admin/canned-replies")) {
      if (method === "GET") return { replies };
      if (method === "DELETE") replies = replies.filter(({ id }) => !path.endsWith(`=${id}`));
      return {};
    }
    if (path === "/api/admin/board-templates") return { templates: { general: "say hi" } };
    if (path.startsWith("/api/admin/board-templates?")) return body.template === "fail" ? [500, {}] : { template: body.template.trim() };
    if (path === "/api/admin/dsa-reports") {
      return { reports: [
        { reportId: 8, postId: 80, law: "Some Act", reporter: "member_a", submittedAt: "2026-05-01T08:00:00Z", decision: "action_taken", decidedBy: "admin_c", decidedAt: "2026-05-02T08:00:00Z" },
        { reportId: 9, postId: 90, submittedAt: "2026-05-03T08:00:00Z", decision: "no_action", decidedAt: "2026-05-04T08:00:00Z" },
        { reportId: 10, postId: 100, reporter: "member_b", submittedAt: "2026-05-05T08:00:00Z" },
      ] };
    }
    return undefined;
  }, async (page, asked) => {
    await drawPanel(page, "discourse-templates");
    const rows = page.locator(".canned-replies-admin .permalinks-list > li");
    await eventually("both replies are there", async () => await rows.count() === 2);
    assert.deepEqual(await textsOf(rows.locator(".muted")), [say("cannedReplies.uses", { count: 4 }), say("cannedReplies.uses", { count: 0 })]);
    const [name, body] = [page.getByLabel(say("cannedReplies.replyTitle")), page.getByLabel(say("cannedReplies.replyBody"))];
    const form = page.locator(".canned-replies-form");
    const cancel = form.getByRole("button", { name: say("common.cancel") });
    assert.equal(await cancel.isVisible(), false, "nothing to cancel yet");
    await press(rows.first(), say("common.edit"));
    assert.equal(await name.inputValue() + await body.inputValue(), "Hellohello\nthere");
    assert.ok(await focusIsOn(name));
    await cancel.click();
    assert.equal(await name.inputValue() + await body.inputValue(), "");
    assert.equal(await cancel.isVisible(), false);
    await press(rows.first(), say("common.edit"));
    await name.fill("Hi");
    await press(form, say("common.save"));
    await says(page.locator(".permalinks-status"), say("cannedReplies.saved"));
    assert.deepEqual(lastSent(asked), ["PUT /api/admin/canned-replies?id=r1", { title: "Hi", body: "hello\nthere" }]);
    await name.fill("New");
    await body.fill("words");
    await press(form, say("cannedReplies.create"));
    await eventually("a new one is a new one", () => lastSent(asked)[0] === "POST /api/admin/canned-replies");
    await says(page.locator(".permalinks-status"), say("cannedReplies.saved"));
    await press(rows.first(), say("common.edit"));
    await press(rows.first(), say("common.delete"));
    await eventually("the reply is gone", async () => await rows.count() === 1);
    assert.equal(await name.inputValue(), "", "what was being changed is gone too");
    assert.equal(await cancel.isVisible(), false);
    await press(rows.first(), say("common.edit"));
    assert.equal(await name.inputValue(), "Bye");

    await drawPanel(page, "topic-templates");
    const box = page.locator("#board-template-general");
    await box.waitFor();
    assert.equal(await box.inputValue(), "say hi");
    await box.fill("  say more  ");
    const saver = page.locator(".board-templates-row", { has: box }).getByRole("button");
    await saver.click();
    await says(page.locator(".board-templates-admin .permalinks-status"), say("boardTemplates.saved"));
    assert.equal(await box.inputValue(), "say more", "the box shows what was kept");
    assert.deepEqual(lastSent(asked), ["PUT /api/admin/board-templates?board=general", { template: "  say more  " }]);
    await box.fill("fail");
    await saver.click();
    await says(page.locator(".board-templates-admin .permalinks-status"), say("api.requestFailed", { status: 500 }));

    await drawPanel(page, "dsa-reporting");
    const log = page.locator(".dsa-reports-list li");
    await eventually("all three are there", async () => await log.count() === 3);
    const lines = await textsOf(log);
    assert.match(lines[0], /^report #8 · #80 · Some Act · from member_a · 5\/1\/2026.* · action taken · admin_c · 5\/2\/2026/);
    assert.match(lines[1], /^report #9 · #90 · from \? · .* · no action · \? · 5\/4\/2026/);
    assert.match(lines[2], /^report #10 · #100 · from member_b · .* · waiting for review$/);
  });
});

const settingRows = () => {
  const row = (key, more) => ({ key, labelKey: `modules.label.${more.name}`, descriptionKey: "slowMode.off", category: "posts", type: "bool", value: false, default: false, changed: false, locked: false, ...more });
  return [
    row("canned-one", { name: "cannedReplies", value: true, changed: true, dependents: ["screened-two"] }),
    row("screened-two", { name: "screenedUrls", deps: ["canned-one", "unknown-key"], dependents: ["canned-one"] }),
    row("max_length", { name: "boardTemplates", category: "limits", type: "int", value: 12, default: 10, min: 1, max: 99, changed: true }),
    row("free_text", { name: "boardTemplates", category: "limits", type: "string", value: "", default: "", maxLength: 40, locked: true, changed: true }),
    row("which_one", { name: "boardTemplates", category: "limits", type: "enum", value: "b", default: "a", choices: ["a", "b"] }),
  ];
};
const settingsAnswer = (settings) => ({ settings, categories: [{ id: "posts", labelKey: "slowMode.off" }, { id: "limits", labelKey: "common.edit" }], siteLockUrl: "/site-lock" });

test("site settings: categories count what's shown, the search wants every word, and each row says what it needs and turns off", async () => {
  let rows = settingRows();
  let fails = false;
  await onAPlayedPage("page2-settings", ({ method, path, body }) => {
    if (path !== "/api/admin/settings" || method !== "PUT") return undefined;
    if (fails) return [500, {}];
    rows = rows.map((row) => (row.key === body.key ? { ...row, value: body.reset ? row.default : body.value, changed: !body.reset } : row));
    return settingsAnswer(rows);
  }, async (page, asked) => {
    await draw(page, "desk/settings", "settings", settingsAnswer(rows));
    const rail = page.locator(".desk-settings-rail button");
    const shown = page.locator(".desk-setting");
    const keys = page.locator(".desk-setting-key");
    const row = (key) => page.locator(`[data-key="${key}"]`);
    const status = page.locator(".desk-settings-status");
    await lists(rail, [`${say("desk.reports.all")} (5)`, `${say("slowMode.off")} (2)`, `${say("common.edit")} (3)`]);
    assert.equal(await desk(page).getByRole("link", { name: say("siteLock.link") }).getAttribute("href"), "/site-lock");
    assert.deepEqual(await textsOf(row("canned-one").locator(".desk-module-note")), [say("modules.alsoOff", { list: say("modules.label.screenedUrls") })]);
    assert.deepEqual(await textsOf(row("screened-two").locator(".desk-module-note")), [say("modules.needs", { list: `${say("modules.label.cannedReplies")}, unknown-key` })]);
    assert.deepEqual(await textsOf(row("free_text").locator(".desk-module-note")), [say("modules.locked")]);
    assert.equal(await row("free_text").getByRole("button", { name: say("siteSettings.reset") }).count(), 0, "a locked one can't be put back");
    assert.equal(await row("free_text").locator("input").isDisabled(), true);
    assert.deepEqual(await textsOf(page.locator(".desk-setting-meta > span")), ["off", "off", "10", say("siteSettings.blank"), "a"].map((value) => say("siteSettings.default", { value })));
    assert.equal(await row("which_one").locator("select").inputValue(), "b");
    assert.deepEqual(await row("max_length").locator("input").evaluate(({ type, min, max, step }) => [type, min, max, step]), ["number", "1", "99", "1"]);

    await page.locator(".desk-settings-changed input").check();
    await lists(keys, ["canned-one", "max_length", "free_text"]);
    await lists(rail, [`${say("desk.reports.all")} (3)`, `${say("slowMode.off")} (1)`, `${say("common.edit")} (2)`]);
    await rail.nth(2).click();
    await lists(keys, ["max_length", "free_text"]);
    assert.equal(await rail.nth(2).getAttribute("aria-current"), "true");
    assert.ok(await focusIsOn(rail.nth(2)), "the keyboard stays on the category");
    await page.locator(".desk-settings-changed input").uncheck();
    await rail.first().click();
    const search = page.locator(".desk-settings-search input");
    await search.fill("replies ONE");
    await lists(keys, ["canned-one"]);
    await search.fill("replies nowhere");
    await lists(page.locator(".desk-setting-list li"), [say("siteSettings.empty")]);
    await search.fill("");
    assert.equal(await shown.count(), 5);

    await row("max_length").locator("input").fill("20");
    await press(row("max_length"), say("common.save"));
    await says(status, say("feed.bookmarkSaved"));
    assert.deepEqual(lastSent(asked)[1], { key: "max_length", value: 20 }, "a number goes as a number");
    assert.ok(await focusIsOn(row("max_length").locator("input")), "the keyboard is back on the setting");
    await press(row("max_length"), say("siteSettings.reset"));
    await eventually("the setting is put back", () => lastSent(asked)[1].reset === true);
    await eventually("the page shows it", async () => await row("max_length").locator("input").inputValue() === "10");
    fails = true;
    await row("screened-two").locator("input").click();
    await says(status, say("api.requestFailed", { status: 500 }));
    assert.equal(await row("screened-two").locator("input").isChecked(), false, "a switch that wasn't saved goes back");
    await draw(page, "desk/settings", "settings", { ...settingsAnswer(rows), siteLockUrl: null });
    assert.equal(await desk(page).getByText(say("siteLock.link"), { exact: true }).count(), 0, "no lock to go to");
  });
});

test("the owner's own wording: found by what it says, brackets kept, each language its own, and put back", async () => {
  const more = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`many.${index}`, `the same words ${index}`]));
  let fails = false;
  await onAPlayedPage("page2-texts", ({ path }) => {
    if (!path.startsWith("/api/admin/site-texts")) return undefined;
    return fails ? [500, {}] : {};
  }, async (page, asked) => {
    await page.route(/\/locales\/(en|nl)\.json/, (route) => route.fulfill({ json: route.request().url().includes("/nl.")
      ? { "hello.there": "hallo {name}" } : { "hello.there": "hello {name}, {count} waiting", "other.one": "something else", ...more } }));
    await draw(page, "desk/site-texts", "siteTexts", { texts: [{ locale: "en", key: "other.one", value: "my own line" }, { locale: "nl", key: "hello.there", value: "hoi {name}" }] });
    const changed = page.locator(".site-texts-changed");
    const found = page.locator(".site-texts-results");
    const search = page.locator(".site-texts-search");
    await lists(changed.locator(".site-text-original"), [say("siteTexts.original", { text: "something else" })]);
    assert.deepEqual(await textsOf(changed.locator(".site-text-key")), ["other.one"], "only this language's own lines");
    await search.fill("MY OWN");
    await lists(found.locator(".site-text-key"), ["other.one"]);
    assert.equal(await found.locator("textarea").inputValue(), "my own line");
    await search.fill("same words");
    await eventually("the first thirty", async () => await found.locator("li").count() === 30);
    await search.fill("nowhere at all");
    await lists(found.locator("li"), [say("siteTexts.noMatch")]);
    await search.fill("hello");
    await lists(found.locator(".site-text-key"), ["hello.there"]);
    const box = found.locator("textarea");
    const status = found.locator(".site-text-status");
    await box.fill("hi there");
    await press(found, say("siteTexts.save"));
    await says(status, say("siteTexts.placeholders", { names: "{count} {name}" }));
    await box.fill("hi {name}, {count} waiting, {extra}");
    await press(found, say("siteTexts.save"));
    await says(status, say("siteTexts.placeholders", { names: "{extra}" }));
    assert.deepEqual(sentOf(asked), [], "a line without its blanks isn't sent");
    await box.fill(" hey {name}: {count} ");
    await press(found, say("siteTexts.save"));
    await says(status, say("siteTexts.saved"));
    assert.deepEqual(sentOf(asked), [["PUT /api/admin/site-texts", { locale: "en", key: "hello.there", value: "hey {name}: {count}" }]]);
    await lists(changed.locator(".site-text-key"), ["other.one", "hello.there"]);
    fails = true;
    await press(changed.locator("li").first(), say("siteTexts.reset"));
    await says(changed.locator(".site-text-status").first(), say("api.requestFailed", { status: 500 }));
    fails = false;
    await press(changed.locator("li").first(), say("siteTexts.reset"));
    await lists(changed.locator(".site-text-key"), ["hello.there"]);
    assert.equal(lastSent(asked)[0], "DELETE /api/admin/site-texts?locale=en&key=other.one");
    await page.locator(".site-texts-locale").selectOption("nl");
    await lists(changed.locator(".site-text-original"), [say("siteTexts.original", { text: "hallo {name}" })]);
    assert.equal(await changed.locator("textarea").inputValue(), "hoi {name}");
  });
});

test("experiments: what may be pressed, when a verdict is given, and a card that follows its answer", async () => {
  const arm = (more = {}) => ({ exposed: 40, engagement: { rate: 0.125, low: 0.08, high: 0.17 }, returnRate: null, postsPerContributor: 1.26, reactionsPerActive: null, early: { rate: 0.5 }, late: null, ...more });
  const experiment = (more = {}) => ({
    id: "bigger-button", labelKey: "modules.label.cannedReplies", descriptionKey: "modules.label.screenedUrls", ready: true, on: false, share: 50, startedAt: "2026-06-07T12:00:00Z",
    results: { arms: { a: arm(), b: arm({ exposed: 41 }) }, votes: { a: { up: 1, down: 2 }, b: { up: 3, down: 4 } }, enough: false, overlap: true, capped: false }, ...more,
  });
  let answer = { experiment: experiment({ on: true, share: 20, results: { ...experiment().results, enough: true, capped: true } }) };
  await onAPlayedPage("page2-experiments", ({ path }) => (path.startsWith("/api/admin/experiments/") ? answer : undefined), async (page, asked) => {
    const all = (experiments, live = true) => draw(page, "desk/experiments", "experiments", { live, minExposed: 200, experiments });
    await all([], false);
    assert.deepEqual(await textsOf(page.locator(".experiments > p")), [say("experiments.notLive"), say("experiments.none")]);
    await all([experiment()]);
    const card = page.locator(".experiment-card");
    const standing = card.locator(".experiment-status").first();
    const verdict = card.locator(".experiment-verdict");
    const restart = card.getByRole("button", { name: say("experiments.restart") });
    assert.deepEqual(await textsOf(page.locator(".experiments > p")), []);
    await says(standing, say("slowMode.off"));
    await says(verdict, say("experiments.tooFew", { min: 200 }));
    assert.equal(await restart.isDisabled(), true, "what doesn't run can't start over");
    assert.deepEqual(await textsOf(card.locator(".experiment-results div")), [
      say("experiments.reach", { seen: 40, rate: "13% (8–17%)", back: "–" }),
      say("experiments.depth", { posts: "1.3", reactions: "–", early: "50%", late: "–", up: 1, down: 2 }),
      say("experiments.reach", { seen: 41, rate: "13% (8–17%)", back: "–" }),
      say("experiments.depth", { posts: "1.3", reactions: "–", early: "50%", late: "–", up: 3, down: 4 }),
    ]);
    await card.getByLabel(say("experiments.run")).check();
    await card.getByLabel(say("experiments.share")).fill("20");
    await press(card, say("common.save"));
    await says(verdict, say("experiments.overlap"));
    assert.deepEqual(lastSent(asked), ["PUT /api/admin/experiments/bigger-button", { on: true, share: 20 }]);
    await says(standing, say("experiments.since", { date: "6/7/2026" }));
    assert.equal(await card.getByText(say("experiments.capped")).count(), 1);
    answer = { experiment: experiment({ on: true, results: { ...experiment().results, enough: true, overlap: false } }) };
    await restart.click();
    await says(verdict, say("experiments.apart"));
    assert.deepEqual(lastSent(asked)[1], { restart: true });
    answer = [500, {}];
    await restart.click();
    await says(card.locator("[role=status]"), say("api.requestFailed", { status: 500 }));
    await all([experiment({ ready: false })]);
    await says(standing, say("experiments.notReady"));
    assert.equal(await card.getByLabel(say("experiments.run")).isDisabled(), true);
  });
});

test("how the forum is doing: speeds with their verdicts, bars measured against the busiest, and the window that was asked for", async () => {
  const seen = (days, more = {}) => ({
    enabled: true, days, retentionDays: 60, totals: [{ day: "2026-03-01", views: 1500 }, { day: "2026-03-02", views: 500 }],
    routes: [{ route: "/posts/:id", views: 30 }, { route: "/", views: 60 }], referrers: [{ host: "good.example", views: 3 }], ...more,
  });
  let month = seen(30, { enabled: false, referrers: [] });
  const health = { retentionDays: 45, rows: [
    { route: "/", metric: "LCP", week: { band: "good", p75: 1234.4, count: 1200 }, month: { band: "poor", p75: 5000, count: 3 } },
    { route: "/posts/:id", metric: "CLS", week: { band: "needs-improvement", p75: 0.1234, count: 5 }, month: { band: "strange", p75: 1 } },
  ] };
  const pushed = { configured: false, membersOn: 3, membersSignedIn: 1400, daily: [{ day: "2026-03-01", sent: 9, failed: 1, opened: 4 }] };
  await onAPlayedPage("page2-health", ({ path }) => (path === "/api/admin/analytics?days=30" ? month : path === "/api/admin/analytics?days=7" ? [500, {}] : undefined), async (page) => {
    await draw(page, "desk/health", "siteHealth", { health, seen: seen(7), pushed });
    assert.deepEqual(await textsOf(page.locator(".health-table tbody tr")), [
      `/LCP1,234 ms${say("desk.health.good")}samples: 1,2005,000 ms${say("desk.health.poor")}samples: 3`,
      `/posts/:idCLS0.123${say("desk.health.needsWork")}samples: 5${say("desk.health.noData")}`,
    ]);
    const visits = page.locator(".visits-body");
    await says(visits.locator(".visits-total"), say("desk.visits.total", { days: 7, count: "2,000" }));
    assert.deepEqual(await visits.locator(".visits-bar").evaluateAll((bars) => bars.map((bar) => bar.style.width)), ["100%", "33%", "50%", "100%", "100%"]);
    assert.deepEqual(await textsOf(visits.locator("caption")), ["desk.visits.byDay", "desk.visits.topPages", "desk.visits.topSites"].map((key) => say(key)));
    const push = page.locator(".desk-part").last();
    assert.equal(await push.getByText(say("push.notSetUp")).count(), 1);
    await says(push.locator(".visits-total"), say("desk.push.optIn", { count: 3, total: "1,400" }));
    assert.deepEqual(await textsOf(push.locator("th, td")), [say("desk.visits.dayColumn"), say("desk.push.sent"), say("desk.push.failed"), say("desk.push.opened"), "2026-03-01", "9", "1", "4"]);
    const [week, longer] = [7, 30].map((days) => page.getByRole("button", { name: say("desk.visits.lastDays", { days }) }));
    const pressed = async () => [await week.getAttribute("aria-pressed"), await longer.getAttribute("aria-pressed")];
    assert.deepEqual(await pressed(), ["true", "false"]);
    await longer.click();
    await says(visits.locator(".visits-total"), say("desk.visits.total", { days: 30, count: "2,000" }));
    await eventually("the button says so", async () => (await pressed()).join() === "false,true");
    assert.deepEqual(await textsOf(visits.locator("p.muted")), [say("desk.visits.disabled"), say("desk.visits.noSites")]);
    await week.click();
    await says(visits.getByRole("alert"), say("api.requestFailed", { status: 500 }));
    assert.deepEqual(await pressed(), ["false", "true"], "a window that didn't come isn't the one that's open");
    month = seen(30, { totals: [] });
    await longer.click();
    await lists(visits.locator(".empty-state"), [say("desk.visits.empty")]);
    await draw(page, "desk/health", "siteHealth", { health: { rows: [] }, seen: seen(7), pushed: null });
    assert.equal(await page.locator(".desk-part").count(), 1);
    await lists(page.locator(".health-panel .empty-state"), [say("desk.health.empty")]);
  });
});
