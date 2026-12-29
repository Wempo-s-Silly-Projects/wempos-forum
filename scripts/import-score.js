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

// Scores the old-forum import against backups somebody else built, each
// with an answer key (<backup>.key.json). It runs the whole road: the
// owner's upload, the cron job, the database, then every old link.
//
//   node scripts/import-score.js <folder with backups and keys> [name filter] [--vouch]
//
// A backup with an add-on the readers don't know stops and asks, so it shows
// as ASKS. --vouch answers "it hid nothing", like an owner would who is sure.
//
// Counts and old ids only. It never prints post text.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { runUpload } from "../public/js/import-readers/upload-run.js";
import { all, call, fileOf, importWorld, tick } from "../tests/helpers/import.js";

const DAY_MS = 86_400_000;
const START = Date.UTC(2026, 11, 26, 12, 0, 0);
const MAX_TICKS = 5000;
const SHOWN = 8;
const PASS_SHARE = 0.999;

async function importBackup(key, bytes, harmlessAddons) {
  const { env, io, job } = await importWorld();
  await runUpload(fileOf(bytes), {
    source: key.source, communityName: "Held out", oldSiteUrl: key.oldSite, consent: { ownerOfForum: true, membersTold: true }, harmlessAddons, sampleMatches: harmlessAddons.length > 0,
  }, io);
  await io.json("/api/admin/import/go", {});
  // A tick a minute on the real site; here each one is a tenth of a day, so
  // the daily write budget is met and refilled like it would be.
  for (let ticks = 0; ticks < MAX_TICKS; ticks += 1) {
    await tick(env, undefined, { nowMs: START + ticks * (DAY_MS / 10) });
    const { status, last_error: error } = job();
    if (status === "done") return env;
    if (status === "failed") throw new Error(`the import failed: ${error}`);
  }
  throw new Error("the import never finished");
}

const show = (label, bad) =>
  bad.length === 0 ? "" : `    ${label}: ${bad.length} (${bad.slice(0, SHOWN).join("; ")}${bad.length > SHOWN ? "; ..." : ""})\n`;

