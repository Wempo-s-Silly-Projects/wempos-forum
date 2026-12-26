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

// Builds a made-up forum in a SQLite file for the cost harness
// (scripts/cost/measure.ts). Deterministic: the same --seed gives the same
// forum, byte for byte, so two code versions can be compared on equal data.
// This is the BUILDERS' forum: it exists to find bugs and measure rows read,
// never as a score to reach. The examiner builds its own, different forum.
//
// Usage: node scripts/cost/seed-forum.ts <out.sqlite> [--scale ci|prod]
//        [--threads N] [--replies N] [--users N] [--seed N] [--long N]
// With no --scale: the original builders' forum (300 users, 1,500 threads,
// 12,000 replies), unchanged so older harness numbers stay comparable.
// --scale ci: the small forum the route budget test runs on (tests/
// route-budget.test.ts). --scale prod: production-shaped, ~13,900 members
// and 100,000 posts with a few very long threads (scripts/cost/route-budget.ts).
// Both scales also turn every module on (but top-menu) so every route runs
// its real code, and add notifications, bookmarks and open reports.
// --long N adds one more thread with N level-1 replies (plus sub-replies,
// hidden and banned/blocked authors, reactions and a poll) for the thread-
// view probes; its id goes in .viewers.json as "long". It uses its own random
// stream and runs last, so the rest of the forum is the same with or without.
// Writes <out.sqlite> and <out.sqlite>.viewers.json (session cookies for the
// five viewer kinds: guest, member, blocker, admin, owner).
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { loadSchema } from "../../tests/helpers/d1.ts";
import { forgeSession } from "../../tests/helpers/seed.ts";

const DAY = 86400;
const BOARDS = ["general", "general", "general", "general", "general", "general", "help", "game-dev", "showcase", "suggestions"];

function arg(name: string, fallback: number): number {
  const at = process.argv.indexOf("--" + name);
  return at > 0 ? Number(process.argv[at + 1]) : fallback;
}

// mulberry32: small, seedable, good enough for made-up data.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ("hello game forum post reply idea build level map texture bug fix help question " +
  "music art share update thanks cool nice wow lol test release beta patch server code").split(" ");

function sentence(rand: () => number, words: number): string {
  const out: string[] = [];
  for (let i = 0; i < words; i += 1) out.push(WORDS[Math.floor(rand() * WORDS.length)] ?? "x");
  return out.join(" ");
}

