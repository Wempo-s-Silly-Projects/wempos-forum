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

// Illegal-content reports from anyone (api/illegal-reports.ts, migration
// 0250): DSA Art. 16 / Online Safety Act s. 20-21. One title per safeguard:
// guests can file, nobody has to give a name, only staff decide, the code
// shows the outcome, personal details go after a year, one complaint reopens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, makeLimiters, type TestEnv } from "./helpers/d1.ts";
import { FakeNode, asFake, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { call, forgeSession, seedPost, seedUser, sha256 } from "./helpers/seed.ts";
import {
  cleanIllegalNotice, clearOldIllegalNotices, hideNoticePostsStatements, namedPostIds, newReferenceCode, normalizeReference,
  ILLEGAL_KINDS, NOTICE_RETENTION_SECONDS,
} from "../api/illegal-reports.ts";
import { LEGAL_CONTACT } from "../api/legal.ts";
import { illegalReportMarkdown } from "../api/core/illegal-report-notice.ts";
import { forumDb } from "../api/core/forum-db.ts";
import { GUEST_ROUTES } from "../api/core/login-required.ts";
import { routeForPath } from "#client/router.js";
import { ILLEGAL_KIND_KEYS, createIllegalReportForm, createIllegalStatusForm, illegalReportBody, illegalReportHref, illegalReportReceipt, illegalStatusView } from "#client/illegal-report.js";
import { createIllegalReportQueue } from "#client/desk/illegal-reports.js";
import { createPostCard, type RenderViewer } from "#client/render.js";

const ILLEGAL_REPORT_MARKDOWN = illegalReportMarkdown(LEGAL_CONTACT);
const HOST = "wempos-forum.com";
const GOOD = { locations: "/posts/1", reason: "it's illegal because of this", goodFaith: true };

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const username = "ill" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
async function setup() {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const admin = await person(env, "moderator");
  const member = await person(env);
  const postId = seedPost(env.__sqlite, { authorId: member.id, body: "the bad post" });
  return { env, owner, admin, member, postId };
}
const guest = (env: TestEnv) => forgeSession(env.__sqlite, null);
const file = (env: TestEnv, body: unknown, session = guest(env)) => call(env, "/api/illegal-reports", { method: "POST", session, body });
const fileRef = async (env: TestEnv, body: unknown = GOOD) => {
  const res = await file(env, body);
  assert.equal(res.status, 201);
  return (await res.json<{ ref: string }>()).ref;
};
interface Status { status: string; submittedAt: string; decidedAt: string | null; reason: string; canComplain: boolean; complained: boolean }
const askStatus = (env: TestEnv, ref?: string) =>
  call(env, "/api/illegal-reports/status", { method: "POST", session: guest(env), body: { ref } });
const statusOf = async (env: TestEnv, ref: string) => await (await askStatus(env, ref)).json<Status>();
const queue = async (env: TestEnv, who: Person) =>
  (await (await call(env, "/api/admin/illegal-reports", { session: who.session })).json<{ illegalReports: Record<string, unknown>[] }>()).illegalReports;
const decide = (env: TestEnv, who: Person, id: unknown, what: string, body: unknown) =>
  call(env, `/api/admin/illegal-reports/${String(id)}/${what}`, { method: "POST", session: who.session, body });
const complain = (env: TestEnv, ref: string, text = "please look again") =>
  call(env, "/api/illegal-reports/complaint", { method: "POST", session: guest(env), body: { ref, text } });
const row = (env: TestEnv, id = 1) => env.__sqlite.prepare("SELECT * FROM illegal_notices WHERE id = ?").get(id);
const visibility = (env: TestEnv, id: number) => env.__sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(id)?.visibility;
const labels = (env: TestEnv, userId: number) => env.__sqlite.prepare("SELECT label FROM notifications WHERE user_id = ?").all(userId).map((r) => r.label);

test("cleanIllegalNotice needs a place, a why and the good-faith tick, and caps lengths", () => {
  assert.equal(cleanIllegalNotice(GOOD, HOST).kind, "other");
  assert.throws(() => cleanIllegalNotice(null, HOST), /where it is/);
  assert.throws(() => cleanIllegalNotice({ ...GOOD, locations: " " }, HOST), /where it is/);
  assert.throws(() => cleanIllegalNotice({ ...GOOD, reason: "" }, HOST), /why you think/);
  assert.throws(() => cleanIllegalNotice({ ...GOOD, goodFaith: "yes" }, HOST), /statement box/);
  assert.throws(() => cleanIllegalNotice({ ...GOOD, reason: "x".repeat(2001) }, HOST), /too long/);
  assert.throws(() => cleanIllegalNotice({ ...GOOD, email: "nope" }, HOST), /email address/);
  assert.equal(cleanIllegalNotice({ ...GOOD, kind: "made-up" }, HOST).kind, "other");
  assert.equal(cleanIllegalNotice({ ...GOOD, kind: "cyberflashing" }, HOST).kind, "cyberflashing");
  assert.equal(ILLEGAL_KINDS.length, 19, "Ofcom's 18 kinds plus other");
});

test("namedPostIds reads links to this forum and bare post numbers, nothing else", () => {
  assert.deepEqual(namedPostIds("https://wempos-forum.com/posts/12#r\n/posts/15\n#7\n9, 10", HOST), [12, 15, 7, 9, 10]);
  assert.deepEqual(namedPostIds("https://wempos-forum.com/posts/12#reply-34", HOST), [34], "a reply link names the reply, not its parent");
  assert.deepEqual(namedPostIds("look at https://wempos-forum.com/posts/12/ and (/posts/15).", HOST), [12]);
  assert.deepEqual(namedPostIds("it's at /posts/15.", HOST), [15]);
  assert.deepEqual(namedPostIds("https://evil.example/posts/99\nabout 2 posts from 2023", HOST), []);
  assert.equal(namedPostIds(Array.from({ length: 40 }, (_, i) => i + 1).join(" "), HOST).length, 20);
});

test("a guest can file an illegal-content report without an account", async () => {
  const { env, owner, admin, member, postId } = await setup();
  assert.equal((await call(env, "/api/illegal-reports", { method: "POST", body: GOOD })).status, 403, "CSRF still applies");
  assert.equal(row(env), undefined);
  const res = await file(env, { ...GOOD, locations: "/posts/" + postId, kind: "hate", law: "DE" });
  assert.equal(res.status, 201);
  const stored = row(env);
  assert.equal(stored?.kind, "hate");
  assert.equal(stored?.post_ids, JSON.stringify([postId]));
  assert.equal(visibility(env, postId), "public", "a report alone hides nothing");
  for (const staff of [owner, admin]) assert.deepEqual(labels(env, staff.id), ["illegal:new"]);
  assert.deepEqual(labels(env, member.id), []);
  assert.equal((await file(env, GOOD, member.session)).status, 201, "members can use it too");
  assert.equal((await file(env, { ...GOOD, goodFaith: false })).status, 400);
});

test("a guest can file and check a report while login_required is on", async () => {
  const { env, owner } = await setup();
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "login_required", value: true } })).status, 200);
  const ref = await fileRef(env);
  assert.equal((await statusOf(env, ref)).status, "open");
  assert.equal((await complain(env, ref)).status, 409, "reachable, just not decided yet");
  assert.equal((await call(env, "/api/illegal-reports/page")).status, 200);
  assert.equal((await call(env, "/api/rules")).status, 403, "the gate really is on");
  assert.ok(GUEST_ROUTES.includes("report-illegal"));
  assert.deepEqual(routeForPath("/report-illegal", ""), { name: "report-illegal" });
});

