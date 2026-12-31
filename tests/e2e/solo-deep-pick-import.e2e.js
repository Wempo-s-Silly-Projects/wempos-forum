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
// An old XenForo forum comes in by the server's own doors: a picture that was
// too big to send is on the list of what stayed behind, one that came along
// shows, an old address of one reply leads to that reply, and how far it is
// is for staff only. Alone, because the forum does one import at a time.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { gzipSync } from "node:zlib";
import { BASE_URL, closeBrowser } from "./browser.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { outside } from "./deep-server2-kit.js";
import { asks, isTold, look, newMember, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually } from "./kit.js";
import { changeRows } from "./rows.js";
import { ROOT } from "./server.js";

after(closeBrowser);

const UPLOAD = "/api/admin/import/upload";
const FIRST_PICTURE = 1_000_000_001;
const MOST_TICKS = 20;

/** Sends one gzipped piece, the way the import page does. */
const sendsPiece = (owner, kind, seq, bytes) => owner.page.evaluate(async ([address, piece]) => {
  const { csrfToken } = await (await fetch("/api/session")).json();
  const answer = await fetch(address, { method: "PUT", headers: { "x-csrf-token": csrfToken }, body: new Uint8Array(piece) });
  return answer.status;
}, [`${UPLOAD}/chunk?kind=${kind}&seq=${seq}`, [...gzipSync(bytes)]]);

/** A picture with the line in front of it that says which one it is. */
const framed = (header, bytes) => Buffer.concat([Buffer.from(`${JSON.stringify({ ...header, size: bytes.length })}\n`), bytes]);

test("an old forum comes in: the picture too big to send is listed by name, the other shows, and an old reply's address finds that reply", async () => {
  const [owner, member] = [await openOwner(), await newMember("curious")];
  await withPeople("pick-import", [owner, member.person], async () => {
    await owner.goto("/about");
    const { modules } = await asks(owner, "GET", "/api/admin/modules");
    const before = modules.find(({ id }) => id === "community-import").enabled;
    await asks(owner, "PUT", "/api/admin/modules", { id: "community-import", enabled: true });
    const status = async () => (await asks(owner, "GET", "/api/admin/import/status")).job;
    try {
      const tag = unique("x").replace(/[^A-Za-z0-9]/g, "").slice(-8);
      const topic = 1_000_000 + Math.floor(Math.random() * 900_000_000);
      const reply = topic + 1;
      await asks(owner, "POST", `${UPLOAD}/start`, {
        source: "xenforo", communityName: `club ${tag}`, oldSiteUrl: "https://old.example/forum", consent: { ownerOfForum: true, membersTold: true },
      }, 201);
      await isTold(member.person, 403, "", "GET", "/api/admin/import/status");
      const post = (sourceId, more) => ["post", { sourceId, placeId: "talk", authorId: "1", createdAt: 1_700_000_000, body: `words of ${sourceId} ${tag}`, topicId: null, ...more }];
      const image = (n, filename) => ({ sourceId: `pic${n}`, url: `stage-image:${n}`, filename, size: 100 });
      const records = [
        ["member", { sourceId: "1", displayName: `Ada${tag}`, joinedAt: 1_600_000_000 }], ["place", { sourceId: "talk", name: `Talk ${tag}`, kind: "forum" }],
        post(String(topic), { sourceTopicId: String(topic), images: [image(1, "huge.png"), image(2, "small.png")] }), post(String(reply), { topicId: String(topic) }),
      ];
      assert.equal(await sendsPiece(owner, "records", 1, records.map(([t, v]) => JSON.stringify({ t, v })).join("\n")), 201);
      assert.equal(await sendsPiece(owner, "image", FIRST_PICTURE, framed({ n: 1, type: "image/png", big: true }, Buffer.alloc(0))), 201);
      const picture = await readFile(join(ROOT, "tests", "e2e", "files", "pic.png"));
      assert.equal(await sendsPiece(owner, "image", FIRST_PICTURE + 1, framed({ n: 2, type: "image/png" }, picture)), 201);
      const summary = { posts: 2, images: 2, imageBytes: 200, members: 1, places: [{ sourceId: "talk", name: "Talk", posts: 2, images: 2, imageBytes: 200 }], missing: {} };
      await asks(owner, "POST", `${UPLOAD}/done`, { summary, pieces: { records: 1, images: 2 } });
      await asks(owner, "POST", "/api/admin/import/go", {});
      let job = await status();
      for (let tick = 0; tick < MOST_TICKS && job.status === "importing"; tick += 1) {
        assert.equal((await firstAnswer(`${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`)).status, 200);
        job = await status();
      }
      assert.deepEqual([job.status, job.progress.messagesRead, job.progress.totalPosts], ["done", 2, 2], JSON.stringify(job));
      const { text: list } = await firstAnswer(`${BASE_URL}/api/admin/import/missing.csv`, { person: owner });
      const huge = list.split("\n").filter((line) => line.includes("pic1"));
      assert.equal(huge.length, 1, list);
      assert.match(huge[0], /^image,image_too_big,pic1,.*huge\.png/);
      assert.equal(list.includes("small.png"), false, "the one that came isn't on it");

      const found = await look("SELECT ip.source_id, ip.post_id FROM import_posts ip WHERE ip.job_id = ?", job.id);
      const now = Object.fromEntries(found.map((row) => [row.source_id, row.post_id]));
      await member.person.goto(`/threads/old-words.${topic}/post-${reply}`);
      assert.equal(new URL(member.person.page.url()).pathname + new URL(member.person.page.url()).hash, `/posts/${now[topic]}#reply-${now[reply]}`);
      await member.person.page.locator(`article[data-post-id="${now[topic]}"] img.post-attachment`).first().waitFor();
      await member.person.page.locator(`article[data-post-id="${now[reply]}"]`).first().waitFor();
      const short = await outside(`/posts/${reply}/`);
      assert.deepEqual([short.status, short.header("location")], [301, `/posts/${now[topic]}#reply-${now[reply]}`], "XenForo's short address of a post");

      // What it may write counts per day, and the owner can have a limit of their own.
      const budget = async (day) => {
        await changeRows(["UPDATE import_jobs SET budget_day = ?, budget_used = 500, settings_json = json_set(settings_json, '$.dailyRowBudget', 1000) WHERE id = ?", day, job.id]);
        const { used, limit } = (await status()).budget;
        return [used, limit];
      };
      assert.deepEqual(await budget("2026-01-01"), [0, 1000], "another day's rows don't count today");
      const today = async () => budget((await status()).budget.day);
      await eventually("today's do", async () => String(await today()) === "500,1000");
      // Away from the topic before it's hidden, so no open page asks for it again.
      await member.person.goto("/about");
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id IN (SELECT post_id FROM import_posts WHERE job_id = ?)", job.id]);
      const { tags } = await asks(owner, "GET", "/api/tags");
      for (const { id } of tags.filter(({ label }) => label.includes(tag))) await asks(owner, "DELETE", `/api/admin/tags/${id}`);
    } finally {
      const job = await status();
      if (job && !["done", "cancelled", "failed"].includes(job.status)) await asks(owner, "POST", "/api/admin/import/cancel", {});
      await asks(owner, "PUT", "/api/admin/modules", { id: "community-import", enabled: before });
    }
  });
});
