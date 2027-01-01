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

// The made-up forum of scripts/crowd.js, its ready files, and what making them
// costs. The pages come from the forum's own Worker and publisher; only the
// place the files go to (a folder) and the memory of the Durable Object are
// stand-ins.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { RATE_LIMIT_BINDINGS } from "../api/core/config.js";
import { buildFurther, buildPicture, buildReady, buildWhole } from "../api/ready/build.js";
import { headersFile } from "../api/ready/cloudflare-target.js";
import { objectStore } from "../api/ready/hub.js";
import { MOST_THREADS, Publisher } from "../api/ready/publisher.js";
import { forumSource } from "../api/ready/source.js";
import { fromNode, toNode } from "../deploy/host/ready-object.js";
import { SqliteD1 } from "../deploy/host/sqlite-d1.js";
import { seedForum } from "./cost/seed-forum.js";
import { countingDb, newCounter, startLocalD1 } from "./cost/workerd-d1.js";
import worker from "../worker.js";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const ORIGIN = "https://wempos-forum.com";
const REPLIES_A_THREAD = 8;
const MEMBERS = 200;
const LONG_THREADS = Object.freeze([400, 150, 80, 40, 25]); // replies in each
const TAGS = ["art", "bugs", "chat", "maps", "music", "news", "pixel-art", "questions", "sounds", "tools"];
const EMOJI = "crowdwave";
const PAGES_A_LOOK = 60; // as in api/ready/hub.js

/** Small and seeded, so every run asks for the same things. */
export function dice(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

// The bytes only have to look like a picture and be as many as a real one has.
function picture(rand, most) {
  const bytes = new Uint8Array(1_000 + Math.floor(rand() * most));
  for (let at = 0; at < bytes.length; at += 1) bytes[at] = rand() * 256;
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
}

function addPicturesAndTags(sqlite, threads) {
  const rand = dice(7);
  const now = Math.floor(Date.now() / 1000);
  const members = sqlite.prepare("SELECT id FROM users ORDER BY id").all().map(({ id }) => id);
  const posts = sqlite.prepare("SELECT id, author_id FROM posts WHERE parent_id IS NULL AND visibility = 'public' ORDER BY id").all();
  sqlite.exec("BEGIN");
  const avatar = sqlite.prepare("UPDATE users SET avatar_mime = 'image/png', avatar_data = ?, avatar_updated_at = ?, avatar_version = ?, avatar_status = 'approved' WHERE id = ?");
  for (const id of members.filter((member) => member % 3 === 0)) avatar.run(picture(rand, 12_000), now, `v${id}`, id);
  const attachment = sqlite.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) VALUES (?, ?, ?, ?, 'approved', 'v1', 'image/png', ?, 'upload')");
  const chunk = sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)");
  for (let at = 0; at < threads; at += 10) {
    const post = posts[Math.floor(rand() * posts.length)];
    const id = `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`;
    const bytes = picture(rand, 90_000);
    attachment.run(id, post.id, post.author_id, now, createHash("sha256").update(bytes).digest("hex"));
    chunk.run(id, bytes);
  }
  const tag = sqlite.prepare("INSERT INTO forum_tags (id, slug, label, created_by, created_at) VALUES (?, ?, ?, 1, ?)");
  TAGS.forEach((slug, at) => tag.run(at + 1, slug, slug, now));
  const tagged = sqlite.prepare("INSERT OR IGNORE INTO thread_tags (post_id, tag_id) VALUES (?, ?)");
  for (const { id } of posts) if (rand() < 0.3) tagged.run(id, 1 + Math.floor(rand() * TAGS.length));
  sqlite.prepare("INSERT INTO community_emoji (name, uploader_id, mime, data, hash, status, version, created_at, decided_at) VALUES (?, 1, 'image/png', ?, 'emoji', 'approved', 'v1', ?, ?)")
    .run(EMOJI, picture(rand, 4_000), now, now);
  sqlite.prepare(`UPDATE posts SET body = body || ' :${EMOJI}:' WHERE id % 20 = 0`).run();
  sqlite.exec("COMMIT");
}

/** A forum in `file`: threads with replies, one very long thread, members, boards, pictures and tags. */
export async function makeForum(file, threads) {
  await seedForum(file, { threads, replies: threads * REPLIES_A_THREAD, users: MEMBERS, longThreads: LONG_THREADS, seed: 1 });
  const database = new SqliteD1(file);
  addPicturesAndTags(database.sqlite, threads);
  database.sqlite.exec("PRAGMA journal_mode = DELETE");
  database.close();
}

// ---- the forum's own Worker, in this process ------------------------------------

