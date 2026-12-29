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

// The import with the picture scanner on: it waits while the scanner is down,
// stays inside the minute's requests, and never loses a post or a picture.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { tagLabel } from "../api/import/names.js";
import { writePosts } from "../api/import/write-posts.js";
import { createImportJob, writeMembers, writePlaces } from "../api/import/writer.js";
import { all, call, count, importWorld, row, tick } from "./helpers/import.js";
import { png } from "./helpers/png.js";

const ON = Object.freeze({
  IMAGE_SCAN: "on", IMAGE_SCAN_USERNAME: "user", IMAGE_SCAN_PASSWORD: "made up",
  IMAGE_SCAN_ALERT_EMAILS: "adult@example.com", RESEND_API_KEY: "made up", MAIL_FROM: "forum@example.com",
});
const REQUESTS = 45;
const OLD_SITE = "https://old.example.com/";

const image = (n) => ({ sourceId: `i${n}`, url: `${OLD_SITE}${n}.png`, filename: `${n}.png`, size: 100, contentType: "image/png" });
const images = (from, many) => Array.from({ length: many }, (_, n) => image(from + n));
const post = (sourceId, extra = {}) => ({ sourceId, placeId: "c1", authorId: "m1", createdAt: 1_700_000_000, body: `post ${sourceId}`, topicId: null, images: [], ...extra });

/** A forum with a phpBB import under way, whose next posts are `posts`. */
async function importing(posts, bindings = ON) {
  const w = await importWorld();
  const scanner = { isDown: false, asked: 0 };
  const scan = async (_url, { body }) => {
    scanner.asked += 1;
    if (scanner.isDown) return new Response("", { status: 503 });
    return Response.json({ sha256_hex: createHash("sha256").update(body).digest("hex"), classification: "no-known-match" });
  };
  Object.assign(w.env, bindings, { IMAGE_SCAN_FETCH: scan });
  const jobId = await createImportJob(w.env, { source: "phpbb", communityName: "Old Place", settings: { oldSiteUrl: OLD_SITE } });
  await writeMembers(w.env, jobId, [{ sourceId: "m1", displayName: "Zoe" }]);
  await writePlaces(w.env, jobId, [{ sourceId: "c1", name: "General", kind: "forum" }], 1);
  row(w.env, "UPDATE import_jobs SET status = 'importing'");
  const status = async () => (await (await call(w.env, "/api/admin/import/status", { as: w.owner })).json()).job;
  let fetched = 0;
  const minute = async () => {
    const before = fetched + scanner.asked;
    await tick(w.env, async (url) => {
      fetched += 1;
      return new Response(png({ shade: Number(/(\d+)\.png$/.exec(url)[1]) }));
    });
    return fetched + scanner.asked - before;
  };
  // What a tick that ran out of room leaves behind.
  await tick(w.env);
  row(w.env, "UPDATE import_jobs SET status = 'importing', runner_json = json_set(runner_json, '$.phase', 'read', '$.pending', json(?))",
    JSON.stringify({ batch: { members: [], places: [], posts, missing: [] }, stage: "posts", index: 0 }));
  return { ...w, jobId, scanner, status, minute, sources: () => all(w.env, "SELECT source_id FROM import_posts ORDER BY post_id").map((found) => found.source_id) };
}

test("a post that starts with a zero character comes over instead of vanishing", async () => {
  const w = await importing([]);
  const { counts } = await writePosts(w.env, w.jobId, [post("a", { body: "\0hello\0 there" }), post("b", { body: "\0" })], async () => null);
  assert.equal(row(w.env, "SELECT body FROM posts WHERE id = (SELECT post_id FROM import_posts WHERE source_id = 'a')")?.body, "hello there");
  assert.deepEqual(all(w.env, "SELECT source_id, reason FROM import_missing").map((item) => ({ ...item })), [{ source_id: "b", reason: "empty_message" }]);
  assert.deepEqual([counts.imported, counts.missingPosts], [1, 1]);
  assert.equal(tagLabel("\0news"), "news");
});

test("while the scanner is down the import waits, and then nothing is missing", async () => {
  const w = await importing([post("a"), post("b", { images: images(1, 2) }), post("c")]);
  w.scanner.isDown = true;
  await w.minute();
  assert.deepEqual(w.sources(), ["a"], "what came before the picture is in");
  const waiting = await w.status();
  assert.deepEqual([waiting.status, waiting.waitingForScanner, waiting.waitingForBudget], ["importing", true, false]);
  for (let n = 0; n < 8; n += 1) await w.minute();
  assert.equal((await w.status()).status, "importing", "a long outage never ends the import");

  w.scanner.isDown = false;
  await w.minute();
  assert.equal((await w.status()).waitingForScanner, false);
  assert.deepEqual(w.sources(), ["a", "b", "c"]);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM attachments"), 2);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM import_missing"), 0);
});

test("the scanner's requests count, so a minute never asks for more than it may", async () => {
  const w = await importing([post("a", { images: images(1, 20) }), post("b", { images: images(21, 20) }), post("c", { images: images(41, 30) })]);
  const asked = [await w.minute(), await w.minute(), await w.minute()];
  assert.ok(Math.max(...asked) <= REQUESTS, `asked ${asked}`);
  assert.deepEqual(w.sources().filter((id) => "abc".includes(id)), ["a", "b", "c"]);
  const stored = count(w.env, "SELECT COUNT(*) AS n FROM attachments");
  const listed = count(w.env, "SELECT COUNT(*) AS n FROM import_missing WHERE kind = 'image'");
  assert.deepEqual([stored, listed], [62, 8], "22 pictures of one post fit in a minute, the rest is listed");
});

test("with the scanner off a post keeps up to 40 pictures", async () => {
  const w = await importing([post("a", { images: images(1, 40) })], {});
  assert.equal(await w.minute(), 40);
  assert.equal(w.scanner.asked, 0);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM attachments"), 40);
});
