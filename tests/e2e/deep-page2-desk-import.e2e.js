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

// Bringing a community in, with the forum's answers played: where it is now,
// a whole phpBB backup read in the browser, what the owner is asked before
// anything goes up, how far it is and what couldn't come.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { deflateRawSync, gunzipSync, gzipSync } from "node:zlib";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { draw, lastSent, lists, onAPlayedPage, press, says, sentOf, textsOf } from "./deep-page2-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const BASE = "/api/admin/import";
const box = (page) => page.locator(".community-import");
const job = (more) => ({ job: { id: 7, communityName: "Old Place", source: "discord", ...more } });

test("an import, wherever it is: what's done, what's left, what couldn't come, and what the owner can press", async () => {
  let now = job({ status: "scanning", scanProgress: { counted: 3, units: 8 } });
  let refuses = false;
  await onAPlayedPage("page2-import-states", ({ method, path }) => {
    if (path === `${BASE}/status`) return now;
    if (!path.startsWith(BASE)) return undefined;
    return refuses && method === "POST" ? [500, {}] : {};
  }, async (page, asked) => {
    const show = async (state) => {
      now = state;
      await draw(page, "desk/import", "communityImport", state);
    };
    const words = () => textsOf(box(page).locator("> div > p:not([role])"));
    const buttons = () => textsOf(box(page).getByRole("button"));
    const barAt = () => box(page).locator("progress").evaluate(({ value, max }) => [value, max]);
    await show(now);
    await says(box(page).locator("h3"), "Old Place");
    assert.deepEqual([await words(), await barAt(), await buttons()], [[say("import.scanning", { done: 3, total: 8 })], [3, 8], [say("import.pause"), say("common.cancel")]]);
    now = job({ status: "paused", lastError: "bad_token" });
    await press(box(page), say("import.pause"));
    await eventually("it says what stopped it", async () => (await words())[0] === say("import.problem.token"));
    assert.deepEqual(lastSent(asked), [`POST ${BASE}/pause`, {}]);
    await box(page).locator("input[type=password]").fill("new-token");
    await press(box(page), say("import.resume"));
    await eventually("the new token goes along", () => lastSent(asked)[0] === `POST ${BASE}/resume`);
    assert.deepEqual(lastSent(asked)[1], { token: "new-token" });
    await show(now);
    await press(box(page), say("import.resume"));
    await eventually("without one nothing does", () => sentOf(asked).filter(([what]) => what.endsWith("/resume")).length === 2);
    assert.deepEqual(lastSent(asked)[1], {});
    refuses = true;
    await press(box(page), say("common.cancel"));
    await says(box(page).locator("> .import-status"), say("api.requestFailed", { status: 500 }));
    assert.equal(lastSent(asked)[0], `POST ${BASE}/cancel`);
    refuses = false;

    await show(job({ status: "paused", source: "nodebb", lastError: "forum_refused" }));
    assert.deepEqual([await words(), await box(page).locator("input").count()], [[say("import.problem.forumRefused")], 0]);
    await show(job({ status: "paused", source: "nodebb", lastError: "forum_slow" }));
    assert.deepEqual(await words(), [], "slow isn't a problem to read about");
    await show(job({ status: "scanning", source: "nodebb", scanProgress: { counted: 1, units: 2 } }));
    assert.deepEqual(await words(), [say("import.nodebb.scanning", { done: 1, total: 2 })]);

    const scan = { posts: 1200, members: 34, imageBytes: 5.4 * 1024 * 1024 };
    for (const [estimate, wanted] of [
      [{ days: 1, fits: true }, [say("import.estimate.oneDay")]], [{ days: 2, fits: true }, [say("import.estimate.days", { days: 2 })]], [{ days: 4, fits: false, leftOutMb: 700 }, [say("import.estimate.days", { days: 4 }), say("import.estimate.tooBig", { mb: 700 })]],
    ]) {
      await show(job({ status: "scanned", scan, estimate }));
      assert.deepEqual(await words(), [say("import.estimate.found", { posts: "1,200", members: 34, mb: 5 }), ...wanted]);
    }
    await show(job({ status: "scanned", source: "nodebb", scan, estimate: { days: 1, fits: true } }));
    assert.equal((await words())[0], say("import.nodebb.found", { posts: "1,200" }));
    await press(box(page), say("import.go"));
    await eventually("it goes", () => lastSent(asked)[0] === `POST ${BASE}/go`);

    const importing = { status: "importing", report: { posts: 50, missingTotal: 10 }, progress: { totalPosts: 100 }, budget: { used: 20, limit: 1000 } };
    await show(job(importing));
    assert.deepEqual([await words(), await barAt()], [[say("import.importing", { done: 50, total: 100 }), say("import.budget", { used: 20, limit: "1,000" })], [60, 100]]);
    await show(job({ ...importing, waitingForBudget: true, waitingForScanner: true }));
    assert.deepEqual((await words()).slice(2), [say("import.waiting"), say("import.scannerDown")]);

    const report = { posts: 90, members: 12, missingTotal: 21, missingByReason: { image_too_big: 2, over_size_budget: 3, file_not_image: 1, poll: 4, opted_out: 5, private_place: 1, unsupported: 5 } };
    await show(job({ communityName: "", status: "done", report, forumUrl: "https://forum.example/" }));
    await says(box(page).locator("h3").first(), say("admin.section.import"));
    assert.equal((await words())[0], say("import.doneText"));
    assert.deepEqual(await textsOf(page.locator(".import-report p")), [say("import.report.counts", { posts: 90, members: 12, missing: 21 })]);
    assert.deepEqual(await textsOf(page.locator(".import-report-reasons li")), [["pictures", 5], ["files", 1], ["extras", 4], ["optedOut", 5], ["places", 1], ["other", 5]].map(([group, lost]) => `${say(`import.lost.${group}`)} · ${lost}`));
    const csv = box(page).getByRole("link", { name: say("import.report.download") });
    assert.deepEqual([await csv.getAttribute("href"), await csv.getAttribute("download")], [`${BASE}/missing.csv`, ""]);
    await press(box(page), say("import.again"));
    await box(page).locator(".import-setup").waitFor();
    await show(job({ status: "failed", lastError: "something_new" }));
    assert.deepEqual(await words(), [say("import.problem.stopped")]);
    await show(job({ status: "cancelled", report }));
    assert.equal((await words())[0], say("import.cancelled"));
    assert.equal(await box(page).locator(".import-report").count(), 1);
  });
});