const TYPES = Object.freeze({ ".html": "text/html; charset=utf-8", ".json": "application/json", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json" });

function filesOfTheApp(request) {
  const { pathname } = new URL(request.url);
  const isFile = Object.hasOwn(TYPES, extname(pathname)) && !pathname.includes("..") && existsSync(join(ROOT, "public", pathname));
  return new Response(readFileSync(join(ROOT, "public", isFile ? pathname : "index.html")), { headers: { "Content-Type": isFile ? TYPES[extname(pathname)] : TYPES[".html"] } });
}

const everyoneMayPass = { limit: async () => ({ success: true }) };

/**
 * `answer(request)` is the whole Worker. The bot check, the crawler budget and
 * the rate limits are off: they turn requests away, and this is about what an
 * answer costs.
 */
export function forumWorker(database) {
  const env = {
    FORUM_DB: database, SITE_ORIGIN: ORIGIN, PASSWORD_PEPPER: "made-up-for-the-crowd-only", CAPTCHA: "off", CRAWLER_BUDGET: "off",
    // Pages know there are ready ones; the publisher here looks by itself.
    READY_PAGES: "on", READY_TARGET: {}, READY: { getByName: () => ({ fetch: async () => Response.json({ seen: 0 }) }) },
    ANALYTICS_ENABLED: "true", VERSION: "crowd", ASSETS: { fetch: async (request) => filesOfTheApp(request) },
    ...Object.fromEntries(Object.values(RATE_LIMIT_BINDINGS).map((name) => [name, everyoneMayPass])),
  };
  const later = new Set();
  const waitUntil = (task) => {
    const done = Promise.resolve(task).catch(() => {}).finally(() => later.delete(done));
    later.add(done);
  };
  return { env, answer: (request) => worker.fetch(request, env, { waitUntil, passThroughOnException() {} }), finish: () => Promise.all(later) };
}

/** What kind of page an address is, for the tables. */
export function kindOfPage(address) {
  if (address === "/") return "home";
  if (/^\/api\//.test(address)) return "picture";
  if (address === "/sitemap.xml") return "sitemap";
  if (address.endsWith(".xml")) return "feed";
  const [, first, rest] = address.split("/");
  return { posts: "thread", users: "profile", c: "board", tag: "tag" }[rest ? first : ""] ?? "plain page";
}

// ---- making the files -------------------------------------------------------------

/** Durable Object storage as hub.js uses it, counting the rows. */
function countingStorage() {
  const database = new DatabaseSync(":memory:");
  const rows = { read: 0, written: 0 };
  return {
    rows,
    sql: {
      exec(text, ...values) {
        const statement = database.prepare(text);
        if (/^\s*SELECT/i.test(text)) {
          const found = statement.all(...values.map(toNode)).map(fromNode);
          rows.read += found.length;
          return found;
        }
        rows.written += Number(statement.run(...values.map(toNode)).changes);
        return [];
      },
    },
    transactionSync: (work) => work(),
  };
}

/** The same `publish` as api/ready/cloudflare-target.js, into a folder `wrangler dev` can serve. */
function folderTarget(folder) {
  const up = new Map();
  const bodies = new Map();
  const onDisk = (path) => join(folder, decodeURIComponent(path));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "_headers"), headersFile());
  return {
    up,
    publishes: 0,
    async publish(files, readBody) {
      const missing = [];
      for (const [path, { hash, type }] of files) {
        if (up.get(path)?.hash === hash) continue;
        const body = await readBody(hash) ?? bodies.get(hash);
        if (!body) {
          missing.push(hash);
          continue;
        }
        bodies.set(hash, body);
        mkdirSync(dirname(onDisk(path)), { recursive: true });
        writeFileSync(onDisk(path), body);
        up.set(path, { hash, type, body });
      }
      for (const path of up.keys()) {
        if (files.has(path)) continue;
        rmSync(onDisk(path));
        up.delete(path);
      }
      this.publishes += 1;
      return { missing };
    },
  };
}

/**
 * The free plan lets one run of a Worker ask D1 50 times (a batch is one):
 * https://developers.cloudflare.com/d1/platform/limits/. The next question
 * fails here as it does there.
 */
export const MOST_QUERIES = 50;
function limitedCounter() {
  let queries = 0;
  return {
    ...newCounter(),
    get queries() { return queries; },
    set queries(count) {
      queries = count;
      if (count > MOST_QUERIES) throw new Error("D1_ERROR: too many questions in one run (free plan)");
    },
  };
}

/** Runs the publisher until every address has its file, or can't have one. */
export async function makeFiles(file, folder) {
  const database = new SqliteD1(file);
  const counter = limitedCounter();
  const forum = forumWorker(countingDb(database, counter));
  const storage = countingStorage();
  const target = folderTarget(folder);
  const source = forumSource(forum.env, "crowd");
  const store = objectStore(storage);
  const asked = { pages: 0, pictures: 0 };
  const tooLong = [];
  const problems = [];
  let ahead = 0; // the publisher's pauses don't have to be sat out
  let files = new Map();
  // Every run of a maker has the free plan's 50 questions to itself.
  async function inOneRun(address, work) {
    counter.queries = 0;
    try {
      return await work();
    } finally {
      if (counter.queries > MOST_QUERIES) tooLong.push(address);
      counter.queries = 0;
    }
  }
  const publisher = new Publisher({
    source, target, pagesPerLook: PAGES_A_LOOK,
    store: { ...store, save: (state, all, ...rest) => { files = all; return store.save(state, all, ...rest); } },
    build: {
      page: (address) => {
        asked.pages += 1;
        return buildWhole(address, {
          page: () => inOneRun(address, () => buildReady(address, forum.env, forum.answer)),
          further: (some) => inOneRun(address, () => buildFurther(some, forum.env, forum.answer)),
        });
      },
      picture: (address) => { asked.pictures += 1; counter.queries = 0; return buildPicture(address, forum.env, forum.answer); },
    },
    now: () => Date.now() + ahead,
    report: (what, error) => problems.push(`${what}: ${error.message}`),
  });
  const wanted = await source.addresses(MOST_THREADS);
  const began = performance.now();
  let looks = 0;
  for (let again = 0; again !== null; looks += 1) {
    ahead += again;
    counter.queries = 0;
    ({ again } = await publisher.look());
  }
  const seconds = (performance.now() - began) / 1000;
  await forum.finish();
  /** Hides a post the way the database hears of it. Answers how long until the publisher had every file with it taken away. */
  const hide = async (id, words) => {
    const hasIt = () => [...target.up].filter(([, { body }]) => Buffer.from(body).includes(words)).map(([path]) => path);
    const before = hasIt();
    const at = performance.now();
    database.sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(id);
    let ms = null;
    const { publish } = target;
    target.publish = async (...set) => {
      const answer = await publish.apply(target, set);
      ms ??= performance.now() - at;
      return answer;
    };
    counter.queries = 0;
    await publisher.look();
    target.publish = publish;
    return { copies: before.length, ms, left: hasIt() };
  };
  return { hide, close: () => database.close(), up: target.up, files, wanted, problems, seconds, looks, publishes: target.publishes, asked, tooLong, objectRows: storage.rows };
}

// ---- what it costs ------------------------------------------------------------------

const average = (list) => list.reduce((sum, one) => sum + one, 0) / list.length;
const rounded = (number) => Math.round(number * 10) / 10;

/**
 * The forum's Worker on workerd's own D1, which counts rows like Cloudflare
 * does. `spent()` answers what was used since it was last asked.
 */
export async function countedForum(file, workDir) {
  const { db, dispose } = await startLocalD1(ROOT, file, workDir);
  const counter = newCounter();
  const forum = forumWorker(countingDb(db, counter));
  const spent = () => {
    const now = { ...counter };
    Object.assign(counter, newCounter());
    return now;
  };
  return { ...forum, spent, dispose };
}

/** Makes up to `most` pages of every kind, one at a time: { kind: { sampled, rowsRead, mostRowsRead, queries, mostQueries, rowsWritten, ms } }. */
export async function costOfMaking(file, workDir, most) {
  const forum = await countedForum(file, workDir);
  try {
    const source = forumSource(forum.env, "crowd");
    await source.addresses(MOST_THREADS);
    const list = forum.spent();
    const all = await source.addresses(MOST_THREADS);
    forum.spent();
    const byKind = Map.groupBy(all, kindOfPage);
    const make = async (address, build) => {
      const began = performance.now();
      const made = await build(address, forum.env, forum.answer);
      const ms = performance.now() - began;
      await forum.finish();
      return { made, ms, ...forum.spent() };
    };
    const cold = await make("/about", buildReady);
    const pictures = new Set();
    const costs = {};
    const add = (kind, runs) => {
      costs[kind] = {
        sampled: runs.length, rowsRead: rounded(average(runs.map(({ rowsRead }) => rowsRead))), mostRowsRead: Math.max(...runs.map(({ rowsRead }) => rowsRead)),
        queries: rounded(average(runs.map(({ queries }) => queries))), mostQueries: Math.max(...runs.map(({ queries }) => queries)),
        rowsWritten: runs.reduce((sum, { rowsWritten }) => sum + rowsWritten, 0), ms: rounded(average(runs.map(({ ms }) => ms))),
      };
    };
    for (const [kind, addresses] of byKind) {
      const step = Math.max(1, addresses.length / most);
      const runs = [];
      for (let at = 0; at < addresses.length; at += step) runs.push(await make(addresses[Math.floor(at)], buildReady));
      for (const { made } of runs) for (const one of made?.pictures ?? []) pictures.add(one);
      add(kind, runs);
    }
    // The longest thread is the worst page there is.
    const { id } = await forum.env.FORUM_DB.prepare("SELECT parent_id AS id FROM posts WHERE parent_id IS NOT NULL GROUP BY parent_id ORDER BY COUNT(*) DESC LIMIT 1").first();
    forum.spent();
    const whole = (address, ...how) => buildWhole(address, { page: () => buildReady(address, ...how), further: (some) => buildFurther(some, ...how) });
    add("longest thread", [await make(`/posts/${id}`, whole)]);
    const shown = [];
    for (const address of [...pictures].slice(0, most)) shown.push(await make(address, buildPicture));
    add("picture", shown);
    return { list: { rowsRead: list.rowsRead }, coldStart: { rowsRead: cold.rowsRead, queries: cold.queries }, counts: Object.fromEntries([...byKind].map(([kind, { length }]) => [kind, length])), costs };
  } finally {
    await forum.dispose();
  }
}
