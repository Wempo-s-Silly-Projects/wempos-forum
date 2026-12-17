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

// Illegal-content reports (Discourse-parity F9): off-by-default module;
// "it's illegal" reports need the accuracy box, sort first on the desk,
// hide nothing on their own, notify the reporter (receipt + outcome) and the
// author only when the post is hidden; the audit list is staff-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { toDom } from "./helpers/fake-dom.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { cleanIllegalDetails, hiddenLabel, MAX_LAW_TEXT } from "../api/dsa-reports.ts";
import { dsaNotificationLabel, illegalPayload, prepareIllegalReport, syncIllegalFields } from "#client/dsa-reports.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "dsa" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "dsa-reporting", value: true } });
    assert.equal(res.status, 200);
  }
  const author = await person(env);
  const reporter = await person(env);
  const postId = seedPost(env.__sqlite, { authorId: author.id, body: "some words here" });
  return { env, owner, author, reporter, postId };
}
type Person = Awaited<ReturnType<typeof person>>;
const report = (env: TestEnv, who: Person, postId: number, body: unknown) => call(env, `/api/posts/${postId}/reports`, { method: "POST", session: who.session, body });
const labels = (env: TestEnv, userId: number) => env.__sqlite
  .prepare("SELECT label FROM notifications WHERE user_id = ? ORDER BY id").all(userId).map((row) => row.label);
const dsaRow = (env: TestEnv, reportId: unknown) => {
  const row = env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = ?").get("dsa_report." + String(reportId));
  return row ? JSON.parse(String(row.value)) : null;
};
const lastReportId = (env: TestEnv) => env.__sqlite.prepare("SELECT MAX(id) AS id FROM reports").get()?.id;
const resolve = (env: TestEnv, who: Person, reportId: unknown, action: string) => call(env, `/api/admin/reports/${String(reportId)}/resolve`, { method: "POST", session: who.session, body: { action } });

test("cleanIllegalDetails needs the box ticked and caps the law text", () => {
  assert.deepEqual(cleanIllegalDetails({ goodFaith: true, law: "  DE\n§ 130 StGB " }), { law: "DE § 130 StGB" });
  assert.deepEqual(cleanIllegalDetails({ goodFaith: true }), { law: "" });
  assert.throws(() => cleanIllegalDetails({ goodFaith: "yes", law: "x" }), /tick the confirmation/);
  assert.throws(() => cleanIllegalDetails(null), /fill in/);
  assert.throws(() => cleanIllegalDetails({ goodFaith: true, law: "x".repeat(MAX_LAW_TEXT + 1) }), /under 200/);
});

test("an illegal report stores its details, sends a receipt and sorts first without hiding the post", async () => {
  const { env, owner, author, reporter, postId } = await setup();
  const other = await person(env);
  const otherPost = seedPost(env.__sqlite, { authorId: author.id, body: "other words" });
  assert.equal((await report(env, other, otherPost, { reason: "ordinary spam" })).status, 201);
  const res = await report(env, reporter, postId, { reason: "this breaks the law", illegal: { goodFaith: true, law: "DE" } });
  assert.equal(res.status, 201);
  const id = lastReportId(env);
  const row = dsaRow(env, id);
  assert.equal(row.law, "DE");
  assert.equal(row.goodFaith, true);
  assert.equal(row.postId, postId);
  assert.deepEqual(labels(env, reporter.id), ["dsa:received"]);
  assert.deepEqual(labels(env, author.id), [], "the author hears nothing just because of a report");
  const post = env.__sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(postId);
  assert.equal(post?.visibility, "public");
  const queue = (await (await call(env, "/api/admin/reports", { session: owner.session })).json()) as { reports: { id: unknown; illegal: unknown }[] };
  assert.equal(queue.reports[0]?.id, id);
  assert.deepEqual(queue.reports[0]?.illegal, { law: "DE" });
  assert.equal(queue.reports[1]?.illegal, null);
});

test("an illegal report without the confirmation is refused and writes nothing", async () => {
  const { env, reporter, postId } = await setup();
  const res = await report(env, reporter, postId, { reason: "bad", illegal: { law: "FR" } });
  assert.equal(res.status, 400);
  assert.equal(lastReportId(env), null);
  assert.deepEqual(labels(env, reporter.id), []);
});

test("with the module off the illegal part is ignored and it's an ordinary report", async () => {
  const { env, reporter, postId } = await setup({ on: false });
  const res = await report(env, reporter, postId, { reason: "bad", illegal: { law: "FR" } });
  assert.equal(res.status, 201);
  assert.equal(dsaRow(env, lastReportId(env)), null);
  assert.deepEqual(labels(env, reporter.id), []);
});

test("hiding the post records the decision, tells the reporter and tells the author with the law", async () => {
  const { env, owner, author, reporter, postId } = await setup();
  await report(env, reporter, postId, { reason: "illegal stuff", illegal: { goodFaith: true, law: "DE" } });
  const id = lastReportId(env);
  assert.equal((await resolve(env, owner, id, "hide_post")).status, 200);
  const row = dsaRow(env, id);
  assert.equal(row.decision, "action_taken");
  assert.equal(row.decidedBy, owner.id);
  assert.deepEqual(labels(env, reporter.id), ["dsa:received", "dsa:actioned"]);
  assert.deepEqual(labels(env, author.id), [hiddenLabel(postId, "DE")]);
  const reporterName = env.__sqlite.prepare("SELECT username FROM users WHERE id = ?").get(reporter.id)?.username;
  assert.ok(!labels(env, author.id).join(" ").includes(String(reporterName)), "never names the reporter");
});