test("a report about child sexual abuse never needs a name or email", async () => {
  const { env } = await setup();
  await fileRef(env, { ...GOOD, kind: "csea" });
  assert.equal(row(env)?.kind, "csea");
  assert.equal(row(env)?.name, null);
  assert.equal(row(env)?.email, null);
});

test("other reports without an email are accepted too, and the answer says we can't reply", async () => {
  const { env } = await setup();
  const without = await (await file(env, GOOD)).json<{ canReply: boolean }>();
  assert.equal(without.canReply, false);
  const withEmail = await (await file(env, { ...GOOD, name: "Sam", email: "sam@example.com" })).json<{ canReply: boolean }>();
  assert.equal(withEmail.canReply, true);
});

test("reports are rate limited", async () => {
  const env = makeEnv({ CAPTCHA: "off", ...makeLimiters(false).bindings });
  const session = guest(env);
  assert.equal((await file(env, GOOD, session)).status, 429);
  assert.equal((await askStatus(env, "x")).status, 429);
  assert.equal((await call(env, "/api/illegal-reports/complaint", { method: "POST", session, body: { ref: "x", text: "y" } })).status, 429);
});

test("only the hash of the reference code is stored", async () => {
  const { env } = await setup();
  const ref = await fileRef(env);
  assert.match(ref, /^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/);
  assert.equal(row(env)?.ref_hash, sha256(normalizeReference(ref)));
  assert.ok(!JSON.stringify(row(env)).includes(ref) && !JSON.stringify(row(env)).includes(normalizeReference(ref)));
  assert.notEqual(newReferenceCode(), newReferenceCode());
});