test("Discord: a bot that can only read, the servers it's in, and everything the owner agreed to", async () => {
  let servers = [];
  await onAPlayedPage("page2-import-discord", ({ path }) => {
    if (path === `${BASE}/discord/check`) return { bot: { name: "copybot" }, servers };
    if (path === `${BASE}/discord/start`) return [400, {}];
    return path.startsWith(BASE) ? {} : undefined;
  }, async (page, asked) => {
    await draw(page, "desk/import", "communityImport", { job: null });
    const sources = page.locator(".import-sources button");
    const pressed = () => sources.evaluateAll((all) => all.filter((one) => one.getAttribute("aria-pressed") === "true").map((one) => one.textContent));
    assert.deepEqual(await pressed(), [say("import.source.discord")]);
    assert.ok(await page.locator(".import-bot-steps li").count() > 2, "the steps are a list");
    const invite = page.getByText(say("import.bot.invite"));
    const appId = page.getByLabel(say("import.bot.appId"));
    assert.equal(await invite.isVisible(), false);
    await appId.fill(" 123456789012345678 ");
    await invite.waitFor();
    assert.equal(await invite.getAttribute("href"), "https://discord.com/oauth2/authorize?client_id=123456789012345678&scope=bot&permissions=66560");
    await appId.fill("12345");
    await invite.waitFor({ state: "hidden" });
    const rest = page.locator(".import-rest");
    const status = page.locator(".import-step > .import-status");
    await page.getByLabel(say("import.token.label")).fill("a-token");
    await press(box(page), say("import.token.check"));
    await says(status, say("import.token.noServers", { bot: "copybot" }));
    assert.equal(await rest.isVisible(), false);
    servers = [{ id: "g1", name: "One" }, { id: "g2", name: "Two" }];
    await press(box(page), say("import.token.check"));
    await says(status, say("import.token.ok", { bot: "copybot" }));
    await rest.waitFor();
    assert.deepEqual(lastSent(asked)[1], { token: "a-token" });
    await page.getByLabel(say("import.server.label")).selectOption({ label: "Two" });
    const notice = await page.locator(".import-notice").inputValue();
    assert.ok(notice.includes(new URL(page.url()).origin), "the notice says where to");
    for (const [works, words] of [[false, "import.error.generic"], [true, "import.notice.copied"]]) {
      await page.evaluate((ok) => {
        document.execCommand = () => ok;
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { if (!ok) throw new Error("no"); } } });
      }, works);
      await page.locator(".import-notice-box button").click();
      await says(page.locator(".import-notice-box button"), say(words));
    }
    await page.getByLabel(say("import.optOut.label")).fill("shy_one");
    await page.getByLabel(say("import.optOut.policy")).selectOption("skip");
    await page.getByLabel(say("import.gap.label")).fill("12");
    await page.getByLabel(say("import.consent.ownerOfServer")).check();
    await page.getByLabel(say("import.consent.noPrivate")).check();
    await press(rest, say("import.start"));
    await says(rest.locator(".import-status"), say("api.requestFailed", { status: 400 }));
    assert.deepEqual(lastSent(asked), [`POST ${BASE}/discord/start`, {
      token: "a-token", guildId: "g2", optOut: "shy_one", optOutPolicy: "skip", gapHours: 12, consent: { ownerOfServer: true, membersTold: false, noPrivate: true },
    }]);
    await sources.nth(1).click();
    assert.deepEqual(await pressed(), ["phpBB"]);
    await page.locator(".import-upload").waitFor();
    assert.equal(await page.getByLabel(say("import.upload.oldSite")).count(), 1);
    await sources.nth(3).click();
    assert.equal(await page.getByLabel(say("import.upload.oldSite")).count(), 0, "a Discourse backup carries its pictures");
    await sources.last().click();
    assert.deepEqual(await pressed(), ["NodeBB"]);
    const withoutBackup = page.locator(".import-upload").last();
    assert.equal(await page.locator(".import-upload").count(), 2, "with a backup or without");
    await withoutBackup.getByLabel(say("import.nodebb.address")).fill(" https://old.example/ ");
    await withoutBackup.getByLabel(say("import.upload.ownerOfForum")).check();
    await press(box(page), say("import.nodebb.start"));
    await eventually("it starts", () => lastSent(asked)[0] === `POST ${BASE}/nodebb/start`);
    assert.deepEqual(lastSent(asked)[1], { address: "https://old.example/", consent: { ownerOfForum: true, membersTold: false } });
  });
});

