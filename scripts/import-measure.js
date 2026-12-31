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

// How long from an old forum's backup to a forum people can read, and what it
// costs on the free plan. It writes a made-up phpBB backup, starts the forum
// on this computer (workerd, never a real site), brings the backup in the way
// `pnpm import:run` does, and then opens pages.
//
//   pnpm import:measure --posts 50000 [--shelves <extra databases>] [--seed 1] [--folder <for the backup>] [--json]
//
// CPU comes from the Worker's own profiler and counts only the time its code
// ran, not the database's. It's this computer's CPU, not Cloudflare's, so run
// it on a quiet machine. The backup is deleted afterwards. A fresh checkout
// needs `node scripts/build-anubis.js --placeholder` once before.
import { createWriteStream, openAsBlob, readdirSync, readFileSync, rmSync, mkdtempSync, statSync } from "node:fs";
import { once } from "node:events";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { randomToken, sha256Hex } from "../api/core/crypto.js";
import { DAILY_ROWS, MAX_DATABASE_BYTES, ROWS } from "../api/import/budget.js";
import { estimateImport } from "../api/import/estimate.js";
import { startForum } from "../tests/e2e/server.js";
import { runImport } from "./import-run.js";

// Read 2026-12-31: https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/d1/platform/limits/
// (rows written a day: https://developers.cloudflare.com/d1/platform/pricing/)
const FREE = Object.freeze({ rowsWritten: 100_000, requests: 100_000, cpuMs: 10, databaseMb: 500 });
const MB = 1e6;
const BUSY_LOAD = 6;
const TRIES = 30;
const LOOK_MS = 0.5;
const LONG_THREAD = 12_000; // a page has 100 replies, so page 100 is there
const START = 1_100_000_000;
const DAY = 86_400;
const ROWS_PER_INSERT = 400;
const OPEN_TOPICS = 300;
const LENGTH = 160;
const BOARDS = [[1, 0, "Vobbly Hall", 0], [2, 1, "Tresk", 1], [3, 1, "Olmar and Fenn", 1], [4, 0, "Quillery", 0], [5, 4, "Dapplemunk", 1], [6, 4, "Sorrabine", 1], [7, 4, "Everything grobbled", 1]];

/** Whole numbers below `n`, and the same ones for the same seed (mulberry32). */
function dice(seed) {
  let state = seed >>> 0;
  const share = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  return { share, below: (n) => Math.floor(share() * n) };
}

const SYLLABLES = {
  latin: ["ba", "tro", "mi", "gle", "sa", "ne", "lor", "fi", "dun", "ke", "wob", "ish", "ta", "ru", "pel", "o", "a", "ven", "shu", "zim", "er", "ing", "ble", "cra"],
  cyrillic: ["ба", "тро", "ми", "гле", "са", "не", "лор", "фи", "дун", "ке", "воб", "иш", "та", "ру"],
  greek: ["βα", "τρο", "μι", "γλε", "σα", "νε", "λορ", "φι", "δυν", "κε"],
  japanese: ["ぼ", "と", "み", "ぐれ", "さ", "ね", "ろ", "ふぃ", "どぅ", "け", "を", "た", "る"],
};

/** Made-up words; the first ones come up far more often, as in any language. */
function talker({ share, below }, syllables, size) {
  const words = [...new Set(Array.from({ length: size }, (_, n) => Array.from({ length: 1 + below(n < 100 ? 2 : 4) }, () => syllables[below(syllables.length)]).join("")))];
  const word = () => words[Math.floor(words.length ** share()) - 1];
  return (length) => {
    let text = word();
    while (text.length < length) text += (below(9) ? " " : below(4) ? ", " : ".\n") + word();
    return text;
  };
}