test("guests and members can't see or decide illegal-content reports", async () => {
  const { env, admin, member, postId } = await setup();
  await fileRef(env, { ...GOOD, locations: "/posts/" + postId, name: "Sam", email: "sam@example.com" });
  for (const [who, code] of [[{ ...member, session: guest(env) }, 401], [member, 403]] as const) {
    const res = await call(env, "/api/admin/illegal-reports", { session: who.session });
    assert.equal(res.status, code);
    assert.ok(!(await res.text()).includes("sam@example.com"));
    assert.equal((await decide(env, who, 1, "action", { postIds: [postId] })).status, code);
    assert.equal((await decide(env, who, 1, "dismiss", { reason: "no" })).status, code);
  }
  assert.equal(visibility(env, postId), "public");
  assert.equal(row(env)?.status, "open");
  const noCsrf = await call(env, "/api/admin/illegal-reports/1/dismiss", { method: "POST", session: { ...admin.session, csrf: "wrong" }, body: { reason: "no" } });
  assert.equal(noCsrf.status, 403);
  assert.equal((await queue(env, admin))[0]?.email, "sam@example.com", "staff can");
});

test("the staff queue puts child sexual abuse and terrorism first, then the oldest", async () => {
  const { env, admin } = await setup();
  for (const kind of ["fraud", "terrorism", "hate", "csea", "terrorism"]) await fileRef(env, { ...GOOD, kind });
  env.__sqlite.prepare("UPDATE illegal_notices SET created_at = created_at + id").run();
  assert.deepEqual((await queue(env, admin)).map((r) => r.id), [4, 2, 5, 1, 3]);
});

test("action hides the named post with a staff hold and can't run twice", async () => {
  const { env, admin, member, postId } = await setup();
  const other = seedPost(env.__sqlite, { authorId: member.id, body: "fine" });
  await fileRef(env, { ...GOOD, locations: "/posts/" + postId });
  assert.equal((await decide(env, admin, 1, "action", { postIds: [999999] })).status, 404);
  assert.equal((await decide(env, admin, 1, "action", { postIds: [] })).status, 400, "no post and no note says nothing");
  assert.equal((await decide(env, admin, 1, "action", { postIds: [postId] })).status, 200);
  assert.equal(visibility(env, postId), "hidden");
  assert.equal(visibility(env, other), "public");
  const hold = env.__sqlite.prepare("SELECT holder_kind, holder_id FROM mod_holds WHERE target_id = ? AND released_at IS NULL").get(postId);
  assert.equal(hold?.holder_kind, "staff");
  assert.equal(hold?.holder_id, admin.id);
  assert.equal((await call(env, "/api/posts/" + postId)).status, 404, "guests can't open it anymore");
  assert.equal((await decide(env, admin, 1, "action", { postIds: [other] })).status, 404);
  // Lost race: the statements themselves check the report is still open.
  await forumDb(env).batch(hideNoticePostsStatements(forumDb(env), [other], admin.id, 1, 5));
  assert.equal(visibility(env, other), "public");
});