test("old members back: found by name, and a link that shows even when copying doesn't work", async () => {
  let members = [];
  let fails = false;
  await onAPlayedPage("page2-import-claim", ({ path }) => {
    if (fails) return [500, {}];
    if (path.startsWith(`${BASE}/members`)) return { members };
    return path === `${BASE}/claim-link` ? { link: "https://forum.example/#claim=abc" } : undefined;
  }, async (page, asked) => {
    await draw(page, "desk/import-claim", "claimSection");
    await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("no")) } }); });
    const name = page.getByLabel(say("auth.username"));
    const rows = page.locator(".import-claim-list li");
    await name.fill(" old one ");
    await name.press("Enter");
    await lists(rows, [say("desk.bans.noMatch")]);
    assert.equal(asked.at(-1).path, `${BASE}/members?q=old%20one`);
    members = [{ jobId: 7, sourceId: "u5", username: "old_one" }];
    await name.press("Enter");
    await lists(rows.locator("strong"), ["old_one"]);
    const link = rows.locator("input");
    assert.equal(await link.isVisible(), false);
    fails = true;
    await rows.getByRole("button").click();
    await says(rows.getByRole("button"), say("import.error.generic"));
    fails = false;
    await rows.getByRole("button").click();
    await link.waitFor();
    assert.equal(await link.inputValue(), "https://forum.example/#claim=abc");
    await says(rows.getByRole("button"), say("render.copyLink"));
    assert.deepEqual(lastSent(asked)[1], { jobId: 7, sourceId: "u5" });
    fails = true;
    await name.press("Enter");
    await lists(rows, [say("import.error.generic")]);
  });
});

// A small phpBB 3.3 backup: an open board, one behind a password, a second
// forum with another prefix in the same file, and an add-on nobody knows.
const quote = (value) => (typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`);
const table = (name, columns, rows) => `CREATE TABLE \`${name}\` (\n${columns.map((column) => `  \`${column}\` text`).join(",\n")}\n);\n${rows
  .map((row) => `INSERT INTO \`${name}\` (${columns.map((column) => `\`${column}\``).join(", ")}) VALUES (${row.map(quote).join(", ")});\n`).join("")}`;