// One long thread: `replies` level-1 replies, a third of them with a few
// sub-replies, 3% hidden, and authors drawn from everyone (so banned members
// and the blocker's block list show up). A poll and some votes ride the root.
function seedLongThread(sqlite: ReturnType<typeof loadSchema>["sqlite"], userIds: readonly number[], replies: number, seed: number, nowSec: number): number {
  const rand = rng(seed + 7919);
  const who = () => userIds[Math.floor(rand() * Math.min(userIds.length, 60))] as number;
  const insPost = sqlite.prepare(
    "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, ?, ?, ?, ?, ?)");
  let at = nowSec - 3 * DAY;
  const root = Number(insPost.run(userIds[16] ?? userIds[0] ?? 1, null, "the long thread " + sentence(rand, 30), "public", at, at, "general").lastInsertRowid);
  const insReact = sqlite.prepare("INSERT OR IGNORE INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < replies; i += 1) {
    at += 1 + Math.floor(rand() * 1500);
    const vis = rand() < 0.03 ? "hidden" : "public";
    const l1 = Number(insPost.run(who(), root, sentence(rand, 4 + Math.floor(rand() * 30)), vis, at, at, "general").lastInsertRowid);
    if (rand() < 0.35) {
      const subs = 1 + Math.floor(rand() * 4);
      for (let j = 0; j < subs; j += 1) {
        at += 1 + Math.floor(rand() * 300);
        insPost.run(who(), l1, sentence(rand, 4 + Math.floor(rand() * 20)), rand() < 0.03 ? "hidden" : "public", at, at, "general");
      }
    }
    for (let k = Math.floor(rand() * 4); k > 0; k -= 1) insReact.run(l1, who(), rand() < 0.85 ? "like" : "dislike", at);
  }
  sqlite.prepare("UPDATE posts SET last_activity_at = ? WHERE id = ?").run(Math.min(at, nowSec - 60), root);
  const poll = Number(sqlite.prepare("INSERT INTO polls (post_id, question, created_at) VALUES (?, 'which one?', ?)").run(root, nowSec - 3 * DAY).lastInsertRowid);
  const options = ["this", "that", "both"].map((label, position) =>
    Number(sqlite.prepare("INSERT INTO poll_options (poll_id, label, position) VALUES (?, ?, ?)").run(poll, label, position).lastInsertRowid));
  const insVote = sqlite.prepare("INSERT OR IGNORE INTO poll_votes (poll_id, user_id, option_id, voted_at) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 40; i += 1) insVote.run(poll, who(), options[Math.floor(rand() * options.length)] ?? 0, nowSec - DAY);
  return root;
}

export interface SeedOptions {
  threads: number; replies: number; users: number; seed: number;
  // Reply counts of extra very long threads (on top of `replies`).
  longThreads?: readonly number[];
  // One thread with this many level-1 replies, from its own random stream.
  long?: number;
  // Module switches, notifications, bookmarks, reports (the scale presets).
  extras?: boolean;
}

export const SCALES: Readonly<Record<string, SeedOptions>> = Object.freeze({
  ci: { users: 400, threads: 600, replies: 4500, longThreads: [400, 150], seed: 1, extras: true },
  // 9,000 + 83,500 + 7,500 = 100,000 posts.
  prod: { users: 13900, threads: 9000, replies: 83500, longThreads: [4000, 2000, 1000, 500], seed: 1, extras: true },
});

// Every module on but top-menu (which changes what the home page boots).
const MODULES_KEPT_OFF = new Set(["top-menu"]);

export async function moduleIds(): Promise<string[]> {
  const { MODULES } = await import("../../api/core/modules.ts");
  return MODULES.map((module) => module.id).filter((id) => !MODULES_KEPT_OFF.has(id));
}

export function seedForum(out: string, opts: SeedOptions, modules: readonly string[] = []) {
  for (const suffix of ["", "-wal", "-shm"]) if (existsSync(out + suffix)) rmSync(out + suffix);
  const { sqlite } = loadSchema(out);
  const rand = rng(opts.seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T;
  // A fixed "now" keeps the data stable; created times sit in the past 180 days.
  const nowSec = Math.floor(Date.now() / 1000);
  const start = nowSec - 180 * DAY;
  sqlite.exec("BEGIN");
  const insUser = sqlite.prepare(
    "INSERT INTO users (username, username_key, password_salt, password_hash, role, created_at, bio) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const insFacts = sqlite.prepare(
    "INSERT OR REPLACE INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', '18+', ?)");
  const userIds: number[] = [];
  const roles = (i: number) => (i === 0 ? "admin" : i < 4 ? "moderator" : "member");
  for (let i = 0; i < opts.users; i += 1) {
    const name = i === 0 ? "owner" : i === 1 ? "admin1" : i === 4 ? "member1" : i === 5 ? "blocker" : "user" + i;
    const info = insUser.run(name, name.toLowerCase(), "0".repeat(32), "0".repeat(64), roles(i),
      start - Math.floor(rand() * 400 * DAY) + (i > opts.users - 6 ? 176 * DAY : 0), sentence(rand, 8));
    const id = Number(info.lastInsertRowid);
    insFacts.run(id, nowSec);
    userIds.push(id);
  }
  // Activity is skewed: a few members write most posts.
  const author = () => userIds[Math.min(userIds.length - 1, Math.floor(Math.pow(rand(), 2.2) * userIds.length))] as number;
  const insPost = sqlite.prepare(
    "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const roots: { id: number; at: number; last: number; l1: number[] }[] = [];
  for (let i = 0; i < opts.threads; i += 1) {
    const at = start + Math.floor((i / opts.threads) * 178 * DAY + rand() * DAY);
    const vis = rand() < 0.03 ? "hidden" : "public";
    const info = insPost.run(author(), null, sentence(rand, 12 + Math.floor(rand() * 60)), vis, at, at, pick(BOARDS));
    roots.push({ id: Number(info.lastInsertRowid), at, last: at, l1: [] });
  }
  for (let i = 0; i < opts.replies; i += 1) {
    // Newer and popular threads get more replies.
    const root = roots[Math.min(roots.length - 1, Math.floor(Math.pow(rand(), 0.6) * roots.length))] as (typeof roots)[number];
    const at = Math.min(nowSec - 60, root.last + Math.floor(rand() * 2 * DAY) + 1);
    const vis = rand() < 0.02 ? "hidden" : "public";
    const nested = root.l1.length > 0 && rand() < 0.3;
    const parent = nested ? pick(root.l1) : root.id;
    const info = insPost.run(author(), parent, sentence(rand, 4 + Math.floor(rand() * 30)), vis, at, at, "general");
    if (!nested) root.l1.push(Number(info.lastInsertRowid));
    if (vis === "public") root.last = Math.max(root.last, at);
  }
  // Very long threads: spread over old, middle and recent roots.
  const longRoots: number[] = [];
  (opts.longThreads ?? []).forEach((size, n) => {
    const root = roots[Math.max(0, roots.length - 1 - Math.floor((n * roots.length) / 5) - 7)] as (typeof roots)[number];
    longRoots.push(root.id);
    for (let i = 0; i < size; i += 1) {
      const at = Math.min(nowSec - 60, root.last + Math.floor(rand() * 600) + 1);
      const vis = rand() < 0.02 ? "hidden" : "public";
      const nested = root.l1.length > 0 && rand() < 0.3;
      const info = insPost.run(author(), nested ? pick(root.l1) : root.id, sentence(rand, 4 + Math.floor(rand() * 30)), vis, at, at, "general");
      if (!nested) root.l1.push(Number(info.lastInsertRowid));
      if (vis === "public") root.last = Math.max(root.last, at);
    }
  });
  const bump = sqlite.prepare("UPDATE posts SET last_activity_at = ? WHERE id = ?");
  for (const root of roots) bump.run(root.last, root.id);
  // Pins: two global, one old.
  const pin = sqlite.prepare("UPDATE posts SET pinned_at = ? WHERE id = ?");
  pin.run(nowSec - 5 * DAY, roots[10]?.id ?? 1);
  pin.run(nowSec - 2 * DAY, roots[Math.floor(roots.length / 2)]?.id ?? 2);
  pin.run(nowSec - 1 * DAY, roots[roots.length - 3]?.id ?? 3);
  // Reactions: skewed to popular posts.
  const insReact = sqlite.prepare("INSERT OR IGNORE INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, ?, ?)");
  const maxPost = opts.threads + opts.replies + (opts.longThreads ?? []).reduce((sum, n) => sum + n, 0);
  for (let i = 0; i < Math.floor(maxPost * 1.5); i += 1) {
    const postId = 1 + Math.floor(Math.pow(rand(), 0.5) * maxPost);
    insReact.run(Math.min(postId, maxPost), author(), rand() < 0.85 ? "like" : "dislike", nowSec - Math.floor(rand() * 100 * DAY));
  }
  // Bans: three active (one temporary), one expired, one revoked; pick active posters.
  const uid = (i: number): number => {
    const id = userIds[i];
    if (id === undefined) throw new Error("no user at index " + i);
    return id;
  };
  const insBan = sqlite.prepare("INSERT INTO bans (user_id, reason, created_at, expires_at, revoked_at) VALUES (?, 'made-up', ?, ?, ?)");
  insBan.run(uid(8), nowSec - 10 * DAY, null, null);
  insBan.run(uid(12), nowSec - 3 * DAY, nowSec + 7 * DAY, null);
  insBan.run(uid(20), nowSec - 3 * DAY, null, null);
  insBan.run(uid(9), nowSec - 30 * DAY, nowSec - 20 * DAY, null);
  insBan.run(uid(10), nowSec - 30 * DAY, null, nowSec - 25 * DAY);
  // Blocks: "blocker" (index 5) blocks some busy members; two members block them back.
  const insBlock = sqlite.prepare("INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)");
  for (const i of [6, 7, 11, 15, 30]) insBlock.run(uid(5), uid(i), nowSec - DAY);
  for (const i of [13, 40]) insBlock.run(uid(i), uid(5), nowSec - DAY);
  for (let i = 0; i < 40; i += 1) insBlock.run(author(), author(), nowSec - DAY);
  // Presence: a handful online.
  const insPresence = sqlite.prepare("INSERT OR REPLACE INTO presence (user_id, last_seen, invisible) VALUES (?, ?, ?)");
  for (let i = 0; i < 25; i += 1) insPresence.run(author(), nowSec - Math.floor(rand() * 600), rand() < 0.1 ? 1 : 0);
  const long = opts.long ? seedLongThread(sqlite, userIds, opts.long, opts.seed, nowSec) : null;
  if (opts.extras) seedExtras(sqlite, { rand, userIds, maxPost, nowSec, modules });
  sqlite.exec("COMMIT");
  const viewers = {
    guest: null,
    member: forgeSession(sqlite, userIds[4] as number).cookie,
    blocker: forgeSession(sqlite, userIds[5] as number).cookie,
    admin: forgeSession(sqlite, userIds[1] as number).cookie,
    owner: forgeSession(sqlite, userIds[0] as number).cookie,
  };
  sqlite.exec("PRAGMA journal_mode = DELETE");
  sqlite.close();
  writeFileSync(out + ".viewers.json", JSON.stringify({ viewers, roots: roots.map((r) => r.id), ...(longRoots.length ? { longRoots } : {}), ...(long ? { long } : {}) }, null, 1));
  return { viewers };
}

// Notifications, bookmarks and reports for the viewers, plus module switches.
function seedExtras(sqlite: ReturnType<typeof loadSchema>["sqlite"], ctx: {
  rand: () => number; userIds: number[]; maxPost: number; nowSec: number; modules: readonly string[];
}) {
  const { rand, userIds, maxPost, nowSec } = ctx;
  const post = () => 1 + Math.floor(rand() * maxPost);
  const insModule = sqlite.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES (?, 1, ?, NULL)");
  for (const id of ctx.modules) insModule.run(id, nowSec - DAY);
  const insNote = sqlite.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, read_at) VALUES (?, ?, ?, ?, ?)");
  const insMark = sqlite.prepare("INSERT OR IGNORE INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)");
  for (const index of [0, 1, 4, 5]) {
    const userId = userIds[index] as number;
    for (let i = 0; i < 150; i += 1) {
      const at = nowSec - Math.floor(rand() * 60 * DAY);
      insNote.run(userId, post(), post(), at, rand() < 0.7 ? at + 60 : null);
    }
    for (let i = 0; i < 60; i += 1) insMark.run(userId, post(), nowSec - Math.floor(rand() * 90 * DAY));
  }
  const insReport = sqlite.prepare("INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (?, ?, 'made-up', ?, ?)");
  for (let i = 0; i < 40; i += 1) {
    insReport.run(post(), userIds[10 + (i % 50)] as number, i % 3 === 0 ? "dismissed" : "open", nowSec - Math.floor(rand() * 20 * DAY));
  }
}

function scaleArg(): string | null {
  const at = process.argv.indexOf("--scale");
  return at > 0 ? (process.argv[at + 1] ?? null) : null;
}

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) throw new Error("usage: node scripts/cost/seed-forum.ts <out.sqlite> [--scale ci|prod] [--threads N] [--replies N] [--users N] [--seed N] [--long N]");
  const scale = scaleArg();
  if (scale !== null && !SCALES[scale]) throw new Error("--scale must be one of: " + Object.keys(SCALES).join(", "));
  const preset = scale === null ? null : SCALES[scale] as SeedOptions;
  const base = preset ?? { threads: 1500, replies: 12000, users: 300, seed: 1 };
  seedForum(out, {
    ...base, threads: arg("threads", base.threads), replies: arg("replies", base.replies),
    users: arg("users", base.users), seed: arg("seed", base.seed), long: arg("long", 0),
  }, preset?.extras ? await moduleIds() : []);
  console.error("seeded " + out);
}