test("the reference code shows open, action taken or no action with the date and reason", async () => {
  const { env, admin, postId } = await setup();
  const first = await fileRef(env, { ...GOOD, locations: "/posts/" + postId, name: "Sam", email: "sam@example.com" });
  const second = await fileRef(env);
  const open = await statusOf(env, first);
  assert.equal(open.status, "open");
  assert.equal(open.decidedAt, null);
  assert.equal(open.canComplain, false);
  await decide(env, admin, 1, "action", { postIds: [postId] });
  assert.equal((await decide(env, admin, 2, "dismiss", {})).status, 400, "a dismissal needs a reason");
  await decide(env, admin, 2, "dismiss", { reason: "we don't think this breaks the law" });
  const taken = await statusOf(env, first.toLowerCase().replaceAll("-", " "));
  assert.equal(taken.status, "action_taken");
  assert.ok(Date.parse(taken.decidedAt ?? "") > 0);
  const none = await askStatus(env, second);
  assert.equal(none.headers.get("Cache-Control"), "no-store");
  const text = await none.text();
  const body = JSON.parse(text) as Status;
  assert.equal(body.status, "no_action");
  assert.equal(body.reason, "we don't think this breaks the law");
  assert.equal(body.canComplain, true);
  assert.ok(!text.includes(admin.username) && !text.includes("sam@example.com"), "never says who decided or who reported");
  assert.equal((await askStatus(env, newReferenceCode())).status, 404);
  assert.equal((await askStatus(env)).status, 404);
  // The code never travels in the address, where request logs would keep it.
  assert.equal((await call(env, "/api/illegal-reports/status?ref=" + second)).status, 405);
});

test("a complaint with the code reopens a no-action report once", async () => {
  const { env, admin, postId } = await setup();
  const ref = await fileRef(env, { ...GOOD, locations: "/posts/" + postId });
  assert.equal((await complain(env, ref)).status, 409, "not while it's open");
  await decide(env, admin, 1, "dismiss", { reason: "looks fine" });
  assert.equal((await complain(env, ref, " ")).status, 400);
  assert.equal((await complain(env, newReferenceCode())).status, 404);
  assert.equal((await call(env, "/api/illegal-reports/complaint", { method: "POST", body: { ref, text: "x" } })).status, 403, "CSRF");
  assert.equal((await complain(env, ref, "it really is illegal")).status, 200);
  assert.equal((await statusOf(env, ref)).status, "open");
  const [item] = await queue(env, admin);
  assert.equal(item?.status, "open");
  assert.equal(item?.complaint, "it really is illegal");
  assert.ok(Number(row(env)?.first_decided_at) > 0);
  assert.equal(labels(env, admin.id).length, 2, "staff hear about the complaint");
  await decide(env, admin, 1, "dismiss", { reason: "looked again" });
  assert.equal((await complain(env, ref)).status, 409, "only once");
  assert.equal((await statusOf(env, ref)).canComplain, false);
});

test("contact details and free text are cleared a year after the decision, not while open", async () => {
  const { env, admin, postId } = await setup();
  const personal = { ...GOOD, locations: "/posts/" + postId + " my ex sam", law: "UK", name: "Sam", email: "sam@example.com" };
  const ref = await fileRef(env, personal);
  await fileRef(env, personal);
  await decide(env, admin, 1, "dismiss", { reason: "sam's report was fine" });
  const now = Math.floor(Date.now() / 1000);
  assert.equal(await clearOldIllegalNotices(env, now + NOTICE_RETENTION_SECONDS - 60), 0);
  assert.equal(await clearOldIllegalNotices(env, now + NOTICE_RETENTION_SECONDS + 60), 1);
  const done = row(env, 1);
  assert.equal(done?.name, null);
  assert.equal(done?.email, null);
  for (const column of ["locations", "reason", "law", "decision_note", "complaint"]) assert.equal(done?.[column], "", column);
  assert.equal(done?.post_ids, JSON.stringify([postId]), "the record of which post stays");
  assert.equal(done?.status, "dismissed");
  assert.equal(row(env, 2)?.email, "sam@example.com", "open reports keep them");
  assert.equal((await complain(env, ref)).status, 409);
  assert.match(readFileSync(new URL("../worker.ts", import.meta.url), "utf8"), /await clearOldIllegalNotices\(env\)/, "the daily cron runs it");
});

test("the page says not to send the material and links the hotlines, and says what's kept", () => {
  assert.match(ILLEGAL_REPORT_MARKDOWN, /don't copy, save, share or send/);
  for (const link of ["https://report.cybertip.org", "https://report.iwf.org.uk", "https://www.inhope.org/"]) assert.ok(ILLEGAL_REPORT_MARKDOWN.includes(link), link);
  for (const [, href] of ILLEGAL_REPORT_MARKDOWN.matchAll(/\]\(([^)]+)\)/g)) assert.match(href ?? "", /^(\/[a-z]|https:\/\/)/);
  assert.match(ILLEGAL_REPORT_MARKDOWN, /don't have to give your name or email/);
  assert.match(ILLEGAL_REPORT_MARKDOWN, /usually within a few days/);
  assert.match(ILLEGAL_REPORT_MARKDOWN, /only hear from us if we remove their post/);
  assert.match(ILLEGAL_REPORT_MARKDOWN, /deleted one year after we decide/);
});