const quoted = (text) => `'${text.replace(/[\\']/g, (char) => "\\" + char).replaceAll("\n", "\\n")}'`;
const table = (name, columns) => `\nCREATE TABLE phpbb_${name} (\n${columns.map((column) => `  ${column} text NOT NULL`).join(",\n")}\n);\n`;
const insert = (name, columns, rows) => `INSERT INTO phpbb_${name} (${columns.join(", ")}) VALUES ${rows.join(", ")};\n`;
function* tableOf(name, columns, rows) {
  yield table(name, columns);
  for (let from = 0; from < rows.length; from += ROWS_PER_INSERT) yield insert(name, columns, rows.slice(from, from + ROWS_PER_INSERT));
}

const POST = ["post_id", "topic_id", "forum_id", "poster_id", "post_time", "post_visibility", "post_username", "post_subject", "post_text", "bbcode_uid", "post_edit_time"];
const TOPIC = ["topic_id", "forum_id", "topic_title", "topic_type", "topic_status", "topic_visibility", "topic_first_post_id"];
const USER = ["user_id", "user_type", "username", "username_clean", "user_regdate", "user_password"];
const memberName = (n) => `${SYLLABLES.latin[n % 24]}${SYLLABLES.latin[Math.floor(n / 24) % 24]}_${n}`;

const membersFor = (posts) => Math.max(12, Math.round(posts / 40));

/** A phpBB 3.3 backup, a piece at a time: tables by name, and posts in the order they were written, so topics are mixed. */
export function* madeUpBackup(posts, seed) {
  const roll = dice(seed);
  const { share, below } = roll;
  const members = membersFor(posts);
  const talk = talker(roll, SYLLABLES.latin, 12_000);
  const others = [SYLLABLES.cyrillic, SYLLABLES.greek, SYLLABLES.japanese].map((syllables) => talker(roll, syllables, 3000));
  const speak = (length) => (below(12) ? talk : others[below(others.length)])(length);
  // With its quote, half the posts are under about 200 characters, one in a hundred is over about 2,000.
  const lengthOf = () => Math.min(30_000, Math.max(3, Math.round(LENGTH * Math.exp(1.1 * Math.sqrt(-2 * Math.log(1 - share())) * Math.cos(2 * Math.PI * share())))));
  // Half the topics have 5 posts or fewer, a few have thousands.
  const topicSize = () => Math.min(8000, Math.ceil(2.5 / (1 - share()) ** 0.8));
  const textOf = (isReply) => {
    const said = speak(lengthOf());
    const quote = isReply && below(5) === 0 ? memberName(below(members)) : "";
    const link = below(12) === 0 ? `https://${talk(6).replaceAll(/[^a-z]/g, "")}.example/${below(1e6)}` : "";
    if (!quote && !link) return `<t>${said.replaceAll("\n", "<br/>\n")}</t>`;
    return `<r>${quote && `<QUOTE author="${quote}"><s>[quote="${quote}"]</s>${speak(Math.min(400, lengthOf()))}<e>[/quote]</e></QUOTE>\n`}${said.replaceAll("\n", "<br/>\n")}${link && ` <URL url="${link}">${link}</URL>`}</r>`;
  };

  yield "# phpBB Backup Script\n# Dump of tables for phpbb_\n# made up, nobody in here is real\n";
  yield* tableOf("acl_groups", ["group_id", "forum_id", "auth_option_id", "auth_role_id", "auth_setting"], BOARDS.map(([id]) => `(1, ${id}, 0, 17, 0)`));
  yield* tableOf("acl_options", ["auth_option_id", "auth_option"], ["(13, 'f_list')", "(20, 'f_read')"]);
  yield* tableOf("acl_roles_data", ["role_id", "auth_option_id", "auth_setting"], ["(17, 13, 1)", "(17, 20, 1)"]);
  yield table("acl_users", ["user_id", "forum_id", "auth_option_id", "auth_role_id", "auth_setting"]);
  yield table("ext", ["ext_name", "ext_active", "ext_state"]);
  yield* tableOf("forums", ["forum_id", "parent_id", "forum_name", "forum_type", "forum_password"], BOARDS.map(([id, parent, name, type]) => `(${id}, ${parent}, ${quoted(name)}, ${type}, '')`));

  yield table("posts", POST);
  const topics = [];
  let planned = 0;
  const begin = () => {
    const left = Math.min(topics.length === 0 ? Math.min(LONG_THREAD, Math.ceil(posts / 2)) : topicSize(), posts - planned);
    planned += left;
    const topic = { id: topics.length + 1, board: [2, 3, 5, 6, 7][below(5)], title: talk(8 + below(50)).replaceAll("\n", " "), first: 0, left };
    topics.push(topic);
    return topic;
  };
  const going = [];
  let rows = [];
  for (let id = 1; id <= posts; id += 1) {
    while (going.length < OPEN_TOPICS && planned < posts) going.push(begin());
    const at = below(going.length);
    const topic = going[at];
    const isReply = topic.first !== 0;
    topic.first ||= id;
    topic.left -= 1;
    if (topic.left === 0) { going[at] = going.at(-1); going.pop(); }
    const when = START + Math.floor((id / posts) * 600_000_000);
    // Few people write most of it.
    const writer = 2 + Math.floor(members * share() ** 2.5);
    rows.push(`(${id}, ${topic.id}, ${topic.board}, ${writer}, ${when}, 1, '', ${quoted(isReply ? `Re: ${topic.title}` : topic.title)}, ${quoted(textOf(isReply))}, '', ${below(15) ? 0 : when + 300})`);
    if (rows.length === ROWS_PER_INSERT || id === posts) {
      yield insert("posts", POST, rows);
      rows = [];
    }
  }
  yield* tableOf("topics", TOPIC, topics.map(({ id, board, title, first }) => `(${id}, ${board}, ${quoted(title)}, ${id === 5 ? 1 : 0}, ${below(30) ? 0 : 1}, 1, ${first})`));
  yield* tableOf("user_group", ["group_id", "user_id", "user_pending", "group_leader"], ["(1, 1, 0, 0)"]);
  yield table("users", USER);
  // Shaped like phpBB's hashes, of no password at all.
  const letters = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const hash = () => "$H$9" + Array.from({ length: 30 }, () => letters[below(64)]).join("");
  for (let from = 0; from <= members; from += ROWS_PER_INSERT) {
    yield insert("users", USER, Array.from({ length: Math.min(ROWS_PER_INSERT, members + 1 - from) }, (_, offset) => {
      const n = from + offset;
      return n === 0 ? "(1, 2, 'Anonymous', 'anonymous', 0, '')" : `(${n + 1}, 0, '${memberName(n - 1)}', '${memberName(n - 1)}', ${START + n * 60}, '${hash()}')`;
    }));
  }
}