async function score(folder, keyFile) {
  const key = JSON.parse(readFileSync(join(folder, keyFile), "utf8"));
  const bytes = readFileSync(join(folder, basename(key.file)));
  let asked = "";
  const env = await importBackup(key, bytes, []).catch((error) => {
    if (!(error instanceof UnknownAddonsError)) throw error;
    asked = error.addons.map(({ name }) => name || "(no list in the backup)").join(", ");
    return vouch ? importBackup(key, bytes, error.addons.map(({ id }) => id)) : null;
  });
  if (!env) {
    process.stdout.write(`ASKS ${key.source} ${key.file}: nothing came over, the owner has to answer about: ${asked}\n`);
    return true;
  }
  const rows = all(env, "SELECT p.id, COALESCE(ip.root_post_id, p.id) AS root, p.body, u.username, p.created_at AS createdAt " +
      "FROM posts p JOIN users u ON u.id = p.author_id LEFT JOIN import_posts ip ON ip.post_id = p.id");
  const byMarker = new Map();
  for (const row of rows) {
    for (const word of new Set(row.body.match(/mk[a-z0-9]+/g) ?? [])) byMarker.set(word, [...(byMarker.get(word) ?? []), row]);
  }
  const missingRows = all(env, "SELECT source_id, detail FROM import_missing");
  const listedIds = new Set(missingRows.map((row) => row.source_id));
  // Private messages are one line with their number, not a line each.
  const messages = key.posts.filter((post) => post.id.startsWith("pm:"));
  if (missingRows.some((row) => row.source_id === "pm:*" && row.detail === `private messages: ${messages.length}`)) {
    for (const post of messages) listedIds.add(post.id);
  }
  const lost = [], listed = [], twice = [], leaked = [], unlisted = [], wrongTime = [], wrongTopic = [];
  const rootOf = new Map();
  const known = new Map();
  for (const post of key.posts) {
    // A quote may repeat a marker, so the post's own row is the one at its time.
    const hits = byMarker.get(post.marker) ?? [];
    const own = hits.find((row) => row.createdAt === post.createdAt) ?? hits[0];
    if (!post.public) {
      if (own) leaked.push(`${post.id} ${post.why ?? ""}`);
      else if (!listedIds.has(post.id)) unlisted.push(`${post.id} ${post.why ?? ""}`);
      continue;
    }
    if (!own) { (listedIds.has(post.id) ? listed : lost).push(post.id); continue; }
    if (hits.filter((row) => row.createdAt === post.createdAt).length > 1) twice.push(post.id);
    if (own.createdAt !== post.createdAt) wrongTime.push(post.id);
    known.set(post.id, own);
    if (post.firstInTopic) rootOf.set(post.topicId, own.id);
  }
  // Words inside a public post that the old site never showed a guest.
  const shown = (key.notes?.hiddenText ?? []).filter((part) => byMarker.has(part.marker)).map((part) => `${part.postId} ${part.why}`);
  const publicPosts = key.posts.filter((post) => post.public);
  for (const post of publicPosts) {
    const own = known.get(post.id);
    const root = rootOf.get(post.topicId);
    if (own && root !== undefined && own.root !== root) wrongTopic.push(post.id);
  }
  const badLinks = [], topicOnly = [];
  let links = 0;
  for (const link of key.oldLinks) {
    const root = rootOf.get(link.topicId);
    if (root === undefined) continue;
    links += 1;
    const res = await call(env, link.path);
    const to = /^\/posts\/(\d+)(?:#reply-(\d+))?$/.exec(res.headers.get("Location") ?? "");
    // What's after # stays in the browser, so then the topic is as near as
    // anyone can get, unless the address names the post before it too.
    const [sent = "", fragment] = link.path.split("#");
    const named = link.postId !== undefined && (fragment === undefined || new RegExp("(^|\\D)" + link.postId + "(\\D|$)").test(sent.replaceAll(/\.\d+|%[0-9a-f]{2}/gi, "")));
    const reply = named && link.postId ? known.get(link.postId)?.id : undefined;
    // An address the old forum kept in its own list only names the topic here.
    if (Number(to?.[1]) === root && !to?.[2] && reply !== undefined && reply !== root && /permalinks table/.test(link.note ?? "")) topicOnly.push(link.path);
    else if (Number(to?.[1]) !== root || (reply !== undefined && Number(to?.[2] ?? to?.[1]) !== reply)) badLinks.push(`${link.path} -> ${res.headers.get("Location") ?? res.status}`);
  }
  const kept = publicPosts.length - lost.length - listed.length;
  const ok = kept >= publicPosts.length * PASS_SHARE && lost.length + leaked.length + shown.length + unlisted.length + twice.length + wrongTopic.length + wrongTime.length + badLinks.length === 0;
  if (asked) process.stdout.write(`(vouched for: ${asked})\n`);
  process.stdout.write(`${ok ? "PASS" : "FAIL"} ${key.source} ${key.file}: ${kept} of ${publicPosts.length} public posts kept, ${links - badLinks.length} of ${links} old links right, ${key.posts.length - publicPosts.length} private\n` +
    show("LOST, not listed", lost) + show("listed as missing", listed) + show("LEAKED private", leaked) + show("HIDDEN TEXT shown", shown) + show("private, not listed", unlisted) +
    show("twice", twice) + show("wrong topic", wrongTopic) + show("wrong time", wrongTime) + show("wrong old link", badLinks) + show("opens the topic, not the exact reply", topicOnly));
  return ok;
}

const args = process.argv.slice(2);
const vouch = args.includes("--vouch");
const [folder, filter = ""] = args.filter((arg) => arg !== "--vouch");
if (!folder) {
  process.stderr.write("usage: node scripts/import-score.js <folder> [name filter]\n");
  process.exitCode = 2;
} else {
  let failed = 0;
  for (const name of readdirSync(folder).filter((entry) => entry.endsWith(".key.json") && entry.includes(filter)).sort()) {
    const ok = await score(folder, name).catch((error) => {
      process.stdout.write(`FAIL ${name}: ${error instanceof Error ? error.message + (error.cause instanceof Error ? " / " + error.cause.message : "") : "unknown"}\n`);
      return false;
    });
    if (!ok) failed += 1;
  }
  process.exitCode = failed > 0 ? 1 : 0;
}
