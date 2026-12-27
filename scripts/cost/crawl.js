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

// A made-up crawl of a local copy (docs/crawler-budget.md). Before every round
// a member "writes", so each copy kept for guests goes stale, as a new post
// does on the real site. Prints the rows read per crawler request, then uses
// up a small crawler share and shows what a robot and a member get after that.
//
//   node scripts/cost/crawl.js <checkout> <forum.sqlite> <work-dir> [rounds]
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { installCaches } from "../../deploy/host/cache.js";
import { startCostForum } from "./cost-forum.js";
import { CRAWLER_UA } from "./measure.js";

const PAGES_A_ROUND = 10;
const PAGES = 40;
const ASKS_PAST_THE_SHARE = 40;
const MARKDOWN = "text/markdown";
const FROM = { "CF-Connecting-IP": "203.0.113.5" };
const ROBOT = { ...FROM, "User-Agent": CRAWLER_UA };

const roundOf = (pages, round) => {
  const first = (round * PAGES_A_ROUND) % pages.length;
  return [
    ["/sitemap.xml", ROBOT], ["/feed.xml", ROBOT], ["/", { ...ROBOT, Accept: MARKDOWN }],
    ...pages.slice(first, first + PAGES_A_ROUND).map((id) => ["/posts/" + id, { ...ROBOT, Accept: MARKDOWN }]),
    ["/api/posts", { ...FROM, "User-Agent": "python-requests/2.32" }],
  ];
};

async function crawlRounds(forum, ask, rounds) {
  const pages = forum.meta.roots.slice(0, PAGES);
  let requests = 0;
  let rowsRead = 0;
  for (let round = 0; round < rounds; round += 1) {
    await forum.db.prepare("UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1").run();
    for (const [path, headers] of roundOf(pages, round)) {
      const { cost } = await ask(path, { headers });
      requests += 1;
      rowsRead += cost.rowsRead;
    }
  }
  console.log(`${requests} crawler requests in ${rounds} rounds, a member write before each: ${rowsRead} rows read, ${(rowsRead / requests).toFixed(1)} a request`);
}

// One percent of the day is 1,000 requests; the day's total already says 995.
async function pastTheShare(forum, ask, budget) {
  const today = budget.utcDay(Date.now());
  await forum.db.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.crawler_share_percent', '1', 0)").run();
  await forum.db.prepare("INSERT OR REPLACE INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, 995, 0, 0)").bind(today).run();
  budget.resetCrawlerBudget();
  const statuses = [];
  for (let i = 0; i < ASKS_PAST_THE_SHARE; i += 1) statuses.push((await ask("/sitemap.xml", { headers: ROBOT })).status);
  console.log("a robot past its share:", statuses.join(" "));
  const member = await ask("/feed.xml", { viewer: "member", headers: ROBOT });
  const guest = await ask("/api/posts", { headers: FROM });
  console.log(`a member with a robot's name on /feed.xml: ${member.status}; a guest's browser on /api/posts: ${guest.status}`);
  console.log("today's count:", JSON.stringify(await forum.db.prepare("SELECT requests, rows_read, blocked FROM crawler_budget WHERE day = ?").bind(today).first()));
  assert.equal(statuses.at(-1), 503, "a robot past its share is told to come back tomorrow");
  assert.deepEqual([member.status, guest.status], [200, 200], "people are never counted");
}

export async function crawl(checkout, sqliteFile, workDir, rounds = 10) {
  const budget = await import(pathToFileURL(join(resolve(checkout), "api/core/crawler-budget.js")).href);
  installCaches();
  // Each part gets its own forum: the Worker keeps settings for a while, so
  // the second one wouldn't see the smaller share in the first one's memory.
  const onItsOwnForum = async (name, part) => {
    const forum = await startCostForum(checkout, sqliteFile, join(workDir, name));
    try {
      await part(forum, async (path, options) => {
        const reply = await forum.ask(path, options);
        await budget.settleCrawlerBudget();
        return reply;
      });
    } finally {
      await forum.dispose();
    }
  };
  await onItsOwnForum("rounds", (forum, ask) => crawlRounds(forum, ask, rounds));
  await onItsOwnForum("share", (forum, ask) => pastTheShare(forum, ask, budget));
}

if (import.meta.main) {
  const [checkout, file, work, rounds = "10"] = process.argv.slice(2);
  if (!checkout || !file || !work) throw new Error("usage: node scripts/cost/crawl.js <checkout> <forum.sqlite> <work-dir> [rounds]");
  await crawl(checkout, file, work, Number(rounds));
}