async function writeBackup(path, posts, seed) {
  const out = createWriteStream(path);
  let text = "";
  for (const piece of madeUpBackup(posts, seed)) {
    text += piece;
    if (text.length < 4 * MB) continue;
    if (!out.write(text)) await once(out, "drain");
    text = "";
  }
  out.end(text);
  await once(out, "finish");
}

/** Milliseconds on the clock the profiler's timestamps use too. */
const clock = () => Number(process.hrtime.bigint()) / MB;

/** The port the profiler of this forum's `wrangler dev` listens on. */
function inspectorOf(persistDir) {
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    let args;
    try { args = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0"); } catch { continue; } // it ended in between
    if (args.includes(persistDir) && args.includes("--inspector-port")) return args[args.indexOf("--inspector-port") + 1];
  }
  throw new Error("the forum's profiler wasn't found");
}

/**
 * Listens to the Worker's profiler. cpuOf(windows) is how many milliseconds
 * the Worker's own code ran in those [from, to] times. The profiler looks
 * every half a millisecond and keeps only the looks that found this Worker on
 * the thread, so it's the number of looks that counts, not the time between.
 */
async function profiler(port) {
  const [target] = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl, { headers: { Origin: "http://127.0.0.1" } }); // refused without one
  await once(socket, "open");
  const waiting = new Map();
  let last = 0;
  socket.addEventListener("message", ({ data }) => {
    const { id, result } = JSON.parse(data);
    waiting.get(id)?.(result);
    waiting.delete(id);
  });
  const ask = (method, params = {}) => new Promise((done) => {
    last += 1;
    waiting.set(last, done);
    socket.send(JSON.stringify({ id: last, method, params }));
  });
  await ask("Profiler.enable");
  await ask("Profiler.setSamplingInterval", { interval: LOOK_MS * 1000 });
  return {
    start: () => ask("Profiler.start"),
    stop: async () => {
      const { profile } = await ask("Profiler.stop");
      const idle = new Set(profile.nodes.filter(({ callFrame }) => callFrame.functionName === "(idle)").map(({ id }) => id));
      let at = profile.startTime / 1000;
      const looks = profile.samples.map((node, index) => {
        at += profile.timeDeltas[index] / 1000;
        return { at, isBusy: !idle.has(node) };
      }).filter(({ isBusy }) => isBusy);
      return (windows) => looks.filter((look) => windows.some(([from, to]) => look.at >= from && look.at <= to)).length * LOOK_MS;
    },
    close: () => { socket.close(); },
  };
}