const POST = ["post_id", "topic_id", "forum_id", "poster_id", "post_time", "post_username", "post_text", "bbcode_uid", "post_visibility", "post_edit_time"];
const TOPIC = ["topic_id", "forum_id", "topic_title", "topic_first_post_id", "topic_type", "topic_status", "topic_visibility"];
function phpbb({ addons = true } = {}) {
  const day = 86_400;
  const first = 1_600_000_000;
  return [
    table("aaa_posts", POST, []), table("aaa_topics", TOPIC, []), table("aaa_users", ["user_id", "username"], []),
    table("phpbb_users", ["user_id", "username", "user_regdate", "user_type", "group_id"], [[1, "Anonymous", 0, 2, 1], [2, "Ann", first, 3, 2], [3, "Ben", first, 0, 2]]),
    table("phpbb_groups", ["group_id", "group_name"], [[1, "GUESTS"], [2, "REGISTERED"]]),
    table("phpbb_user_group", ["group_id", "user_id", "group_leader", "user_pending"], [[1, 1, 0, 0], [2, 2, 0, 0], [2, 3, 0, 0]]),
    table("phpbb_acl_options", ["auth_option_id", "auth_option", "is_global", "is_local"], [[1, "f_list", 0, 1], [2, "f_read", 0, 1]]),
    table("phpbb_acl_roles", ["role_id", "role_type"], []), table("phpbb_acl_roles_data", ["role_id", "auth_option_id", "auth_setting"], []),
    table("phpbb_acl_users", ["user_id", "forum_id", "auth_option_id", "auth_role_id", "auth_setting"], []),
    table("phpbb_acl_groups", ["group_id", "forum_id", "auth_option_id", "auth_role_id", "auth_setting"], [1, 2].flatMap((forum) => [1, 2].map((option) => [1, forum, option, 0, 1]))),
    table("phpbb_forums", ["forum_id", "parent_id", "forum_name", "forum_type", "forum_status", "forum_password"], [[1, 0, "Open board", 1, 0, ""], [2, 0, "Behind a password", 1, 0, "hash"]]),
    ...(addons ? [table("phpbb_ext", ["ext_name", "ext_active"], [["kasimi/bbcodepermissions", 1], ["odd/hider", 1], ["odd/off", 0]])] : []),
    table("phpbb_topics", TOPIC, [[10, 1, "Oldest topic", 100, 0, 0, 1], [11, 1, "Middle topic", 101, 0, 0, 1], [12, 1, "Newest topic", 102, 0, 0, 1], [13, 2, "Locked away", 103, 0, 0, 1]]),
    table("phpbb_posts", POST, [
      [100, 10, 1, 2, first, "", "<t>oldest words</t>", "", 1], [101, 11, 1, 2, first + day, "", "<t>middle [odd]code nobody knows[/odd] words</t>", "", 1], [102, 12, 1, 3, first + 2 * day, "", "<t>newest words</t>", "", 1],
      [103, 13, 2, 2, first + 3 * day, "", "<t>secret words</t>", "", 1], [104, 10, 1, 3, first + 4 * day, "", "<t>first answer</t>", "", 1], [105, 10, 1, 2, first + 5 * day, "", "<t>second answer</t>", "", 1],
      [106, 12, 1, 2, first + 6 * day, "", "<t>not approved</t>", "", 0],
    ].map((row) => [...row, row[0] === 100 ? first + 60 : 0])),
  ].join("\n");
}

