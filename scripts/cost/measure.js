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

// What each kind of request costs: runs the forum's real Worker on a local D1
// (scripts/cost/cost-forum.js) and writes down the rows read, the statements
// and the answer itself. compare.js puts two runs side by side, so a change
// that should only make things cheaper can be shown to change nothing else.
//
//   node scripts/cost/seed-forum.js <forum.sqlite> --scale ci
//   node scripts/cost/measure.js <checkout> <forum.sqlite> <out-dir>
//
// <checkout> is the code to run: this folder, or another one with its own
// node_modules. COST_LOG=home:member also prints every statement of one probe,
// COST_CRAWLER_BUDGET=off measures without the crawler budget.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startCostForum } from "./cost-forum.js";

export const CRAWLER_UA = "Mozilla/5.0 (compatible; ExampleBot/1.0; +https://example.com/bot)";
const SCRIPT_UA = "python-requests/2.32";
const MARKDOWN = { Accept: "text/markdown" };
const PROFILES = ["member1", "user6", "user8"];

const mcp = (method, params) => ({
  path: "/mcp", method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
});
const tool = (name, args) => mcp("tools/call", { name, arguments: args });
const crawler = (path, accept) => ({ path, headers: { "User-Agent": CRAWLER_UA, ...(accept ? { Accept: accept } : {}) } });

/** Every request to measure, by name. `long` is the longest thread. */
export function probesFor({ roots, longRoots = [] }) {
  const [recent, busy, old] = [roots.at(-1), roots[Math.floor(roots.length * 0.9)], roots[5]];
  const [long] = longRoots;
  return {
    session: { path: "/api/session" },
    home: { path: "/api/posts" },
    "home-new": { path: "/api/posts?sort=new" },
    "home-unanswered": { path: "/api/posts?unanswered=1" },
    "board-general": { path: "/api/posts?board=general" },
    "board-help": { path: "/api/posts?board=help" },
    mine: { path: "/api/posts?mine=1" },
    "post-recent": { path: "/api/posts/" + recent },
    "post-busy": { path: "/api/posts/" + busy },
    "post-old": { path: "/api/posts/" + old },
    presence: { path: "/api/presence" },
    search: { path: "/api/search?q=texture" },
    tags: { path: "/api/tags" },
    "tag-page": { path: "/api/tags/help/posts" },
    me: { path: "/api/me" },
    version: { path: "/api/version" },
    "user-directory": { path: "/api/user-directory" },
    ...Object.fromEntries(PROFILES.map((name) => ["profile-" + name, { path: "/api/users/" + name }])),
    // What feed readers, robots and AI agents ask for.
    "md-home": { path: "/", headers: MARKDOWN },
    "md-board": { path: "/c/general", headers: MARKDOWN },
    "md-post": { path: "/posts/" + busy, headers: MARKDOWN },
    rss: { path: "/feed.xml" },
    "rss-board": { path: "/c/general/feed.xml" },
    sitemap: { path: "/sitemap.xml" },
    llms: { path: "/llms.txt" },
    robots: { path: "/robots.txt" },
    "agent-card": { path: "/.well-known/agent-card.json" },
    openapi: { path: "/openapi.json" },
    "mcp-tools": mcp("tools/list", {}),
    "mcp-recent": tool("recent_posts", { limit: 10 }),
    "mcp-board": tool("list_board", { board: "help", limit: 10 }),
    "mcp-search": tool("search_posts", { query: "texture" }),
    "mcp-post": tool("get_post", { id: busy }),
    // The same pages for a robot and for a browser (docs/crawler-budget.md).
    "page-post": { path: "/posts/" + busy, headers: { Accept: "text/html" } },
    "crawl-page-home": crawler("/", "text/html"),
    "crawl-page-post": crawler("/posts/" + busy, "text/html"),
    "crawl-md-post": crawler("/posts/" + old, "text/markdown"),
    "crawl-rss": crawler("/feed.xml"),
    "crawl-sitemap": crawler("/sitemap.xml"),
    "crawl-api-post": { path: "/api/posts/" + old, headers: { "User-Agent": SCRIPT_UA } },
    ...(long ? {
      "post-long": { path: "/api/posts/" + long },
      "post-long-again": { path: "/api/posts/" + long },
      "md-post-long": { path: "/posts/" + long, headers: MARKDOWN },
      "mcp-post-long": tool("get_post", { id: long }),
    } : {}),
  };
}

// Page two is wherever page one says it starts.
function secondPage(body) {
  const { nextBefore } = JSON.parse(body);
  return nextBefore ? { path: "/api/posts?before=" + encodeURIComponent(nextBefore) } : null;
}

/** Asks for every probe as every viewer; answers { viewer: { probe: cost } } and saves it with each body. */
export async function measure(checkout, sqliteFile, outDir) {
  mkdirSync(join(outDir, "bodies"), { recursive: true });
  let watched = false;
  const forum = await startCostForum(checkout, sqliteFile, join(outDir, "work"), {
    bindings: { CRAWLER_BUDGET: process.env.COST_CRAWLER_BUDGET ?? "on" },
    log: (sql, rowsRead) => { if (watched) console.log(String(rowsRead).padStart(7), sql.replace(/\s+/g, " ")); },
  });
  const report = {};
  const probe = async (viewer, name, { path, ...request }) => {
    watched = process.env.COST_LOG === `${name}:${viewer}`;
    const { status, body, cost } = await forum.ask(path, { viewer, ...request });
    writeFileSync(join(outDir, "bodies", `${viewer}__${name}.txt`), body);
    report[viewer][name] = { ...cost, status, hash: createHash("sha256").update(body).digest("hex").slice(0, 16) };
    return body;
  };
  try {
    for (const viewer of Object.keys(forum.meta.viewers)) {
      report[viewer] = {};
      for (const [name, request] of Object.entries(probesFor(forum.meta))) {
        const body = await probe(viewer, name, request);
        const next = name === "home" ? secondPage(body) : null;
        if (next) await probe(viewer, "home-page2", next);
      }
    }
  } finally {
    await forum.dispose();
  }
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 1));
  return report;
}

if (import.meta.main) {
  const [checkout, file, out] = process.argv.slice(2);
  if (!checkout || !file || !out) throw new Error("usage: node scripts/cost/measure.js <checkout> <forum.sqlite> <out-dir>");
  if (!existsSync(file)) throw new Error("no such file: " + file);
  for (const [viewer, probes] of Object.entries(await measure(checkout, file, out))) {
    console.log(viewer, "reads", Object.values(probes).reduce((sum, { rowsRead }) => sum + rowsRead, 0), "rows in all");
    for (const [name, { status, rowsRead, statements }] of Object.entries(probes)) {
      console.log("  ", name.padEnd(22), status, String(rowsRead).padStart(8), "rows", String(statements).padStart(4), "statements");
    }
  }
}