/** Asks wrangler's own log for what D1 counted between two times (Date.now()): { written, read, size }. */
async function rowsBetween(baseUrl, [from, to]) {
  const response = await fetch(`${baseUrl}/cdn-cgi/local/explorer/api/local/observability/query`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      sql: `SELECT ${["SUM rows_written", "SUM rows_read", "MAX size_after"].map((wanted) => {
        const [how, name] = wanted.split(" ");
        return `COALESCE(${how}(json_extract(json(attributes), '$."cloudflare.d1.response.${name}"')), 0)`;
      }).join(", ")} FROM spans WHERE name LIKE 'd1_%' AND start_ms BETWEEN ${from} AND ${to}`,
    }),
  });
  if (!response.ok) throw new Error(`wrangler's own log answered ${response.status}`);
  const [[written, read, size]] = (await response.json()).result.rows;
  return { written, read, size };
}

/** Statements straight on the forum's database (tests/e2e/worker-with-door.js). */
async function changeRows({ baseUrl, setupSecret }, statements) {
  const response = await fetch(`${baseUrl}/e2e-rows`, { method: "POST", headers: { "X-E2E-Secret": setupSecret }, body: JSON.stringify(statements) });
  if (!response.ok) throw new Error(`the test door answered ${response.status}`);
  return response.json();
}

/** Someone signed in: the headers of their browser. */
async function signedIn(forum, username, role) {
  const [token, csrf, now] = [randomToken(), randomToken(), Math.floor(Date.now() / 1000)];
  await changeRows(forum, [
    ["INSERT INTO users (username, username_key, password_salt, password_hash, role, created_at, totp_enabled) VALUES (?1, ?1, 's', 'h', ?2, ?3, 1)", username, role, now],
    ["INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) SELECT id, 'CA', '', '18+', ? FROM users WHERE username = ?", now, username],
    ["INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) SELECT ?, id, ?, ?, ? FROM users WHERE username = ?", await sha256Hex(token), csrf, now, now + DAY, username],
  ]);
  return { Cookie: `__Host-wempo_session=${token}`, "X-CSRF-Token": csrf, Origin: forum.baseUrl };
}

