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

// The removal desk on /take-it-down (src/client/removal-desk*.ts): what it
// shows, what it never loads by itself, and exactly what each button sends.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTakeItDownOwnerPanel, openRemovalDesk } from "#client/removal-desk.js";
import { clockView } from "#client/removal-desk-parts.js";
import { i18nReady } from "#client/i18n.js";
import { notificationItemView } from "#client/notifications.js";
import { FakeNode, asFake, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";

// The real English table, so these tests read what a person would read.
before(async () => {
  const { document: page, fetch: realFetch } = globalThis as { document?: unknown; fetch: typeof fetch };
  const english = readFileSync(new URL("../public/locales/en.json", import.meta.url), "utf8");
  const fakePage = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
  Object.assign(globalThis, { document: fakePage, fetch: () => Promise.resolve(new Response(english)) });
  await i18nReady();
  Object.assign(globalThis, { document: page, fetch: realFetch });
});

const NOW = Date.parse("2026-12-26T12:00:00Z");
const HOUR = 3_600_000;
const at = (hours: number): string => new Date(NOW + hours * HOUR).toISOString();
const place = (kind: string, postId: number | null = null) => ({ kind, postId, url: postId ? "/posts/" + postId : null, by: "sam" });

const REQUEST = {
  id: 5, status: "open", missing: [], locations: "https://wempos-forum.com/posts/12#reply-34 and /posts/99", details: "", actingFor: "self",
  signature: "Sam Example", contact: "sam@example.com", submittedAt: at(-1), dueAt: at(47), decidedAt: null, decidedBy: null,
  removedPosts: 0, removedCopies: 0, firstAlertAt: null, ackedAt: null, ackedBy: null, heldAt: null,
  posts: [{ id: 34, url: "/posts/12#reply-34", by: "sam", hidden: false, pictures: 1 }],
  pictures: [{ key: "on-post", searched: true, places: [place("post", 34)] }, { key: "loose", searched: false, places: [place("gif")] }],
  copies: [
    { key: "sure", verdict: "copy", places: [place("post", 40)] },
    { key: "maybe", verdict: "maybe", places: [place("avatar")] },
    { key: "private", verdict: "maybe", places: [place("message")] },
  ],
};
const ALERTS = { people: [{ userId: 1, username: "wempo", owner: true, email: null, devices: 0 }], emailReady: false, pushReady: true, unreachable: true };
const SEARCH = { working: false, waiting: 0, failed: 0 };

interface Sent { readonly path: string; readonly method: string; readonly body?: unknown }
interface Setup { readonly requests?: unknown[]; readonly owner?: boolean; readonly alerts?: unknown; readonly search?: unknown; readonly replies?: Record<string, unknown> }
const refusal = (status: number, message: string) => Object.assign(new Error(message), { status });

async function desk({ requests = [REQUEST], owner = true, alerts = ALERTS, search = SEARCH, replies = {} }: Setup = {}) {
  const sent: Sent[] = [];
  const state = { now: NOW, tick: () => {}, stopped: false, revoked: [] as string[], copied: "" };
  const all: Record<string, unknown> = {
    "/api/admin/take-it-down": { owner, requests, search, alerts }, "/api/admin/legal-holds": { holds: [] },
    "/api/admin/removal-drills": refusal(404, "not found"), ...replies,
  };
  const doc = makeFakeDocument({ body: new FakeNode("body"), activeElement: null });
  const made = createTakeItDownOwnerPanel(toDom(doc), {
    send: (path, options = {}) => {
      sent.push({ path, method: options.method ?? "GET", ...(options.body === undefined ? {} : { body: options.body }) });
      const reply = all[path] ?? all[path.split("?")[0] ?? ""] ?? {};
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
    },
    now: () => state.now,
    every: (_ms, run) => { state.tick = run; return 1; },
    stop: () => { state.stopped = true; },
    urls: { createObjectURL: () => "blob:test", revokeObjectURL: (url) => { state.revoked.push(url); } },
    clipboard: () => ({ writeText: (text: string) => { state.copied = text; return Promise.resolve(); } }),
  });
  const panel = asFake(made);
  panel.isConnected = true;
  await made.ready;
  const find = (key: string): FakeNode => {
    const hit = panel.querySelector(`[data-focus-key="${key}"]`);
    assert.ok(hit, "no control " + key);
    return hit;
  };
  // fire() waits for the listener, and through it for the whole action.
  const press = (key: string) => find(key).fire("click");
  return { panel, doc, sent, state, all, find, press, status: () => panel.querySelector(".removal-status")?.textContent };
}
type Opened = Awaited<ReturnType<typeof desk>>;
const lastWrite = ({ sent }: Opened) => sent.filter((one) => one.method !== "GET").at(-1);
const clock = ({ panel }: Opened) => panel.querySelector(".removal-clock");

test("the countdown has four stages, and says each one in different words", async () => {
  const stages = [[47, "calm"], [23.99, "soon"], [5.99, "urgent"], [0, "late"], [-3, "late"]] as const;
  for (const [hours, stage] of stages) assert.equal(clockView(at(hours), NOW).stage, stage, String(hours));
  assert.deepEqual(clockView(at(1.5), NOW), { stage: "urgent", hours: 1, minutes: 30 });
  assert.equal(clockView(null, NOW).stage, "late", "no deadline is never shown as fine");
  const opened = await desk();
  const words = [clock(opened)?.textContent];
  for (const hours of [24, 42, 50]) {
    opened.state.now = NOW + hours * HOUR;
    opened.state.tick();
    words.push(clock(opened)?.textContent);
  }
  assert.equal(words[0], "47 h 0 min left");
  assert.equal(new Set(words.map((text) => String(text).replace(/\d+/g, "#"))).size, 4, words.join(" | "));
  assert.match(String(words[3]), /overdue by 3 h 0 min/);
});

test("the timer ends once the desk left the page", async () => {
  const { panel, state } = await desk();
  state.tick();
  assert.equal(state.stopped, false);
  panel.isConnected = false;
  state.tick();
  assert.equal(state.stopped, true);
});

test("no picture is loaded until somebody asks, and the blob link is dropped again", async () => {
  const opened = await desk({ replies: { "/api/admin/take-it-down/5/picture": new Blob(["x"], { type: "image/png" }) } });
  const { panel, sent, state, press, find } = opened;
  assert.equal(panel.querySelector("img"), null);
  assert.ok(!sent.some((one) => one.path.includes("/picture")));
  await press("5:show:maybe");
  assert.equal(sent.at(-1)?.path, "/api/admin/take-it-down/5/picture?key=maybe");
  const image = panel.querySelector("img");
  assert.equal(image?.alt, "picture 4");
  await image?.fire("load");
  assert.deepEqual(state.revoked, ["blob:test"]);
  assert.equal(find("5:show:maybe").getAttribute("aria-expanded"), "true");
  await press("5:show:maybe");
  assert.equal(panel.querySelector("img"), null, "hidden again");
  assert.equal(panel.querySelector('[data-focus-key="5:show:private"]'), null, "a private message picture has no button");
  assert.match(panel.textContent, /in a private message/);
});

test("remove needs a second press and sends only what a person decided", async () => {
  const opened = await desk({ replies: { "/api/admin/take-it-down/5/remove": { posts: 2, copies: 1 } } });
  const { sent, press, find, status } = opened;
  assert.equal(find("5:copy:sure").checked, true);
  assert.equal(find("5:copy:maybe").checked, false);
  assert.equal(find("5:later:maybe").checked, true);
  find("5:numbers").value = "77, 34";
  find("5:later:private").checked = false;
  find("5:keep:private").checked = true;
  await press("5:remove");
  assert.equal(lastWrite(opened), undefined, "the first press only asks");
  await press("5:remove");
  assert.deepEqual(lastWrite(opened), {
    path: "/api/admin/take-it-down/5/remove", method: "POST", body: { postIds: [34, 77], pictures: ["loose", "sure"], keep: ["private"] },
  });
  assert.equal(status(), "done: 2 posts hidden, 1 other copies deleted.");
  assert.equal(sent.filter((one) => one.path === "/api/admin/take-it-down").length, 2, "the list was loaded again");
});

test("an unticked post and picture stay out of the removal; the thread around a reply is never named", async () => {
  const opened = await desk();
  opened.find("5:post:34").checked = false;
  opened.find("5:picture:loose").checked = false;
  opened.find("5:copy:sure").checked = false;
  await opened.press("5:remove");
  await opened.press("5:remove");
  assert.deepEqual(lastWrite(opened)?.body, { postIds: [], pictures: [], keep: [] });
  const links = [...opened.panel.querySelectorAll(".removal-post")].flatMap((post) => [...post.querySelectorAll("a")]).map((link) => link.getAttribute("href"));
  assert.deepEqual(links, ["/posts/12#reply-34"]);
  assert.match(opened.panel.textContent, /not found here: 99/);
});

test("ack, the clock's own hide, missing parts and alerts are all said", async () => {
  const emailed = { ...REQUEST, missing: ["good_faith", "signature"], firstAlertAt: at(-1), heldAt: at(-1) };
  const opened = await desk({ requests: [emailed] });
  assert.match(opened.panel.textContent, /is missing: the good faith statement, a signature\. write back/);
  assert.match(opened.panel.textContent, /a person still has to decide/);
  assert.match(opened.panel.textContent, /first alert left the forum/);
  assert.match(opened.panel.textContent, /nobody can be reached outside the forum/);
  assert.match(opened.panel.textContent, /only exact ones/);
  await opened.press("5:ack");
  assert.deepEqual(lastWrite(opened), { path: "/api/admin/take-it-down/5/ack", method: "POST" });
});

test("reloading keeps what was ticked on another request, and the focus", async () => {
  const other = { ...REQUEST, id: 6 };
  const opened = await desk({ requests: [REQUEST, other] });
  opened.find("6:numbers").value = "81";
  opened.find("6:post:34").checked = false;
  for (const key of ["6:numbers", "6:post:34"]) await opened.panel.fire("change", { target: opened.find(key) });
  opened.doc.activeElement = opened.find("5:ack");
  opened.all["/api/admin/take-it-down"] = { owner: true, requests: [{ ...REQUEST, ackedAt: at(0), ackedBy: "wempo" }, other], search: SEARCH, alerts: ALERTS };
  await opened.press("5:ack");
  assert.equal(opened.find("6:numbers").value, "81");
  assert.equal(opened.find("6:post:34").checked, false);
  assert.equal(opened.find("5:post:34").checked, true);
  assert.equal(opened.find("5").ownerFocused, true, "the button is gone, so its request gets the focus");
});

test("copies found after the removal are decided one by one", async () => {
  const removed = { ...REQUEST, status: "removed", decidedAt: at(-1), decidedBy: "wempo", posts: [], pictures: [] };
  const opened = await desk({ requests: [removed], replies: { "/api/admin/take-it-down/5/copies": { removed: 0, kept: 1 } } });
  assert.equal(clock(opened), null, "no countdown on a decided request");
  await opened.press("5:keep:maybe");
  assert.deepEqual(lastWrite(opened), { path: "/api/admin/take-it-down/5/copies", method: "POST", body: { remove: [], keep: ["maybe"] } });
  await opened.press("5:copy:sure");
  await opened.press("5:copy:sure");
  assert.deepEqual(lastWrite(opened)?.body, { remove: ["sure"], keep: [] });
});

test("a test alert that reached nothing says so; the owner manages responders", async () => {
  const people = [...ALERTS.people, { userId: 9, username: "ada", owner: false, email: "ada@example.com", devices: 2 }];
  const opened = await desk({ alerts: { ...ALERTS, people, unreachable: false }, replies: { "/api/admin/removal-responders/test": { results: [] } } });
  await opened.press("responder:test");
  assert.match(String(opened.status()), /^nothing was sent/);
  opened.find("responder:name").value = " ada ";
  opened.find("responder:email").value = "new@example.com";
  await opened.press("responder:save");
  assert.deepEqual(lastWrite(opened), { path: "/api/admin/removal-responders", method: "POST", body: { username: "ada", email: "new@example.com" } });
  await opened.press("responder:9");
  await opened.press("responder:9");
  assert.deepEqual(lastWrite(opened), { path: "/api/admin/removal-responders/9", method: "DELETE" });
});

test("more requests than one page: show more brings the rest, and answering one keeps them", async () => {
  const more = { owner: true, requests: [{ ...REQUEST, id: 6 }], next: null };
  const opened = await desk();
  opened.all["/api/admin/take-it-down"] = { owner: true, requests: [REQUEST], search: SEARCH, alerts: ALERTS, next: 50 };
  opened.all["/api/admin/take-it-down?skip=50"] = more;
  await opened.press("5:ack");
  assert.equal(opened.panel.querySelectorAll(".removal-clock").length, 1);
  await opened.press("desk:more");
  assert.equal(opened.panel.querySelectorAll(".removal-clock").length, 2);
  await opened.press("6:ack");
  assert.equal(opened.panel.querySelectorAll(".removal-clock").length, 2);
  assert.equal(opened.panel.querySelector('[data-focus-key="desk:more"]'), null);
});

test("a second responder gets the requests but none of the owner's tools", async () => {
  const opened = await desk({ owner: false });
  assert.ok(opened.find("5:remove"));
  for (const key of ["responder:save", "5:packet", "hold:add"]) assert.equal(opened.panel.querySelector(`[data-focus-key="${key}"]`), null, key);
  assert.deepEqual(opened.sent.map((one) => one.path), ["/api/admin/take-it-down"], "nothing owner-only is asked for");
  assert.doesNotMatch(opened.panel.textContent, /no alert email/, "a hidden address isn't called missing");
});

test("an admin who isn't a responder sees nothing; other errors are said", async () => {
  const doc = toDom(makeFakeDocument({ activeElement: null }));
  const failing = (status: number) => ({ send: () => Promise.reject(refusal(status, "no")), every: () => 1, stop: () => {} });
  assert.equal(await openRemovalDesk(doc, "admin", failing(403)), null);
  const panel = await openRemovalDesk(doc, "admin", failing(500));
  assert.equal(asFake(panel).querySelector(".removal-status")?.textContent, "no");
});

test("the report packet is loaded on request, read-only, and says nothing was sent", async () => {
  const opened = await desk({ replies: { "/api/admin/take-it-down/5/packet": { text: "packet text" } } });
  assert.ok(!opened.sent.some((one) => one.path.endsWith("/packet")));
  await opened.press("5:packet");
  const area = opened.panel.querySelector("textarea");
  assert.equal(area?.value, "packet text");
  assert.equal(area?.readOnly, true);
  assert.match(opened.panel.textContent, /nothing was sent to anybody/);
  await opened.press("5:packet-copy");
  assert.equal(opened.state.copied, "packet text");
});

test("drills are a table where they're on, and nothing where they aren't", async () => {
  assert.equal((await desk()).panel.querySelector("table"), null);
  const drill = { requestId: 8, alertMinutes: 0.4, decisionMinutes: 125, inTime: true, copyDown: false, outcome: "removed" };
  const { panel } = await desk({ replies: { "/api/admin/removal-drills": { drills: [drill], summary: { count: 1, inTime: 1 } } } });
  assert.deepEqual([...panel.querySelectorAll("td")].map((cell) => cell.textContent), ["0 h 0 min", "2 h 5 min", "yes", "no"]);
});

test("the reminder notification has its own words", () => {
  const view = notificationItemView(toDom({ id: 1, targetPostId: null, read: false, label: "takeitdown:waiting" }));
  assert.match(view.label, /still waiting for an answer/);
});