/** A .zip of [name, text] pairs, packed like phpMyAdmin does. */
function zip(files) {
  const parts = [];
  const names = [];
  let at = 0;
  for (const [name, text] of files) {
    const [title, body] = [Buffer.from(name), deflateRawSync(Buffer.from(text))];
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(Buffer.byteLength(text), 22);
    head.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(Buffer.byteLength(text), 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, title, body);
    names.push(entry, title);
    at += 30 + title.length + body.length;
  }
  const list = Buffer.concat(names);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
/** What the packs that went up say, as text. Each row ends in its gzip, as hex. */
const textOf = (asked) => asked.filter(startsWith("rows")).flatMap(({ body }) => (typeof body === "string" ? JSON.parse(body) : body).map((row) => gunzipSync(Buffer.from(row.at(-1), "hex")).toString())).join("\n");
const startsWith = (what) => ({ path }) => path.startsWith(`${BASE}/packed/${what}`);
const packedServer = ({ path }) => {
  if (path === `${BASE}/packed/start`) return { id: 7, key: "secret-key" };
  if (path === `${BASE}/packed/names`) return { refused: [] };
  if (path === `${BASE}/packed/reserve`) return { firstPost: 100, firstMember: 50, places: { 1: { board: "general", tagId: null } } };
  return path.startsWith(BASE) ? {} : undefined;
};

test("a phpBB backup in a .zip: one question about an add-on nobody knows, then only what visitors could read goes up", async () => {
  let refused = 0;
  await onAPlayedPage("page2-import-backup", (request) => (startsWith("rows")(request) && refused++ === 0 ? [400, {}] : packedServer(request)), async (page, asked) => {
    const open = () => page.evaluate(async () => {
      const { uploadSetup } = await import("/js/desk/import-upload.js");
      document.querySelector("#main-content").replaceChildren(uploadSetup("phpbb", () => { document.body.dataset.started = "yes"; }));
    });
    await open();
    const upload = page.locator(".import-upload");
    const status = upload.locator("> .import-status");
    const start = () => press(upload, say("import.upload.start"));
    await start();
    await says(status, say("import.upload.file"));
    const file = page.getByLabel(say("import.upload.file"));
    const backup = zip([["readme.txt", "hello"], ["__MACOSX/dump/backup.sql", "\u0000\u0001 not sql at all'"], ["dump/backup.sql", phpbb()]]);
    await file.setInputFiles({ name: "notes.zip", mimeType: "application/zip", buffer: zip([["readme.txt", "hello"]]) });
    await page.getByLabel(say("import.upload.name")).fill(" Old Place ");
    await page.getByLabel(say("import.upload.oldSite")).fill("https://old.example/forum/");
    await page.getByLabel(say("import.upload.ownerOfForum")).check();
    await start();
    await says(status, say("import.upload.badFile"));
    assert.equal(asked.filter(startsWith("start")).length, 0, "a file nobody can read starts nothing");

    await file.setInputFiles({ name: "backup.zip", mimeType: "application/zip", buffer: backup });
    await start();
    await says(status, say("import.addons.stopped"));
    const ticks = upload.locator("[name=harmlessAddon]");
    assert.deepEqual(await textsOf(upload.locator("label", { has: page.locator("[name=harmlessAddon]") })), [say("import.addons.harmless", { name: "odd/hider" })], "known ones and ones that were off aren't asked about");
    await start();
    await says(status, say("import.addons.stopped"), "without the tick");
    assert.equal(await ticks.count(), 1, "asked once");
    await ticks.check();
    assert.equal(asked.filter(startsWith("start")).length, 0, "nothing went up yet");
    await start();
    await says(status, say("import.upload.failed", { why: say("api.requestFailed", { status: 400 }) }));
    const pieces = asked.filter(startsWith("rows")).map(({ path }) => path);
    assert.deepEqual(pieces, [...new Set(pieces)], "a clear no isn't asked again");
    const { consent, communityName, source, oldSiteUrl } = asked.find(startsWith("start")).body;
    assert.deepEqual(consent, { ownerOfForum: true, membersTold: false }, "one tick is one tick");
    assert.deepEqual([communityName, source, oldSiteUrl], ["Old Place", "phpbb", "https://old.example/forum/"]);
    await file.setInputFiles({ name: "other.zip", mimeType: "application/zip", buffer: zip([["a.sql", "x"]]) });
    await start();
    await says(status, say("import.upload.otherFile"), "it carries on with the file it began with");
    await file.setInputFiles({ name: "backup.zip", mimeType: "application/zip", buffer: backup });
    await start();
    await says(upload.locator(".import-report > p"), say("import.packed.ready", { posts: "5", members: "2", missing: "3" }));
    assert.equal(asked.filter(startsWith("start")).length, 1, "and with the import it began");
    assert.equal(asked.filter(startsWith("open")).length, 0, "it stays shut until the owner says go");
    await press(upload, say("import.go"));
    await eventually("it's open", () => page.evaluate(() => document.body.dataset.started === "yes"));
    const { id, summary } = asked.find(startsWith("open")).body;
    assert.deepEqual([id, summary.posts, summary.topics, summary.members], [7, 5, 3, 2]);
    const up = textOf(asked);
    assert.match(up, /oldest words/);
    const lines = up.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const postWith = (words) => lines.flatMap(({ posts }) => (Array.isArray(posts) ? posts : [])).find((post) => post.at(-1).includes(words));
    assert.deepEqual(postWith("oldest words").slice(3, 5), [1_600_000_000, 1_600_000_060], "written and changed when it was");
    assert.equal(postWith("first answer")[4], 0, "never changed");
    // The old post numbers (each one as the step from the one before) and the posts they lead to now.
    const oldPosts = lines.find(({ k }) => k?.length === 5);
    assert.deepEqual(oldPosts, { k: [100, 1, 1, 2, 1], v: [100, 103, 104, 101, 102] }, "every old address still leads to its post");
    assert.doesNotMatch(up, /secret words|not approved/);
  });
});

test("a backup that names no add-ons: posts from every board to compare, with their addresses, and only 'the same' goes on", async () => {
  await onAPlayedPage("page2-import-sample", packedServer, async (page, asked) => {
    const open = () => draw(page, "desk/import-upload", "uploadSetup", "phpbb");
    await open();
    const upload = page.locator(".import-upload");
    const status = upload.locator("> .import-status");
    const start = () => press(upload, say("import.upload.start"));
    await page.getByLabel(say("import.upload.file")).setInputFiles({ name: "backup.sql.gz", mimeType: "application/gzip", buffer: gzipSync(phpbb({ addons: false })) });
    await start();
    await says(status, say("import.addons.stopped"));
    await page.getByLabel(say("import.addons.unlisted")).check();
    await start();
    await says(status, say("import.sample.stopped"));
    const sample = page.locator(".import-sample");
    assert.deepEqual(await textsOf(sample.locator("h4")), ["Open board"]);
    assert.deepEqual(await textsOf(sample.locator("blockquote")), ["Middle topic\n\nmiddle [odd]code nobody knows[/odd] words", "Newest topic\n\nnewest words", "Oldest topic\n\noldest words"], "the odd one, the newest and the oldest");
    assert.deepEqual((await textsOf(sample.locator("li > .muted"))), [say("counts.replies.other", { count: 0 }), say("counts.replies.other", { count: 0 }), say("counts.replies.other", { count: 2 })].map((text) => `· ${text}`));
    const links = sample.locator("li a");
    assert.equal(await links.first().getAttribute("href"), null, "no address yet, nothing to open");
    await sample.locator("input[type=url]").fill("https://old.example/forum/");
    assert.equal(await links.last().getAttribute("href"), "https://old.example/forum/viewtopic.php?t=10");
    await start();
    await says(status, say("import.sample.stopped"), "no answer yet");
    for (const answer of ["different", "unsure"]) {
      await sample.locator(`[value=${answer}]`).check();
      await start();
      await says(status, say("import.sample.no"));
    }
    assert.equal(asked.filter(startsWith("rows")).length, 0, "nothing went up");
    await sample.locator("[value=same]").check();
    await start();
    await press(upload, say("import.go"));
    await eventually("it goes up", () => asked.some(startsWith("open")));

    await open();
    await page.locator(".import-command summary").click();
    await press(upload, say("import.command.make"));
    const key = page.getByLabel(say("import.command.key"));
    await key.waitFor();
    assert.equal(await key.inputValue(), "secret-key");
    assert.equal(await page.locator(".import-command-line").textContent(), `pnpm import:run backup.sql ${new URL(page.url()).origin}`);
    assert.equal(asked.filter(startsWith("start")).at(-1).body.command, true);
    assert.equal(await upload.getByRole("button", { name: say("import.upload.start") }).isDisabled(), true, "one way or the other");
    await draw(page, "desk/import-upload", "uploadSetup", "phpbb", null, { id: 9, fileBytes: 3, name: "Old Place", oldSiteUrl: "https://old.example" });
    assert.equal(await page.locator(".import-command").count(), 0);
    assert.equal(await page.getByLabel(say("import.upload.name")).inputValue(), "Old Place");
    await page.getByLabel(say("import.upload.file")).setInputFiles({ name: "b.sql", mimeType: "text/plain", buffer: Buffer.from("longer") });
    await start();
    await says(status, say("import.upload.otherFile"));
  });
});

test("an old forum on its way out: one press asks the server until nothing is left", async () => {
  const left = [2, 1, 0];
  await onAPlayedPage("page2-import-remove", ({ path }) => (path === `${BASE}/packed/remove` ? { left: left.shift() } : undefined), async (page, asked) => {
    await draw(page, "desk/import-packed", "packedForum", { id: 7, name: "Old Place", status: "removing" }, null);
    await press(page.locator(".import-packed"), say("import.packed.keepRemoving"));
    await eventually("it's gone", () => left.length === 0);
    assert.deepEqual(asked.filter(startsWith("remove")).map(({ body }) => body), [{ id: 7 }, { id: 7 }, { id: 7 }]);
  });
});