/** Brings the backup in with a one-time key, as an owner's `pnpm import:run` does, and times it. */
async function importIt({ forum, profile }, path) {
  const owner = await signedIn(forum, "measure_owner", "admin");
  const asOwner = async (method, path, body) => {
    const response = await fetch(forum.baseUrl + path, { method, headers: { ...owner, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
    return response.json();
  };
  await asOwner("PUT", "/api/admin/modules", { id: "community-import", enabled: true });
  const began = Date.now();
  const { key } = await asOwner("POST", "/api/admin/import/packed/start", { source: "phpbb", communityName: "Vobbly Hall", command: true, consent: { ownerOfForum: true, membersTold: true } });
  const calls = [];
  const timedFetch = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const from = clock();
    try {
      return await fetch(url, init);
    } finally {
      const kind = pathname.split("/").at(-1) + (searchParams.has("table") ? ` ${searchParams.get("table")}` : "");
      calls.push({ kind, window: [from, clock()], bytes: init.body?.length ?? 0 });
    }
  };
  await profile.start();
  const marks = { begin: clock() };
  let summary;
  let stopped = "";
  try {
    await runImport({
      file: await openAsBlob(path), forum: forum.baseUrl, key, fetchImpl: timedFetch, say: () => {},
      hidNothing: async () => true, looksTheSame: async () => true,
      confirm: async () => { marks.sent = clock(); return true; },
      onProgress: (step) => {
        if (step.step === "pack") marks.read ??= clock();
        summary = { posts: step.posts ?? summary?.posts ?? 0, members: step.members ?? summary?.members ?? 0 };
      },
    });
  } catch (error) {
    stopped = error instanceof Error ? (error.cause ?? error).message : "unknown";
  }
  marks.end = clock();
  const during = [began, Date.now()];
  const cpuOf = await profile.stop();
  const kinds = [...new Set(calls.map(({ kind }) => kind))].map((kind) => {
    const own = calls.filter((call) => call.kind === kind);
    // Up to four rows requests run at once, so a window may hold somebody else's work.
    return { kind, requests: own.length, cpuEach: cpuOf(own.map(({ window }) => window)) / own.length, msEach: own.reduce((sum, { window: [from, to] }) => sum + to - from, 0) / own.length };
  });
  const sends = calls.filter(({ kind }) => kind.startsWith("rows"));
  return {
    stopped, summary, marks, kinds, requests: calls.length + 1, sentMb: calls.reduce((sum, { bytes }) => sum + bytes, 0) / MB,
    sendSeconds: seconds(covered(sends.map(({ window }) => window))), rowsCpuEach: cpuOf(sends.map(({ window }) => window)) / Math.max(1, sends.length),
    peakMemoryMb: process.resourceUsage().maxRSS * 1024 / MB, during,
  };
}

const seconds = (ms) => ms / 1000;
/** How long at least one of these [from, to] was going on. */
function covered(windows) {
  let [sum, until] = [0, -Infinity];
  for (const [from, to] of [...windows].sort((a, b) => a[0] - b[0])) {
    sum += Math.max(0, to - Math.max(from, until));
    until = Math.max(until, to);
  }
  return sum;
}

/** Asks for each path once, in turn: the first and the usual time, and CPU for each. */
async function timePages({ forum, profile }, name, paths, headers) {
  await profile.start();
  const began = Date.now();
  const windows = [];
  const places = [];
  for (const path of paths) {
    const from = clock();
    const response = await fetch(forum.baseUrl + path, { headers, redirect: "manual" });
    const text = await response.text();
    windows.push([from, clock()]);
    if (response.status >= 400) throw new Error(`${path} answered ${response.status}: ${text.slice(0, 200)}`);
    places.push(response.headers.get("Location"));
  }
  const during = [began, Date.now()];
  const cpuOf = await profile.stop();
  const each = windows.map((window) => cpuOf([window])).sort((a, b) => a - b);
  const times = windows.map(([from, to]) => to - from);
  return {
    places,
    row: { name, firstMs: times[0], usualMs: times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)], cpuMs: cpuOf(windows) / paths.length, mostCpuMs: each.at(-1), asked: paths.length, during },
  };
}

