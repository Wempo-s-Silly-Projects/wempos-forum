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
// owner's upload, the packs in the database, then every old link, and members
// signing in with their old password.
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
import { runPackedUpload } from "../public/js/import-readers/upload-run.js";
import { readPackedText } from "../public/js/shared/packed-rows.js";
import { openPack } from "../public/js/shared/thread-pack.js";
import { all, answer, call, fileOf, importWorld, session } from "../tests/helpers/import.js";

const SHOWN = 8;
const MEMBERS_TRIED = 60;
const PASS_SHARE = 0.999;

async function importBackup(key, bytes, harmlessAddons) {
  const { env, io } = await importWorld();
  const started = performance.now();
  await runPackedUpload(fileOf(bytes), {
    source: key.source, communityName: "Held out", oldSiteUrl: key.oldSite, consent: { ownerOfForum: true, membersTold: true }, harmlessAddons, sampleMatches: harmlessAddons.length > 0,
  }, io);
  return { env, seconds: (performance.now() - started) / 1000 };
}

const packed = (env, table) => all(env, `SELECT hex(data) AS data FROM ${table}`);

/** Every post as it is kept now: in a pack, or an ordinary row once it woke up. */
async function postsOf(env) {
  const posts = new Map();
  for (const { data } of packed(env, "packed_threads")) {
    const pack = await openPack(Buffer.from(data, "hex"));
    for (const [first] of pack.parts) {
      const part = pack.part(first);
      for (const { id, body, authorId, createdAt } of part.posts) posts.set(id, { id, root: part.root, body, username: part.names[authorId], createdAt });
    }
  }
  const awake = all(env, "SELECT p.id, p.body, u.username, p.created_at AS createdAt FROM posts p JOIN users u ON u.id = p.author_id");
  for (const row of awake) posts.set(row.id, { ...posts.get(row.id), ...row });
  return [...posts.values()];
}

async function missingOf(env) {
  const texts = await Promise.all(packed(env, "packed_missing").map(({ data }) => readPackedText(data)));
  return texts.flatMap((text) => text.split("\n").map((line) => JSON.parse(line)));
}

async function signsIn(env, { name, password }) {
  const as = await session(env);
  let body = { username: name, password };
  for (;;) {
    const res = await call(env, "/api/auth/login", { method: "POST", as, body });
    const { keepGoing } = res.ok ? await answer(res) : {};
    if (!keepGoing) return res.ok;
    body = { ...body, keepGoing };
  }
}

/** { tried, wrong }: some of the members, spread over the whole list, on their first try. */
async function tryMembers(env, members = []) {
  const able = members.filter(({ password }) => password).map((member) => ({ ...member, name: member.login ?? member.name }));
  const step = Math.max(1, able.length / MEMBERS_TRIED);
  const tried = Array.from({ length: Math.min(able.length, MEMBERS_TRIED) }, (_, index) => able[Math.floor(index * step)]);
  const wrong = [];
  for (const member of tried) if (await signsIn(env, member) !== (member.canSignIn !== false)) wrong.push(`${member.id} ${member.scheme ?? ""}`);
  return { tried: tried.length, wrong };
}