test("client: form fields, body, status view and the guest's link on a post", () => {
  const doc = makeFakeDocument();
  assert.deepEqual(Object.keys(ILLEGAL_KIND_KEYS), [...ILLEGAL_KINDS], "client and server list the same kinds");
  const form = createIllegalReportForm(doc, "https://x.test/posts/4");
  assert.equal(form.dataset.form, "report-illegal");
  const field = (name: string) => {
    const hit = Array.from(form.querySelectorAll("input,textarea,select"), (n: FakeNode) => n).find((n) => n.name === name);
    assert.ok(hit, name);
    return hit;
  };
  assert.equal(Boolean(field("email").required), false);
  assert.equal(Boolean(field("name").required), false);
  assert.equal(field("locations").required, true);
  assert.equal(form.querySelectorAll("input[type=file]").length, 0);
  assert.equal(createIllegalStatusForm(doc).dataset.form, "report-illegal-status");
  const body = illegalReportBody(new Map([["locations", "4"], ["reason", "r"], ["goodFaith", "on"], ["kind", "csea"]]));
  assert.deepEqual(body, { locations: "4", reason: "r", kind: "csea", law: "", goodFaith: true, name: "", email: "" });
  assert.equal(illegalReportHref(42), "/report-illegal?post=42");
  assert.equal(illegalReportHref("x"), "/report-illegal");
  const shown = illegalStatusView(doc, { status: "no_action", decidedAt: "2026-12-26T00:00:00Z", reason: "<b>no</b>", canComplain: true }, "CODE");
  assert.ok(shown.textContent.includes("<b>no</b>"));
  assert.equal(shown.querySelector("form").dataset.form, "report-illegal-complaint");
  assert.equal(illegalStatusView(doc, { status: "open", canComplain: false }, "CODE").querySelector("form"), null);

  const post = { id: 9, body: "hi", author: { id: 2, username: "a" }, createdAt: "2026-12-26T00:00:00Z", visibility: "public", reactions: {} };
  const link = (viewer: RenderViewer | null) => {
    const card: FakeNode = asFake(createPostCard(post, toDom(doc), viewer));
    return Array.from(card.querySelectorAll("a"), (a: FakeNode) => a).find((a) => a.getAttribute("href") === "/report-illegal?post=9");
  };
  const forGuest = link(null);
  assert.ok(forGuest, "a guest gets a report link on the post");
  assert.equal(forGuest.getAttribute("rel"), "nofollow");
  assert.equal(link({ id: 3, role: "member" }), undefined, "members keep the report button");
});

test("the form says who gets told before sending, and points an intimate image to the 48-hour page", () => {
  const doc = makeFakeDocument();
  const form = createIllegalReportForm(doc, "https://x.test/posts/4");
  for (const key of ["illegalReport.notTold", "illegalReport.cseaNoName", "illegalReport.contactHint"]) assert.ok(form.textContent.includes(key), key);
  const select = form.querySelector("select");
  const link = Array.from(form.querySelectorAll("a"), (a: FakeNode) => a).find((a) => a.getAttribute("href") === "/take-it-down?post=4");
  const hint = link?.parentNode;
  assert.ok(hint, "keeps the post number");
  assert.equal(hint.hidden, true);
  select.value = "intimate-image";
  select.dispatch("change", {});
  assert.equal(hint.hidden, false);
  select.value = "fraud";
  select.dispatch("change", {});
  assert.equal(hint.hidden, true);
  const receipt = illegalReportReceipt(doc, { ref: "ABCDE", canReply: true });
  assert.ok(receipt.textContent.includes("ABCDE") && receipt.textContent.includes("illegalReport.next"), "code, timeframe and outcomes");
});

test("a removed post's author is told once, without who reported it; a report alone or a dismissal tells them nothing", async () => {
  const { env, admin, member, postId } = await setup();
  const locations = "/posts/" + postId;
  const secret = { ...GOOD, locations, name: "Sam", email: "sam@example.com", law: "secret law", reason: "secret why" };
  await fileRef(env, secret);
  await fileRef(env, secret);
  await fileRef(env, secret);
  await decide(env, admin, 1, "dismiss", { reason: "fine" });
  assert.deepEqual(labels(env, member.id), []);
  await decide(env, admin, 2, "action", {});
  assert.deepEqual(labels(env, member.id), [`dsa:hidden:${postId}:`]);
  await decide(env, admin, 3, "action", {});
  assert.equal(labels(env, member.id).length, 1, "already hidden: no second notice");
});