async function readPages(world, { topics, members }) {
  const { forum } = world;
  const browser = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0" };
  const guest = { ...browser, Accept: "text/html" };
  const member = { ...browser, ...await signedIn(forum, "measure_member", "member") };
  // Different ones each time, spread over the whole forum.
  const spread = (most) => Array.from({ length: Math.min(TRIES, most - 1) }, (_, n) => 2 + Math.floor((n * (most - 2)) / TRIES));
  const same = (path) => Array(TRIES).fill(path);
  const found = [];
  const time = async (...args) => {
    const { places, row } = await timePages(world, ...args);
    found.push(row);
    return places;
  };
  await time("front page, guest, the whole page", same("/"), guest);
  await time("front page, member", same("/api/posts"), member);
  const places = await time("an old link", spread(topics).map((id) => `/viewtopic.php?t=${id}`), guest);
  const roots = places.map((place) => /\/posts\/(\d+)/.exec(place ?? "")?.[1]).filter(Boolean);
  if (roots.length !== places.length) throw new Error(`${places.length - roots.length} old links led nowhere`);
  await time("a thread, guest, the whole page", roots.map((id) => `/posts/${id}`), guest);
  await time("a thread, member", roots.map((id) => `/api/posts/${id}`), member);
  await time("a profile, member", spread(members).map((n) => `/api/users/${memberName(n)}`), member);
  const [longPlace] = (await timePages(world, "", ["/viewtopic.php?t=1"], guest)).places;
  const long = /\/posts\/(\d+)/.exec(longPlace)[1];
  let before = "";
  let page = 1;
  for (; page < 100; page += 1) {
    const { nextBefore } = await (await fetch(`${forum.baseUrl}/api/posts/${long}/replies${before && `?before=${before}`}`, { headers: member })).json();
    if (!nextBefore) break;
    before = nextBefore;
  }
  await time(`page ${page} of a very long thread, member`, same(`/api/posts/${long}/replies?before=${before}`), member);
  return found;
}

/** The same forum the old way, a row for every post (api/import/). Worked out, not measured. */
function theOldWay(posts, members) {
  const { rows, fits } = estimateImport({ posts, members, images: 0, imageBytes: 0, places: BOARDS.slice(1).map(() => ({ imageBytes: 0 })), missing: {} }, { searchOn: false, dbBytes: 0 });
  return { rows, rowsPerPost: ROWS.post + ROWS.replyTally + ROWS.map, days: Math.ceil(rows / DAILY_ROWS), daysAtMost: Math.ceil(rows / FREE.rowsWritten), fits };
}

async function quiet() {
  for (let minute = 0; loadavg()[0] > BUSY_LOAD && minute < 20; minute += 1) {
    process.stderr.write(`waiting: the load is ${loadavg()[0].toFixed(1)}\n`);
    await wait(60_000);
  }
  return loadavg()[0];
}

/** All databases together, from their files: a forum with shelves (PACKS_1...) has several. */
function databaseFiles(persistDir) {
  return readdirSync(persistDir, { recursive: true }).filter((name) => /D1DatabaseObject.*\.sqlite$/.test(name) && !name.endsWith("metadata.sqlite"))
    .reduce((sum, name) => sum + statSync(join(persistDir, name)).size, 0);
}

async function measure(posts, seed, parent, shelves) {
  const folder = mkdtempSync(join(parent, "import-measure-"));
  const path = join(folder, "backup.sql");
  let forum;
  let profile;
  try {
    const wrote = clock();
    await writeBackup(path, posts, seed);
    const report = { posts, seed, backupMb: statSync(path).size / MB, writeSeconds: seconds(clock() - wrote), cpu: cpus()[0]?.model, oldWay: theOldWay(posts, membersFor(posts)) };
    forum = await startForum({}, null, { shelves });
    profile = await profiler(inspectorOf(forum.persistDir));
    const world = { forum, profile };
    const emptyBytes = databaseFiles(forum.persistDir);
    report.loadBefore = await quiet();
    const { marks, during, ...got } = await importIt(world, path);
    Object.assign(report, got, {
      readSeconds: seconds((marks.read ?? marks.end) - marks.begin), packSeconds: seconds((marks.sent ?? marks.end) - (marks.read ?? marks.end)),
      openSeconds: marks.sent ? seconds(marks.end - marks.sent) : null, totalSeconds: seconds(marks.end - marks.begin),
    });
    if (!got.stopped) {
      const [{ rows: [{ summary }] }] = await changeRows(forum, [["SELECT summary_json AS summary FROM packed_forums WHERE status = 'open'"]]);
      report.summary = JSON.parse(summary);
      report.pages = await readPages(world, report.summary);
    }
    report.loadAfter = loadavg()[0];
    await wait(3000); // the log is a moment behind
    const { written, size } = await rowsBetween(forum.baseUrl, during);
    for (const page of report.pages ?? []) page.rowsRead = (await rowsBetween(forum.baseUrl, page.during)).read / page.asked;
    // One database says its own size. Files can lag a few MB behind.
    const databaseBytes = shelves ? databaseFiles(forum.persistDir) : size;
    Object.assign(report, { shelves, written, databaseMb: databaseBytes / MB, bytesPerPost: (databaseBytes - emptyBytes) / (report.summary?.posts ?? posts) });
    if (got.stopped) report.summary ??= { posts: 0, members: 0 };
    return report;
  } finally {
    profile?.close();
    await forum?.stop();
    rmSync(folder, { recursive: true, force: true });
  }
}