/** Letters and digits only: how something looks (bold, a link, an escaped star) isn't what it says. */
const letters = (text) => text.normalize("NFC").replaceAll(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const says = (body, words) => letters(body).includes(letters(words)) || body.replaceAll("\\", "").includes(words);

const show = (label, bad) =>
  bad.length === 0 ? "" : `    ${label}: ${bad.length} (${bad.slice(0, SHOWN).join("; ")}${bad.length > SHOWN ? "; ..." : ""})\n`;

async function score(folder, keyFile) {
  const key = JSON.parse(readFileSync(join(folder, keyFile), "utf8"));
  // Some keys say it in milliseconds. The forum keeps seconds.
  key.posts = key.posts.map((post) => (post.createdAt > 1e11 ? { ...post, createdAt: Math.floor(post.createdAt / 1000) } : post));
  const bytes = readFileSync(join(folder, basename(key.file)));
  let asked = "";
  const { env, seconds } = await importBackup(key, bytes, []).catch((error) => {
    if (!(error instanceof UnknownAddonsError)) throw error;
    asked = error.addons.map(({ name }) => name || "(no list in the backup)").join(", ");
    return vouch ? importBackup(key, bytes, error.addons.map(({ id }) => id)) : {};
  });
  if (!env) {
    process.stdout.write(`ASKS ${key.source} ${key.file}: nothing came over, the owner has to answer about: ${asked}\n`);
    return true;
  }
  const rows = await postsOf(env);
  const byMarker = new Map();
  for (const row of rows) {
    for (const word of new Set(row.body.match(/mk[a-z0-9]+/g) ?? [])) byMarker.set(word, [...(byMarker.get(word) ?? []), row]);
  }
  const missingRows = await missingOf(env);
  // A discussion's own text has no number among Vanilla's comments: "d-12" here, "discussion:12" in the key.
  const listedIds = new Set(missingRows.map(({ sourceId }) => sourceId.replace(/^d-/, "discussion:")));
  // Private messages are one line with their number, not a line each. The old
  // program sends some itself (Discourse's welcome), which no key knows.
  const messages = key.posts.filter((post) => post.id.startsWith("pm:"));
  if (missingRows.some((row) => row.sourceId === "pm:*" && Number(/^private messages: (\d+)$/.exec(row.detail)?.[1]) >= messages.length)) {
    for (const post of messages) listedIds.add(post.id);
  }
  const garbled = [], lost = [], listed = [], twice = [], leaked = [], unlisted = [], wrongTime = [], wrongTopic = [];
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
    if (!(post.mustContain ?? []).every((words) => says(own.body, words))) garbled.push(post.id);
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
  const opened = [];
  let links = 0, skipped = 0;
  for (const link of key.oldLinks) {
    const root = rootOf.get(link.topicId);
    const mustNotOpen = /must not open/.test(link.note ?? "");
    if (root === undefined && !mustNotOpen) { skipped += 1; continue; }
    const res = await call(env, link.path);
    if (mustNotOpen) {
      if (/^\/posts\/\d/.test(res.headers.get("Location") ?? "")) opened.push(`${link.path} -> ${res.headers.get("Location")}`);
      continue;
    }
    links += 1;
    const to = /^\/posts\/(\d+)(?:#reply-(\d+))?$/.exec(res.headers.get("Location") ?? "");
    // What's after # stays in the browser, so then the topic is as near as
    // anyone can get, unless the address names the post before it too.
    const [sent = "", fragment] = link.path.split("#");
    const named = link.postId !== undefined && (fragment === undefined || new RegExp("(^|\\D)" + link.postId + "(\\D|$)").test(sent.replace(/\/topic\/\d+/, "").replaceAll(/\.\d+|%[0-9a-f]{2}/gi, "")));
    const reply = named && link.postId ? known.get(link.postId)?.id : undefined;
    // An address the old forum kept in its own list only names the topic here.
    if (Number(to?.[1]) === root && !to?.[2] && reply !== undefined && reply !== root && /permalinks table/.test(link.note ?? "")) topicOnly.push(link.path);
    else if (Number(to?.[1]) !== root || (reply !== undefined && Number(to?.[2] ?? to?.[1]) !== reply)) badLinks.push(`${link.path} -> ${res.headers.get("Location") ?? res.status}`);
  }
  const members = await tryMembers(env, key.members);
  const kept = publicPosts.length - lost.length - listed.length;
  const ok = kept >= publicPosts.length * PASS_SHARE && lost.length + leaked.length + shown.length + unlisted.length + twice.length + wrongTopic.length + wrongTime.length + badLinks.length + opened.length + garbled.length + members.wrong.length === 0;
  if (asked) process.stdout.write(`(vouched for: ${asked})\n`);
  process.stdout.write(`${ok ? "PASS" : "FAIL"} ${key.source} ${key.file}: ${kept} of ${publicPosts.length} public posts kept, ${links - badLinks.length} of ${links} old links right, ${members.tried - members.wrong.length} of ${members.tried} members signed in as they should, open in ${seconds.toFixed(1)} s, ${key.posts.length - publicPosts.length} private${key.madeByRealSoftware === false ? ", written by a script" : ""}\n` +
    show("LOST, not listed", lost) + show("listed as missing", listed) + show("LEAKED private", leaked) + show("HIDDEN TEXT shown", shown) + show("private, not listed", unlisted) +
    show("twice", twice) + show("wrong topic", wrongTopic) + show("wrong time", wrongTime) + show("words missing or changed", garbled) + show("a private topic's link opens", opened) + (skipped ? `    links to a topic that isn't here: ${skipped}\n` : "") + show("wrong old link", badLinks) + show("wrong at signing in", members.wrong) + show("opens the topic, not the exact reply", topicOnly));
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
