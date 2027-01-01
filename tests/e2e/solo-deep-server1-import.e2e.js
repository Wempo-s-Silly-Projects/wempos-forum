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

// Bringing an old community in, step by step by the server's own doors (the
// page that does it for you has the import walks): what the upload takes, how
// long it says it takes, and what the posts, names and links look like after.
// One at a time, because the forum does one import at a time.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { gzipSync } from "node:zlib";
import { BASE_URL, PASSWORD, closeBrowser } from "./browser.js";
import { asks, isTold, look, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { uniquePicture } from "./kit.js";
import { sha256Hex } from "../../api/core/crypto.js";
import { inspectImageUpload } from "../../api/core/images.js";
import { encodeImageFrame, imageSeq } from "../../public/js/import-readers/upload-format.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const UPLOAD = "/api/admin/import/upload";
const MOST_TICKS = 20;
const consent = { ownerOfForum: true, membersTold: true };

/** One gzipped piece of lines, the way the import page sends it. */
const sendsPiece = (owner, seq, records) => owner.page.evaluate(async ([number, bytes]) => {
  const { csrfToken } = await (await fetch("/api/session")).json();
  const answer = await fetch(`/api/admin/import/upload/chunk?kind=records&seq=${number}`, { method: "PUT", headers: { "x-csrf-token": csrfToken }, body: new Uint8Array(bytes) });
  return [answer.status, await answer.json()];
}, [seq, [...gzipSync(records.map(([t, v]) => JSON.stringify({ t, v })).join("\n"))]]);

/** One gzipped piece as it is. */
const sendsBytes = (owner, kind, seq, piece) => owner.page.evaluate(async ([what, number, bytes]) => {
  const { csrfToken } = await (await fetch("/api/session")).json();
  const answer = await fetch(`/api/admin/import/upload/chunk?kind=${what}&seq=${number}`, { method: "PUT", headers: { "x-csrf-token": csrfToken }, body: new Uint8Array(bytes) });
  return [answer.status, await answer.json()];
}, [kind, seq, [...piece]]);

const summaryOf = (posts, places, more = {}) => ({ posts, images: 0, imageBytes: 0, members: 3, places, missing: {}, ...more });
const status = async (owner) => (await asks(owner, "GET", "/api/admin/import/status")).job;

/** The every-minute timer, by hand, until the import is in. */
async function untilDone(owner) {
  for (let tick = 0; tick < MOST_TICKS; tick += 1) {
    const { status: answer, text } = await firstAnswer(`${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
    assert.equal(answer, 200, text);
    const job = await status(owner);
    if (job.status === "done") return job;
    assert.equal(job.status, "importing", JSON.stringify(job));
  }
  throw new Error(`not in after ${MOST_TICKS} ticks: ${JSON.stringify(await status(owner))}`);
}

async function withImport(label, body) {
  const owner = await openOwner();
  await withPeople(label, [owner], async () => {
    await owner.goto("/about");
    const { modules } = await asks(owner, "GET", "/api/admin/modules");
    const before = modules.find(({ id }) => id === "community-import").enabled;
    await asks(owner, "PUT", "/api/admin/modules", { id: "community-import", enabled: true });
    try {
      await body(owner);
    } finally {
      const job = await status(owner);
      if (job && !["done", "cancelled", "failed"].includes(job.status)) await asks(owner, "POST", "/api/admin/import/cancel", {});
      await asks(owner, "PUT", "/api/admin/modules", { id: "community-import", enabled: before });
    }
  });
}

test("one import at a time, a piece that came twice is no trouble, the wait is told in days, and calling it off clears the table", () => withImport("deep-server1-import-start", async (owner) => {
  const start = { source: "flarum", communityName: unique("oldclub"), oldSiteUrl: "https://old.example/forum", consent };
  const { jobId } = await asks(owner, "POST", `${UPLOAD}/start`, start, 201);
  await isTold(owner, 409, "", "POST", `${UPLOAD}/start`, start);
  const lines = [["member", { sourceId: "1", displayName: "Someone" }]];
  assert.deepEqual(await sendsPiece(owner, 1, lines), [201, { ok: true }]);
  assert.deepEqual(await sendsPiece(owner, 1, lines), [200, { ok: true, already: true }], "the same piece again");
  const summary = summaryOf(4000, [{ sourceId: "p1", name: "Talk", posts: 4000, images: 0, imageBytes: 0 }], { images: 1, imageBytes: 3_300_000 });
  await asks(owner, "POST", `${UPLOAD}/done`, { summary, pieces: { records: 1, images: 0 } });
  const { estimate } = await status(owner);
  assert.deepEqual([estimate.days, estimate.imageMb, estimate.fits], [2, 3, true], "a day and a bit is two days");
  await asks(owner, "POST", "/api/admin/import/cancel", {});
  assert.deepEqual(await look("SELECT COUNT(*) AS left_over FROM import_stage WHERE job_id = ?", jobId), [{ left_over: 0 }]);
  const discord = { token: "x".repeat(60), guildId: "1".repeat(18), consent: {} };
  await isTold(owner, 400, "from 1 to 72 hours", "POST", "/api/admin/import/discord/start", { ...discord, gapHours: 73 });
  await isTold(owner, 400, "tick all three boxes", "POST", "/api/admin/import/discord/start", { ...discord, gapHours: 72 });
}));

test("what comes in: names in plain letters, closed and pinned topics, dates, quotes, old links, and a list of what stayed behind", () => withImport("deep-server1-import-in", async (owner) => {
  const tag = unique("i").replace(/[^A-Za-z0-9]/g, "").slice(-8);
  const topic = 1_000_000 + Math.floor(Math.random() * 900_000_000);
  const [made, edited] = [1_700_000_000, 1_700_009_000];
  const long = `it was a long and sunny day ${tag} and everybody had something to say about the garden`;
  await asks(owner, "POST", `${UPLOAD}/start`, { source: "flarum", communityName: `club ${tag}`, oldSiteUrl: "https://old.example/forum", consent }, 201);
  const post = (sourceId, more) => ["post", { sourceId, placeId: "news", authorId: "1", createdAt: made, body: `${sourceId} ${tag}`, topicId: null, ...more }];
  assert.deepEqual(await sendsPiece(owner, 1, [
    ["member", { sourceId: "1", displayName: `Gro\u00dfe${tag}`, joinedAt: made }],
    ["member", { sourceId: "2", displayName: "secret name", anonymise: true }],
    ["member", { sourceId: "3", displayName: `Old${tag}`, joinedAt: made }],
    ["place", { sourceId: "news", name: `News ${tag}`, kind: "announcements" }],
    ["place", { sourceId: "talk", name: `Talk ${tag}`, kind: "forum" }],
    post("closed", { sourceTopicId: String(topic), locked: true, pinned: true, editedAt: edited }),
    post("open", { placeId: "talk", body: long }),
    post("answer", { topicId: "closed", authorId: "3", replyToId: "open", body: `an answer ${tag}` }),
    ["missing", { kind: "file", reason: "unsupported", sourceId: "77", detail: "=1+1" }],
  ]), [201, { ok: true }]);
  const place = (sourceId, name) => ({ sourceId, name, posts: 2, images: 0, imageBytes: 0 });
  await asks(owner, "POST", `${UPLOAD}/done`, { summary: summaryOf(3, [place("news", "News"), place("talk", "Talk")]), pieces: { records: 1, images: 0 } });
  await asks(owner, "POST", "/api/admin/import/go", {});
  const { id: jobId, report } = await untilDone(owner);
  assert.deepEqual([report.members, report.posts, report.places, report.missingByReason.unsupported], [3, 3, 2, 1], JSON.stringify(report));
  const { text: list } = await firstAnswer(`${BASE_URL}/api/admin/import/missing.csv`, { person: owner });
  assert.ok(list.includes("file,unsupported,77,,'=1+1\n"), `a spreadsheet never runs a line: ${list}`);

  const rows = await look("SELECT ip.source_id, p.id, p.board, p.body, p.created_at, p.edited_at, p.pinned_at, EXISTS (SELECT 1 FROM thread_locks l WHERE l.post_id = p.id) AS locked, u.username FROM import_posts ip JOIN posts p ON p.id = ip.post_id JOIN users u ON u.id = p.author_id WHERE ip.job_id = ?", jobId);
  const { closed, open, answer } = Object.fromEntries(rows.map((row) => [row.source_id, row]));
  assert.deepEqual([closed.username, closed.board, open.board], [`Grosse${tag}`, "updates", "general"]);
  assert.deepEqual([closed.created_at, closed.edited_at, Number(closed.locked), Boolean(closed.pinned_at), Boolean(open.pinned_at)], [made, edited, 1, true, false]);
  assert.equal(answer.body, `> @Grosse${tag}: ${long}\nan answer ${tag}`, "an answer from elsewhere starts with what it answers");

  await owner.goto(`/old/forum/d/${topic}-the-news`);
  assert.equal(new URL(owner.page.url()).pathname, `/posts/${closed.id}`, "an old address in a folder finds its topic");

  // An old member gets back in with a link, for a while.
  const found = (await asks(owner, "GET", `/api/admin/import/members?q=${tag.toLowerCase()}`)).members;
  assert.deepEqual(found.map(({ sourceId }) => sourceId).sort(), ["1", "3"], "any part of the name finds them");
  const { link } = await asks(owner, "POST", "/api/admin/import/claim-link", { jobId, sourceId: "1" }, 201);
  const [, token] = /\/signin#claim=(.+)$/.exec(link);
  const [job, member, , signature] = token.split(".");
  const old = [job, member, Math.floor(Date.now() / 1000) - 60, signature].join(".");
  await changeRows(["UPDATE import_members SET claim_code_hash = ? WHERE job_id = ? AND source_id = '1'", await sha256Hex(old), jobId]);
  await isTold(owner, 400, "expired or was already used", "POST", "/api/auth/claim", { token: old, password: PASSWORD });
  await changeRows(["UPDATE import_members SET claim_code_hash = ? WHERE job_id = ? AND source_id = '1'", await sha256Hex(token), jobId]);
  assert.deepEqual(await asks(owner, "POST", "/api/auth/claim", { token, password: PASSWORD }), { username: `Grosse${tag}` });

  await changeRows(["UPDATE posts SET visibility = 'hidden', pinned_at = NULL WHERE id IN (SELECT post_id FROM import_posts WHERE job_id = ?)", jobId]);
  const { tags } = await asks(owner, "GET", "/api/tags");
  for (const { id } of tags.filter(({ label }) => label.includes(tag))) await asks(owner, "DELETE", `/api/admin/tags/${id}`);
}));

test("what else comes in: an old address with a name, a post that's only pictures, more than fit on one post, and nothing hidden or taken down", () => withImport("deep-server1-import-odd", async (owner) => {
  const tag = unique("o").replace(/[^A-Za-z0-9]/g, "").slice(-8);
  const pictures = Array.from({ length: 5 }, () => uniquePicture().buffer);
  const down = await sha256Hex((await inspectImageUpload(new Uint8Array(pictures[0]))).bytes);
  await changeRows(["INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)", down]);
  await asks(owner, "POST", `${UPLOAD}/start`, { source: "mybb", communityName: `odd ${tag}`, oldSiteUrl: "https://old.example/", consent }, 201);
  const post = (sourceId, more) => ["post", { sourceId, placeId: "talk", authorId: "1", createdAt: 1_700_000_000, body: `${sourceId} ${tag}`, topicId: "start", ...more }];
  assert.deepEqual(await sendsPiece(owner, 1, [
    ["member", { sourceId: "1", displayName: `Ana${tag}`, joinedAt: 1_700_000_000 }], ["place", { sourceId: "talk", name: `Talk ${tag}`, kind: "forum" }],
    post("start", { topicId: null, sourceTopicId: "42", sourceTopicAliases: [`path:Thread-${tag}`], locked: true, images: pictures.map((_, index) => ({ sourceId: `p${index + 1}`, url: `stage-image:${index + 1}`, filename: `${index + 1}.png` })) }),
    post("other", { topicId: null, body: `the end is ||a surprise|| ${tag}` }),
    post("quotes", { replyToId: "other" }), post("only", { body: "", images: [{ sourceId: "p2", url: "stage-image:2", filename: "2.png" }] }), post("zero", { body: `\0${tag}` }),
  ]), [201, { ok: true }]);
  for (const [index, bytes] of pictures.entries()) {
    const piece = gzipSync(encodeImageFrame({ n: index + 1, type: "image/png" }, new Uint8Array(bytes)));
    assert.deepEqual(await sendsBytes(owner, "image", imageSeq(index + 1), piece), [201, { ok: true }]);
  }
  await asks(owner, "POST", `${UPLOAD}/done`, { summary: summaryOf(5, [{ sourceId: "talk", name: "Talk", posts: 5, images: 6, imageBytes: 600 }], { images: 6, imageBytes: 600 }), pieces: { records: 1, images: 5 } });
  await asks(owner, "POST", "/api/admin/import/go", {});
  const { id: jobId } = await untilDone(owner);
  const rows = await look("SELECT ip.source_id, p.id, p.body FROM import_posts ip JOIN posts p ON p.id = ip.post_id WHERE ip.job_id = ?", jobId);
  const { start, quotes, only, zero } = Object.fromEntries(rows.map((row) => [row.source_id, row]));
  assert.equal(quotes.body, `> @Ana${tag}: the end is \u2592\u2592\u2592 ${tag}\nquotes ${tag}`, "a quote gives nothing away");
  assert.deepEqual([only.body, zero.body], ["*(picture)*", tag]);
  const under = await look("SELECT p.id, p.parent_id, p.body, COUNT(a.id) AS pictures FROM posts p LEFT JOIN attachments a ON a.post_id = p.id WHERE p.id = ? OR p.parent_id = ? OR p.body = '*(more pictures)*' GROUP BY p.id ORDER BY p.id", start.id, start.id);
  assert.equal(Number(under.find(({ id }) => id === start.id).pictures), 3, "three on the post itself");
  const more = under.filter(({ body }) => body === "*(more pictures)*");
  assert.deepEqual(more.map(({ parent_id: parent, pictures: count }) => [parent, Number(count)]), [[start.id, 1]], "the rest right under it, without the one that was taken down");
  assert.deepEqual(await look("SELECT reason FROM thread_locks WHERE post_id = ?", start.id), [{ reason: "closed on the old forum" }]);
  const { text: list } = await firstAnswer(`${BASE_URL}/api/admin/import/missing.csv`, { person: owner });
  assert.match(list, /p1.*removed under a takedown/);
  await owner.goto(`/Thread-${tag}`);
  assert.equal(new URL(owner.page.url()).pathname, `/posts/${start.id}`, "an old address without a number finds its topic");

  await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE body = '*(more pictures)*' OR id IN (SELECT post_id FROM import_posts WHERE job_id = ?)", jobId]);
  const { tags } = await asks(owner, "GET", "/api/tags");
  for (const { id } of tags.filter(({ label }) => label.includes(tag))) await asks(owner, "DELETE", `/api/admin/tags/${id}`);
}));