const one = (value) => value.toFixed(1);
function textOf(report) {
  const { oldWay, summary, pages = [], kinds } = report;
  return [
    `${report.posts} posts, ${summary.members} members, ${summary.topics ?? "?"} topics, a backup of ${one(report.backupMb)} MB (${report.cpu}, load ${one(report.loadBefore)} to ${one(report.loadAfter)})`,
    ...(report.stopped ? [`IT STOPPED after ${summary.posts} posts: ${report.stopped}`] : []),
    `seconds: read ${one(report.readSeconds)}, pack and send ${one(report.packSeconds)} (a send was going on for ${one(report.sendSeconds)}), open ${report.openSeconds === null ? "never" : one(report.openSeconds)}, all ${one(report.totalSeconds)}`,
    `rows written ${report.written} of ${FREE.rowsWritten} a day, requests ${report.requests} of ${FREE.requests}, sent ${one(report.sentMb)} MB`,
    `database ${one(report.databaseMb)} MB of ${FREE.databaseMb} (an import stops at ${one(MAX_DATABASE_BYTES / MB)}), ${one(report.bytesPerPost)} bytes a post${report.shelves ? `, ${report.shelves} more databases` : ""}`,
    `peak memory of the reading side ${Math.round(report.peakMemoryMb)} MB`,
    `CPU for a request with rows ${one(report.rowsCpuEach)} ms of ${FREE.cpuMs}`,
    ...kinds.map(({ kind, requests, cpuEach, msEach }) => `  ${kind}: ${requests} requests, CPU ${one(cpuEach)} ms, ${one(msEach)} ms each`),
    ...pages.map(({ name, firstMs, usualMs, cpuMs, mostCpuMs, rowsRead }) => `${name}: first ${one(firstMs)} ms, usually ${one(usualMs)} ms, CPU ${one(cpuMs)} ms (most ${one(mostCpuMs)}) of ${FREE.cpuMs}, ${Math.round(rowsRead)} rows read`),
    `the old way (worked out): ${oldWay.rows} rows (${oldWay.rowsPerPost} a reply), ${oldWay.days} days at ${DAILY_ROWS} a day, ${oldWay.daysAtMost} with nothing else on the forum, ${oldWay.fits ? "fits" : "does NOT fit"} in one database`,
  ].join("\n") + "\n";
}

async function main() {
  const { values } = parseArgs({ options: { posts: { type: "string" }, seed: { type: "string", default: "1" }, shelves: { type: "string", default: "0" }, folder: { type: "string", default: tmpdir() }, json: { type: "boolean", default: false } } });
  const [posts, seed, shelves] = [Number(values.posts), Number(values.seed), Number(values.shelves)];
  if (!Number.isSafeInteger(posts) || posts < 100 || !Number.isSafeInteger(seed) || !(shelves >= 0 && shelves <= 9)) {
    process.stderr.write("usage: pnpm import:measure --posts 50000 [--shelves <extra databases>] [--seed 1] [--folder <for the backup>] [--json]\n");
    return 2;
  }
  const report = await measure(posts, seed, values.folder, shelves);
  process.stdout.write(values.json ? JSON.stringify(report, null, 2) + "\n" : textOf(report));
  return report.stopped ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