test("dismissing tells the reporter and nobody else", async () => {
  const { env, owner, author, reporter, postId } = await setup();
  await report(env, reporter, postId, { reason: "illegal stuff", illegal: { goodFaith: true } });
  const id = lastReportId(env);
  assert.equal((await resolve(env, owner, id, "dismiss")).status, 200);
  assert.equal(dsaRow(env, id).decision, "no_action");
  assert.deepEqual(labels(env, reporter.id), ["dsa:received", "dsa:dismissed"]);
  assert.deepEqual(labels(env, author.id), []);
});

test("ordinary reports resolve without any illegal-content notices", async () => {
  const { env, owner, author, reporter, postId } = await setup();
  await report(env, reporter, postId, { reason: "spam" });
  assert.equal((await resolve(env, owner, lastReportId(env), "hide_post")).status, 200);
  assert.deepEqual(labels(env, reporter.id), []);
  assert.deepEqual(labels(env, author.id), []);
});

test("the audit list is staff-only and shows each report and decision", async () => {
  const { env, owner, reporter, postId } = await setup();
  await report(env, reporter, postId, { reason: "illegal stuff", illegal: { goodFaith: true, law: "IT" } });
  const id = lastReportId(env);
  await resolve(env, owner, id, "dismiss");
  assert.equal((await call(env, "/api/admin/dsa-reports", { session: reporter.session })).status, 403);
  assert.equal((await call(env, "/api/admin/dsa-reports", {})).status, 401);
  const res = await call(env, "/api/admin/dsa-reports", { session: owner.session });
  assert.equal(res.status, 200);
  const entry = ((await res.json()) as { reports: Record<string, unknown>[] }).reports[0] ?? assert.fail("no audit entry");
  assert.equal(entry.reportId, id);
  assert.equal(entry.postId, postId);
  assert.equal(entry.law, "IT");
  assert.equal(entry.decision, "no_action");
  assert.ok(entry.reporter);
  assert.ok(entry.decidedBy);
});

// A tiny document stub: just what the dialog helpers touch.
function stubDocument({ on = true } = {}) {
  const make = () => ({ hidden: false, checked: false, required: false, textContent: "", onchange: null as (() => void) | null });
  const els = {
    "#report-illegal": make(),
    "#report-illegal-toggle": make(),
    "#report-illegal-fields": make(),
    "#report-good-faith": make(),
    "label[for='report-reason']": make(),
    'meta[name="site-modules-on"]': { getAttribute: () => (on ? "dsa-reporting" : "") },
  };
  const lookup: Record<string, unknown> = els;
  return { els, querySelector: (selector: string) => lookup[selector] ?? null };
}
const values = (map: Record<string, string>) => ({ get: (key: string) => (key in map ? map[key] ?? null : null) });

test("client: the dialog part shows only for posts with the module on and resets each time", () => {
  const doc = stubDocument();
  doc.els["#report-illegal-toggle"].checked = true;
  prepareIllegalReport(toDom(doc), "post");
  assert.equal(doc.els["#report-illegal"].hidden, false);
  assert.equal(doc.els["#report-illegal-toggle"].checked, false);
  assert.equal(doc.els["#report-illegal-fields"].hidden, true);
  prepareIllegalReport(toDom(doc), "profile");
  assert.equal(doc.els["#report-illegal"].hidden, true);
  const off = stubDocument({ on: false });
  prepareIllegalReport(toDom(off), "post");
  assert.equal(off.els["#report-illegal"].hidden, true);
});

test("client: ticking the toggle opens the fields and makes the confirmation required", () => {
  const doc = stubDocument();
  prepareIllegalReport(toDom(doc), "post");
  doc.els["#report-illegal-toggle"].checked = true;
  doc.els["#report-illegal-toggle"].onchange?.();
  assert.equal(doc.els["#report-illegal-fields"].hidden, false);
  assert.equal(doc.els["#report-good-faith"].required, true);
  doc.els["#report-illegal-toggle"].checked = false;
  assert.equal(syncIllegalFields(toDom(doc)), false);
  assert.equal(doc.els["#report-good-faith"].required, false);
});

test("client: illegalPayload reads the form only when the part is shown and ticked", () => {
  const doc = stubDocument();
  assert.deepEqual(illegalPayload(values({ illegal: "on", law: " DE ", goodFaith: "on" }), toDom(doc)), { law: "DE", goodFaith: true });
  assert.deepEqual(illegalPayload(values({ illegal: "on" }), toDom(doc)), { law: "", goodFaith: false });
  assert.equal(illegalPayload(values({}), toDom(doc)), null);
  doc.els["#report-illegal"].hidden = true;
  assert.equal(illegalPayload(values({ illegal: "on", goodFaith: "on" }), toDom(doc)), null);
});

test("client: dsa notification labels map to their keys and leave others alone", () => {
  assert.equal(dsaNotificationLabel("dsa:received"), "dsaReports.received");
  assert.equal(dsaNotificationLabel("dsa:actioned"), "dsaReports.actioned");
  assert.equal(dsaNotificationLabel("dsa:dismissed"), "dsaReports.dismissed");
  assert.equal(dsaNotificationLabel("dsa:hidden:12:DE"), "dsaReports.authorHidden");
  assert.equal(dsaNotificationLabel("dsa:hidden:12:"), "dsaReports.authorHiddenNoLaw");
  assert.equal(dsaNotificationLabel("someone replied"), null);
});
