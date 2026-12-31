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

// How much of a forum comes back from its saved pages, compared post by post
// with its database:
//
//   node scripts/rescue-score.js <folder with truth.json> [member] [--show 5]
//
// It reads guest.warc.gz (with "member": member.warc.gz too, saved by a
// signed-in member) and compares with truth.json. Exit 1 when anything
// private came through. Built for tests; the truth is always a made-up forum.
import { existsSync, openAsBlob, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { coverage, decide, rescuedBatches, surveyPages } from "../public/js/import-readers/pages/assemble.js";
import { openSaved } from "../public/js/import-readers/pages/sources.js";

// An address is taken out on purpose, so it counts on neither side.
const noEmail = (text) => (text ?? "").replace(/\S+@\S+\.\w+/g, " ").replaceAll("[email removed]", " ");
const wordsOf = (text) => noEmail(text).normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const withoutQuotes = (body) => body.split("\n").filter((line) => !line.startsWith(">")).join("\n");
/** Share of the words of `want` that `got` has too. */
function share(want, got) {
  if (want.length === 0) return 1;
  const left = new Map();
  for (const word of got) left.set(word, (left.get(word) ?? 0) + 1);
  let hits = 0;
  for (const word of want) {
    const n = left.get(word) ?? 0;
    if (n > 0) { hits += 1; left.set(word, n - 1); }
  }
  return hits / want.length;
}

async function filesOf(paths) {
  return Promise.all(paths.map(async (path) => {
    const blob = await openAsBlob(path);
    return { name: path.split("/").at(-1), size: statSync(path).size, lastModified: statSync(path).mtimeMs, stream: () => blob.stream() };
  }));
}

/** What the owner of the forum would answer: which boards were open to visitors, and the time zone. */
export function ownersAnswers(truth) {
  const zone = String(truth.guestZone ?? "");
  const n = Number(zone);
  const minutes = Math.abs(n) <= 15 ? n * 60 : n; // phpBB counts hours, the others minutes
  const isOpen = new Map(truth.boards.map((board) => [String(board.id), board.public === true]));
  return (found) => ({
    openBoards: found.ask.map(({ id }) => id).filter((id) => isOpen.get(id)), closedBoards: found.ask.map(({ id }) => id).filter((id) => !isOpen.get(id)),
    ...(zone.includes("/") || zone === "UTC" ? { zone: { name: zone } } : zone !== "" && Number.isFinite(n) ? { zone: { minutes } } : {}),
  });
}

export async function rescue(paths, options = {}, answer = null) {
  const files = await filesOf(paths);
  const open = () => openSaved(files);
  const all = await surveyPages(open, options);
  if (answer) decide(all, answer(coverage(all)));
  const got = { posts: [], members: [], places: [], missing: [] };
  for await (const batch of rescuedBatches(open, all, options)) for (const kind of Object.keys(got)) got[kind].push(...batch[kind]);
  return { all, got, summary: coverage(all) };
}

/** Secrets a signed-out visitor could read all along: a public post quotes one. */
export async function shownToVisitors(path, secrets) {
  const shown = new Set();
  const lower = secrets.map((secret) => [secret, secret.toLowerCase()]);
  for await (const { html } of openSaved(await filesOf([path]))) {
    const text = html.toLowerCase();
    for (const [secret, small] of lower) if (text.includes(small)) shown.add(secret);
  }
  return shown;
}

export function score(truth, { got }, savedIds = null) {
  const want = truth.posts.filter((post) => post.public && (!savedIds || savedIds.has(String(post.id))));
  const byId = new Map(got.posts.map((post) => [post.sourceId, post]));
  const nameOf = new Map(got.members.map((member) => [member.sourceId, member.displayName]));
  const boards = new Map(truth.boards.map((board) => [String(board.id), board]));
  const sum = { want: want.length, found: 0, author: 0, time: 0, topic: 0, board: 0, text: 0, order: 0 };
  const wrong = [];
  const topics = new Map();
  for (const post of want) {
    const mine = byId.get(String(post.id));
    if (!mine) { wrong.push(["lost", post.id]); continue; }
    sum.found += 1;
    const check = (what, ok, ...more) => { if (ok) sum[what] += 1; else wrong.push([what, post.id, ...more]); };
    check("author", !(post.author ?? "").trim() || nameOf.get(mine.authorId) === post.author.replace(/\s+/g, " ").trim(), nameOf.get(mine.authorId), post.author);
    check("time", Math.floor(mine.createdAt / 60) === Math.floor(post.at / 60), mine.createdAt - post.at);
    check("topic", topicOf(mine, got) === String(post.topicId), topicOf(mine, got), post.topicId);
    check("board", mine.placeId === String(post.boardId) && boards.has(mine.placeId), mine.placeId, post.boardId);
    const isShare = share(wordsOf(post.words), wordsOf(withoutQuotes(mine.body)));
    check("text", isShare >= 0.98, isShare.toFixed(2), post.words?.slice(0, 200), mine.body.slice(0, 300));
    const row = topics.get(String(post.topicId)) ?? [];
    row.push({ at: post.at, id: Number(post.id), mine: mine.createdAt });
    topics.set(String(post.topicId), row);
  }
  for (const row of topics.values()) {
    row.sort((a, b) => a.at - b.at || a.id - b.id);
    row.forEach((post, i) => { if (i === 0 || row[i - 1].mine <= post.mine) sum.order += 1; else wrong.push(["order", post.id]); });
  }
  const publicIds = new Set(truth.posts.filter((post) => post.public).map((post) => String(post.id)));
  const extra = got.posts.filter((post) => !publicIds.has(post.sourceId)).map((post) => post.sourceId);
  const everything = JSON.stringify(got).toLowerCase();
  const leaks = truth.secrets.filter((secret) => everything.includes(JSON.stringify(secret).slice(1, -1).toLowerCase()));
  return { ...sum, extra, leaks, wrong };
}

let heads = null;
function topicOf(post, got) {
  if (heads?.got !== got) heads = { got, map: new Map(got.posts.filter((one) => one.topicId === null).map((one) => [one.sourceId, one.sourceTopicId])) };
  return heads.map.get(post.topicId ?? post.sourceId);
}

if (import.meta.main ?? process.argv[1]?.endsWith("rescue-score.js")) {
  const [folder, ...rest] = process.argv.slice(2);
  const show = Number(rest[rest.indexOf("--show") + 1] || 0) || 0;
  const truth = JSON.parse(readFileSync(join(folder, "truth.json"), "utf8"));
  const names = ["guest.warc.gz", "guest.zip", ...(rest.includes("member") ? ["member.warc.gz"] : [])];
  const paths = names.map((name) => join(folder, name)).filter((path) => existsSync(path));
  const saved = join(folder, "pages.json");
  const savedIds = existsSync(saved) ? new Set([].concat(JSON.parse(readFileSync(saved, "utf8")).saved ?? JSON.parse(readFileSync(saved, "utf8"))).map(String)) : null;
  const start = performance.now();
  const result = await rescue(paths, {}, rest.includes("owner") ? ownersAnswers(truth) : null);
  const { wrong, leaks: out, extra, ...sum } = score(truth, result, savedIds);
  const shown = out.length > 0 ? await shownToVisitors(paths[0], out) : new Set();
  const leaks = out.filter((secret) => !shown.has(secret) || secret.includes("@"));
  const pct = (n, of) => `${n}/${of}`;
  console.log(`${folder}: ${result.summary.engine}, posts ${pct(sum.found, sum.want)}, author ${pct(sum.author, sum.want)}, time ${pct(sum.time, sum.want)}, order ${pct(sum.order, sum.want)}, ` +
    `topic ${pct(sum.topic, sum.want)}, board ${pct(sum.board, sum.want)}, text ${pct(sum.text, sum.want)}, not public ${extra.length}, secrets out ${leaks.length} (${shown.size} more that visitors saw quoted), ${Math.round(performance.now() - start)} ms`);
  if (show) {
    const seen = new Map();
    for (const item of wrong) {
      const n = seen.get(item[0]) ?? 0;
      seen.set(item[0], n + 1);
      if (n < show) console.log("  ", JSON.stringify(item));
    }
    console.log("  not public:", extra.slice(0, show), "secrets:", leaks.slice(0, show), JSON.stringify(result.summary));
  }
  process.exitCode = leaks.length + extra.length > 0 ? 1 : 0;
}