const mailbox = () => {
  const sent: { to: string[]; subject: string; text: string }[] = [];
  const env = makeEnv({
    CAPTCHA: "off", RESEND_API_KEY: "re_test", MAIL_FROM: "Wempo's Forum <no-reply@mail.example>",
    MAIL_FETCH: (_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as (typeof sent)[number]);
      return Promise.resolve(new Response("{}"));
    },
  });
  return { env, sent };
};

test("with an email: a receipt goes out at once, then the decision and how to challenge it", async () => {
  const { env, sent } = mailbox();
  const admin = await person(env, "moderator");
  const res = await file(env, { ...GOOD, reason: "BUY PILLS", name: "BUY PILLS", email: "sam@example.com" });
  const { ref, canReply } = await res.json<{ ref: string; canReply: boolean }>();
  assert.equal(canReply, true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]?.to, ["sam@example.com"]);
  await decide(env, admin, 1, "dismiss", { reason: "BUY PILLS isn't illegal" });
  assert.equal(sent.length, 2);
  assert.match(sent[1]?.text ?? "", /decided not to take action/);
  assert.match(sent[1]?.text ?? "", /look again/);
  assert.match(sent[1]?.text ?? "", /digital services coordinator/);
  await complain(env, ref);
  await decide(env, admin, 1, "action", { postIds: [], reason: "removed it" });
  assert.match(sent[2]?.text ?? "", /took action/);
  assert.doesNotMatch(sent[2]?.text ?? "", /look again/, "the one second look is used up");
  for (const mail of sent) {
    assert.ok(!mail.text.includes("BUY PILLS"), "nothing typed into the form is ever mailed to an unchecked address");
    assert.ok(!mail.text.includes(ref) && !mail.text.includes(admin.username));
  }
});

test("receipts stop after 3 a day per address, the report is still taken, and no email means no mail", async () => {
  const { env, sent } = mailbox();
  for (let i = 0; i < 5; i += 1) await fileRef(env, { ...GOOD, email: "sam@example.com" });
  assert.equal(sent.length, 3);
  assert.equal(row(env, 5)?.status, "open");
  await fileRef(env, GOOD);
  assert.equal(sent.length, 3);
});

test("several items and exact links fit in one report", async () => {
  const { env, admin, member, postId } = await setup();
  const second = seedPost(env.__sqlite, { authorId: member.id, body: "another bad one" });
  const host = "https://" + HOST;
  assert.deepEqual(cleanIllegalNotice({ ...GOOD, locations: `${host}/posts/${postId}\n${host}/posts/${second}` }, HOST).postIds, [postId, second]);
  await fileRef(env, { ...GOOD, locations: `/posts/${postId}\n/posts/${second}` });
  await decide(env, admin, 1, "action", {});
  assert.deepEqual([visibility(env, postId), visibility(env, second)], ["hidden", "hidden"]);
});

test("desk queue: text only, prefilled post numbers, dismiss needs a reason", async () => {
  const doc = makeFakeDocument();
  const sent: [string, unknown][] = [];
  const list = createIllegalReportQueue([
    { id: 3, status: "open", kind: "csea", locations: "/posts/5", postIds: [5], reason: "<i>why</i>", law: "", name: null, email: null, submittedAt: null, decidedAt: null, decidedBy: null, note: "", hiddenPosts: 0, complaint: "" },
  ], doc, (path: string, options?: { body?: unknown }) => { sent.push([path, options?.body]); return Promise.resolve({}); });
  assert.ok(list.textContent.includes("<i>why</i>"));
  const [ids, note] = [...list.querySelectorAll("input")];
  assert.equal(ids.value, "5");
  const [hide, dismiss] = [...list.querySelectorAll("button")];
  dismiss.dispatch("click", { preventDefault() {} });
  assert.equal(sent.length, 0);
  note.value = "not illegal";
  dismiss.dispatch("click", { preventDefault() {} });
  assert.deepEqual(sent[0], ["/api/admin/illegal-reports/3/dismiss", { reason: "not illegal" }]);
  assert.ok(hide);
});
