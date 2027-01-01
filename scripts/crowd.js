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

// Does the forum survive any crowd? Makes a forum up, makes its ready files
// with the real publisher (docs/ready-pages.md), serves them with the files
// Worker in workerd while the forum's own Worker refuses EVERYTHING, and sends
// a crowd: one that follows every link again and again, like the crawler that
// took the site down on 2026-12-16, and people.
//
//   node scripts/crowd.js [--threads N] [--requests N] [--seconds S]
//        [--missing PERCENT] [--sample N] [--larger N] [--save FILE]
//
//   --seconds   stops the replay after this long
//   --missing   how much of the crowd asks for addresses that never existed
//   --sample    how many of the same requests the forum answers itself, to compare
//   --larger    also measures making pages on a forum with this many threads
//
// Everything stays on this computer (127.0.0.1). The words go to stderr, the
// numbers as one JSON to stdout (and to --save).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Agent, request as send } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";
import { memberMention, wordMention } from "../api/ready/mentions.js";
import { MOST_THREADS } from "../api/ready/publisher.js";
import { installCaches } from "../deploy/host/cache.js";
import { SqliteD1 } from "../deploy/host/sqlite-d1.js";
import { MOST_QUERIES, ORIGIN, ROOT, costOfMaking, countedForum, dice, forumWorker, kindOfPage, makeFiles, makeForum } from "./crowd-forum.js";

const HOST = new URL(ORIGIN).host;
const AT_ONCE = 64;
const FREE = Object.freeze({ requestsADay: 100_000, rowsReadADay: 5_000_000, rowsWrittenADay: 100_000, objectRequestsADay: 100_000 });
const ROBOT = "Mozilla/5.0 (compatible; made-up-crawler/1.0; bot)";
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const CALLS = "/ready/crowd-calls";
const say = (line) => process.stderr.write(`${Math.round(performance.now() / 1000)} s  ${line}\n`);
const round = (number, digits = 1) => Number(number.toFixed(digits));

// ---- which Worker an address reaches on Cloudflare ----------------------------------
// `wrangler dev` ignores the routes, so they're read from the two configs.

/** The live site's route patterns, from the text of ready/wrangler.toml. */
export const routesIn = (toml) => [...toml.split(/^\[env\./m)[0].matchAll(/pattern = "([^"]+)"/g)].map(([, pattern]) => pattern);

/** The addresses the forum's config keeps away from its Worker ("!/js/*"), from the text of wrangler.toml. */
export const freeIn = (toml) => [...(/^run_worker_first = \[(.*)\]/m.exec(toml)?.[1] ?? "").matchAll(/"!([^"]+)"/g)].map(([, pattern]) => pattern);

// Case counts, and a pattern without * doesn't match an address with a ?query.
const matches = (pattern, text) => (pattern.endsWith("*") ? text.startsWith(pattern.slice(0, -1)) : text === pattern);

/** "files": the files Worker. "free": a file of the app. "forum": the forum's own Worker, without the files Worker in between. */
export function reaches(address, { routes, free }) {
  if (routes.some((pattern) => matches(pattern, HOST + address))) return "files";
  return free.some((pattern) => matches(pattern, address.split("?")[0])) ? "free" : "forum";
}

// ---- the files Worker, in workerd -------------------------------------------------------

// Stands in for the forum's Worker on a day its requests ran out: no to all.
const REFUSER = `const calls = {};
export default { fetch(request) {
  const { pathname } = new URL(request.url);
  if (pathname === "${CALLS}") return Response.json(calls);
  calls[pathname] = (calls[pathname] ?? 0) + 1;
  return new Response("the forum's Worker refuses everything", { status: 503, headers: { "X-Reached": "forum" } });
} };
`;

const freePort = () => new Promise((done, fail) => {
  const server = createServer();
  server.once("error", fail);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => done(port));
  });
});

function writeConfigs(folder, files) {
  const place = (name, texts) => {
    mkdirSync(join(folder, name), { recursive: true });
    for (const [file, text] of Object.entries(texts)) writeFileSync(join(folder, name, file), text);
    return join(folder, name, "wrangler.toml");
  };
  const ready = readFileSync(join(ROOT, "ready/wrangler.toml"), "utf8").replace(/^main = .*$/m, `main = ${JSON.stringify(join(ROOT, "ready/worker.js"))}`);
  // The same settings api/ready/cloudflare-target.js sends along.
  const assets = `\n[assets]\ndirectory = ${JSON.stringify(files)}\nhtml_handling = "auto-trailing-slash"\nnot_found_handling = "none"\n`;
  return [
    place("files-worker", { "wrangler.toml": ready + assets }),
    place("forum-worker", { "wrangler.toml": 'name = "wempos-forum"\nmain = "worker.js"\ncompatibility_date = "2026-12-08"\n', "worker.js": REFUSER }),
  ];
}

/** Serves the folder: { ask(path, { method, headers, wantsBody }), calls(), stop() }. */
async function serveFiles(folder, files) {
  const [port, inspector] = [await freePort(), await freePort()];
  const configs = writeConfigs(folder, files).flatMap((path) => ["-c", path]);
  const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/proxy|^(?:CF|CLOUDFLARE)_/i.test(name)));
  const child = spawn("pnpm", ["exec", "wrangler", "dev", "--local", ...configs, "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", String(inspector), "--infer-origin-from-routes=false", "--log-level", "error"], {
    cwd: ROOT, detached: true, stdio: ["ignore", "pipe", "pipe"],
    // pnpm would first install again when another checkout shares node_modules.
    env: { ...own, CI: "1", pnpm_config_verify_deps_before_run: "false", WRANGLER_SEND_METRICS: "false", CLOUDFLARE_CF_FETCH_ENABLED: "false", WRANGLER_REGISTRY_PATH: join(folder, "registry"), X_LOCAL_EXPLORER: "false", X_LOCAL_OBSERVABILITY: "false" },
  });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (text) => { log = (log + text).slice(-4000); });
  // Its own process group, so this stops workerd too and nobody else's.
  const stop = () => { try { process.kill(-child.pid, "SIGTERM"); } catch { /* it's gone already */ } };
  process.once("exit", stop);
  const agent = new Agent({ keepAlive: true, maxSockets: AT_ONCE });
  const ask = (path, { method = "GET", headers = {}, wantsBody = false } = {}) => new Promise((done, fail) => {
    const asking = send({ host: "127.0.0.1", port, path, method, headers, agent }, (reply) => {
      const chunks = [];
      if (wantsBody) reply.on("data", (chunk) => chunks.push(chunk));
      else reply.resume();
      reply.on("error", fail);
      reply.on("end", () => done({ status: reply.statusCode, headers: reply.headers, reached: reply.headers["x-reached"] === "forum", body: wantsBody ? Buffer.concat(chunks) : null }));
    });
    asking.on("error", fail);
    asking.end();
  });
  const calls = async () => JSON.parse((await ask(CALLS, { wantsBody: true })).body);
  for (let tries = 0; ; tries += 1) {
    if (child.exitCode !== null || tries > 240) {
      stop();
      throw new Error(`wrangler dev didn't start:\n${log}`);
    }
    if (await calls().then(() => true, () => false)) break;
    await wait(250);
  }
  return { ask, calls, stop: () => { agent.destroy(); stop(); } };
}

/** Runs `work(item)` for all of them, AT_ONCE side by side. */
async function sideBySide(items, work, atOnce = AT_ONCE) {
  const waiting = items[Symbol.iterator]();
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let next = waiting.next(); !next.done; next = waiting.next()) await work(next.value);
  }));
}

// ---- every address answers from its file ----------------------------------------------------

const addressOf = (path) => (path === "/index.html" ? "/" : path.replace(/\.html$/, ""));

async function checkEveryAddress(site, { up, wanted }) {
  const wrong = [];
  const etags = new Map();
  await sideBySide(up, async ([path, { body }]) => {
    const address = addressOf(path);
    const reply = await site.ask(address, { wantsBody: true });
    etags.set(address, reply.headers.etag);
    if (reply.status !== 200 || reply.reached || !reply.body.equals(Buffer.from(body))) wrong.push(address);
  });
  return { etags, result: { files: up.size, answeredWithTheSameBytes: up.size - wrong.length, wrong, publicAddressesWithoutAFile: wanted.filter((address) => !etags.has(address)) } };
}

// ---- following every link --------------------------------------------------------------------------

const LINK = /<(?:loc|link|guid|url)(?:\s[^>]*)?>([^<]+)<|\s(?:href|src|action|poster)="([^"]*)"|\ssrcset="([^"]*)"|<meta property="og:[^"]*" content="(https?:[^"]*)"/g;
const plain = (text) => text.replaceAll("&#39;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
// A script counts for its own address, not for what's in it.
const NOT_MARKUP = /<!--[\s\S]*?(?:-->|$)|(<script\b[^>]*>)[\s\S]*?(?:<\/script\b[^>]*>|$)/gi;

/** The addresses on this forum that a page or feed links to, without the part after #. */
export function linksIn(text, base) {
  const found = new Set();
  const markup = text.replace(NOT_MARKUP, (_, opening = "") => opening);
  for (const [, xml, one, set, meta] of markup.matchAll(LINK)) {
    for (const link of set ? set.split(",").map((part) => part.trim().split(/\s/)[0]) : [xml ?? one ?? meta]) {
      const url = URL.canParse(plain(link.trim()), ORIGIN + base) ? new URL(plain(link.trim()), ORIGIN + base) : null;
      if (url?.origin === ORIGIN) found.add(url.pathname + url.search);
    }
  }
  return found;
}

const MOST_FOLLOWED = 100_000;

/**
 * Follows every link from "/" and robots.txt on. Where there is no file the forum's own
 * Worker answers (`answer`), as on a normal day, and its links count too.
 * Map(address -> { where, status, pages: how many pages link to it }).
 */
async function followLinks(site, answer, rules) {
  const seen = new Map();
  const waiting = [];
  const meet = (address) => {
    const known = seen.get(address);
    if (known) known.pages += 1;
    else {
      seen.set(address, { where: reaches(address, rules), status: 0, pages: 1 });
      waiting.push(address);
    }
  };
  const follow = (address, type, text) => {
    if (/html|xml/.test(type ?? "")) for (const link of linksIn(text, address)) meet(link);
    // robots.txt names the sitemap.
    for (const [, map] of address === "/robots.txt" ? text.matchAll(/^Sitemap: (\S+)/gm) : []) meet(new URL(map).pathname);
  };
  const read = async (address, entry) => {
    if (entry.where === "free") return;
    if (entry.where === "files") {
      const reply = await site.ask(address, { wantsBody: true });
      if (!reply.reached) {
        Object.assign(entry, { where: "file", status: reply.status });
        if (reply.headers.location) meet(new URL(reply.headers.location, ORIGIN).pathname);
        else follow(address, reply.headers["content-type"], reply.body.toString("utf8"));
        return;
      }
    }
    const reply = await answer(new Request(ORIGIN + address, { headers: { "User-Agent": BROWSER, Accept: "text/html" }, redirect: "manual" }));
    entry.status = reply.status;
    const type = reply.headers.get("Content-Type") ?? "";
    const text = await reply.text();
    const location = reply.headers.get("Location");
    if (location && new URL(location, ORIGIN).origin === ORIGIN) meet(new URL(location, ORIGIN).pathname + new URL(location, ORIGIN).search);
    follow(address, type, text);
  };
  // Where a crawler starts.
  for (const start of ["/", "/robots.txt"]) meet(start);
  while (waiting.length && seen.size < MOST_FOLLOWED) await sideBySide(waiting.splice(0, 500), (address) => read(address, seen.get(address)), 16);
  return seen;
}

// ---- the crowd --------------------------------------------------------------------------------------------

const HAS_FILE = "has a file";
const NEVER_THERE = [
  (n) => `/posts/${90_000_000 + n}`, (n) => `/users/nobody${n}`, (n) => `/api/avatars/${90_000_000 + n}`, (n) => `/c/nowhere-${n % 50}`,
  () => "/wp-login.php", () => "/.git/config", (n) => `/old/page-${n}.php`,
];

/**
 * The requests, one after the other: { path, method, headers, why, isRobot }.
 * `why` is the reason it would have no file, if it has none. Out of 100 (after
 * those that never existed): 62 follow every link there is, over and over; the
 * rest is people and feed readers.
 */
export function* crowd({ requests, missing, everyLink, addresses, etags, rules, seed = 1 }) {
  const rand = dice(seed);
  const by = Map.groupBy(addresses, (address) => (address.startsWith("/ready/more/") ? "more" : kindOfPage(address)));
  const pick = (kind) => { const list = by.get(kind) ?? ["/"]; return list[Math.floor(rand() * list.length)]; };
  // A few threads get most of the visits: the ones with the most replies, which come first.
  const popular = () => { const list = by.get("thread") ?? ["/"]; return list[Math.floor(rand() ** 4 * list.length)]; };
  const parts = [
    [62, null], [12, popular], [5, () => "/"], [4, () => pick("board")], [4, () => pick("profile")], [3, () => pick("feed")],
    [1, () => "/sitemap.xml"], [6, () => pick("picture")], [2, () => pick("more")], [1, () => pick(rand() < 0.5 ? "plain page" : "tag")],
  ];
  const mixed = [...everyLink];
  for (let at = mixed.length - 1; at > 0; at -= 1) {
    const other = Math.floor(rand() * (at + 1));
    [mixed[at], mixed[other]] = [mixed[other], mixed[at]];
  }
  let step = 0;
  for (let n = 0; n < requests; n += 1) {
    if (rand() * 100 < missing) {
      yield { path: NEVER_THERE[Math.floor(rand() * NEVER_THERE.length)](n), method: "GET", headers: {}, why: "never existed", isRobot: true };
      continue;
    }
    let roll = rand() * 100;
    const [, choose] = parts.find(([share]) => (roll -= share) < 0);
    let path = choose ? choose() : mixed[step++ % mixed.length];
    const isPage = etags.has(path) && path !== "/" && !/\.\w+$|^\/api\//.test(path);
    let why = HAS_FILE;
    if (!etags.has(path)) why = /^\/posts\/\d+$/.test(path) ? "a thread too long to make" : "linked on a page, but has no file";
    else if (reaches(path, rules) !== "files") why = "has a file, but no route leads to it";
    const headers = {};
    const method = rand() < 0.03 ? "HEAD" : "GET";
    const change = rand() * 100;
    if (change < 10 && etags.get(path)) headers["If-None-Match"] = etags.get(path);
    else if (etags.has(path) && change < 14) {
      why = path === "/" ? "/ with a ?query" : why;
      path += rand() < 0.5 ? `?utm_source=made-up-${n}` : `?page=${1 + (n % 9)}`;
    } else if (isPage && change < 15) path += "/";
    else if (isPage && change < 15.5) {
      path = "/" + path[1].toUpperCase() + path.slice(2);
      why = "capital letters in the address";
    }
    yield { path, method, headers, why, isRobot: !choose };
  }
}

const add = (counts, key, amount = 1) => { counts[key] = (counts[key] ?? 0) + amount; };

const MOST_KEPT = 2_000;

async function replay(site, requests, rules, seconds) {
  const began = performance.now();
  const before = Object.values(await site.calls()).reduce((sum, one) => sum + one, 0);
  const total = { requests: 0, byRobots: 0, sentToTheFilesWorker: 0, answeredFromAFile: 0, freeFileOfTheApp: 0, forumByServiceBinding: 0, forumDirectly: 0 };
  const statuses = {};
  const reasons = {};
  const surprises = [];
  const reached = []; // some of the requests that came through, to see what they cost
  const through = (one) => { if (reached.length < MOST_KEPT) reached.push(one); };
  function* untilLate() {
    for (const one of requests) {
      if (performance.now() - began > seconds * 1000) return;
      yield one;
    }
  }
  await sideBySide(untilLate(), async (one) => {
    const { path, method, headers, why, isRobot } = one;
    total.requests += 1;
    if (isRobot) total.byRobots += 1;
    const where = reaches(path, rules);
    if (where === "free") { total.freeFileOfTheApp += 1; return; }
    if (where === "forum") {
      total.forumDirectly += 1;
      through(one);
      add(reasons, why);
      if (why === HAS_FILE) surprises.push(path);
      return;
    }
    total.sentToTheFilesWorker += 1;
    const reply = await site.ask(path, { method, headers });
    add(statuses, reply.status);
    if (!reply.reached) { total.answeredFromAFile += 1; return; }
    total.forumByServiceBinding += 1;
    through(one);
    add(reasons, why);
    if (why === HAS_FILE) surprises.push(path);
  });
  const after = Object.values(await site.calls()).reduce((sum, one) => sum + one, 0);
  const forum = total.forumByServiceBinding + total.forumDirectly;
  const per1000 = (number) => round(number * 1000 / total.requests, 2);
  const took = (performance.now() - began) / 1000;
  const result = {
    ...total, seconds: round(took), requestsASecond: Math.round(total.sentToTheFilesWorker / took), statuses,
    countedByTheRefusingWorker: after - before,
    forumCallsPer1000: per1000(forum),
    forumCallsPer1000WithoutNeverExisted: per1000(forum - (reasons["never existed"] ?? 0)),
    reasonsPer1000: Object.fromEntries(Object.entries(reasons).sort(([, a], [, b]) => b - a).map(([why, count]) => [why, per1000(count)])),
    requestsADayTheFreePlanTakes: forum ? Math.floor(FREE.requestsADay * total.requests / forum) : null,
    surprises: [...new Set(surprises)].slice(0, 20),
  };
  return { result, reached };
}

// ---- today's way, to compare -------------------------------------------------------------------------------------

const asRequest = ({ path, method, headers, isRobot }) => new Request(ORIGIN + path, { method, headers: { ...headers, "User-Agent": isRobot ? ROBOT : BROWSER, Accept: "text/html,*/*" }, redirect: "manual" });

/** After a post is hidden: how long until no address answers with a file that has it. */
async function hideOne(site, made, openings) {
  // One on the front page has the most copies. Its first words are only its own.
  const front = Buffer.from(made.up.get("/index.html").body);
  const { id, words } = openings.find((one) => front.includes(one.words) && made.up.has(`/posts/${one.id}.html`));
  const shows = [...made.up].filter(([, { body }]) => Buffer.from(body).includes(words)).map(([path]) => addressOf(path));
  const began = performance.now();
  const hiding = made.hide(id, words);
  // `wrangler dev` notices a changed folder by itself, which takes a moment.
  let left = shows;
  while (left.length && performance.now() - began < 60_000) {
    const still = await Promise.all(left.map(async (address) => {
      const reply = await site.ask(address, { wantsBody: true });
      return !reply.reached && reply.status === 200 && reply.body.includes(words);
    }));
    left = left.filter((_, index) => still[index]);
    if (left.length) await wait(50);
  }
  const servedMs = left.length ? null : Math.round(performance.now() - began);
  const { copies, ms, left: inTheSet } = await hiding;
  return { copies, publishedMs: Math.round(ms), servedMs, leftAfterwards: [...inTheSet, ...left], note: "on this computer. On Cloudflare the upload and its spreading come on top; past 40 s the minute cron takes every file away" };
}

/** Rows the forum's database reads for some requests, on workerd's own D1. */
async function rowsOf(file, workDir, requests) {
  if (!requests.length) return { requests: 0, rowsRead: 0 };
  installCaches();
  const forum = await countedForum(file, workDir);
  try {
    await sideBySide(requests, async (one) => { await (await forum.answer(asRequest(one))).arrayBuffer(); }, 8);
    await forum.finish();
    return { requests: requests.length, ...forum.spent() };
  } finally {
    await forum.dispose();
  }
}

async function todaysWay(file, workDir, requests, rules) {
  const asked = [...requests].filter(({ path }) => !rules.free.some((pattern) => matches(pattern, path.split("?")[0])));
  const spent = await rowsOf(file, workDir, asked);
  // Again without a database behind HTTP, for the CPU time.
  installCaches();
  const database = new SqliteD1(file);
  const statement = Object.getPrototypeOf(database.prepare("SELECT 1"));
  const { runSync } = statement;
  let sqlMs = 0;
  statement.runSync = function timed() {
    const result = runSync.call(this);
    sqlMs += result.meta.duration;
    return result;
  };
  const alone = forumWorker(database);
  const cpu = process.cpuUsage();
  for (const one of asked) await (await alone.answer(asRequest(one))).arrayBuffer();
  await alone.finish();
  const used = process.cpuUsage(cpu);
  statement.runSync = runSync;
  database.close();
  const per1000 = (number) => Math.round(number * 1000 / asked.length);
  const rowsARequest = spent.rowsRead / asked.length;
  return {
    requests: asked.length, forumCallsPer1000: 1000, rowsReadPer1000: per1000(spent.rowsRead), rowsWrittenPer1000: per1000(spent.rowsWritten), queriesPer1000: per1000(spent.queries),
    cpuMsARequest: round((used.user + used.system) / 1000 / asked.length - sqlMs / asked.length, 2), sqliteMsARequest: round(sqlMs / asked.length, 2),
    requestsADayTheFreePlanTakes: Math.min(FREE.requestsADay, Math.floor(FREE.rowsReadADay / rowsARequest)),
  };
}

// ---- what a crawler could still ask for ------------------------------------------------------------------------------------

const ENDLESS = "endless";

/** Everything a guest may ask for that has no file: a few examples each, and how many there are. */
function holes(known, { withFile, noFile }) {
  const at = (list) => (n) => list[n % Math.max(1, list.length)];
  const { replies, quiet, bare } = known;
  const hidden = known.closed.filter((id) => !withFile.includes(id) && !noFile.includes(`/posts/${id}`));
  const isHidden = new Set(hidden.map((id) => `/posts/${id}`));
  const list = (what, make, count, test) => ({ what, make, count, test });
  return [
    list("/manifest.webmanifest (in the head of every page)", () => "/manifest.webmanifest", 1, /^\/manifest\.webmanifest$/),
    list("/posts/<thread that got no file: too long to make in one run>", (n) => at(noFile)(n), noFile.length, (path) => noFile.includes(path)),
    list("/posts/<id of a reply>", (n) => `/posts/${at(replies)(n)}`, replies.length, (path) => known.replySet.has(path)),
    list("/posts/<hidden, or of a banned member>", (n) => `/posts/${at(hidden)(n)}`, hidden.length, (path) => isHidden.has(path)),
    list("/posts/<number that never was>", (n) => `/posts/${80_000_000 + n}`, ENDLESS),
    list("/users/<member who never posted, or is banned>", (n) => `/users/${at(quiet)(n)}`, quiet.length, (path) => known.quietSet.has(path)),
    list("/users/<nobody>", (n) => `/users/nobody${n}`, ENDLESS),
    list("/users/<Name> in other letter case", (n) => `/users/USER${n + 1}`, ENDLESS),
    list("/?utm_source=, /?anything", (n) => `/?utm_source=x${n}`, ENDLESS, /^\/\?(?!view=|q=|settings)/),
    list("/?view=new|latest", (n) => `/?view=${n % 2 ? "new" : "latest"}`, 2, /^\/\?view=/),
    list("/?q=<words>", (n) => `/?q=word${n}`, ENDLESS, /^\/\?q=/),
    list("/?settings", () => "/?settings", 1, /^\/\?settings/),
    list("/search?q=<words>", (n) => `/search?q=word${n}`, ENDLESS, /^\/search/),
    list("/c/<no board>", (n) => `/c/nowhere-${n}`, ENDLESS),
    list("/tag/<no tag>", (n) => `/tag/nothing-${n}`, ENDLESS),
    list("/api/avatars/<member without a picture, or none>", (n) => `/api/avatars/${at(bare)(n)}`, ENDLESS, /^\/api\/avatars\//),
    list("/api/attachments/<none, or on no page>", (n) => `/api/attachments/00000000-0000-4000-9000-${String(n).padStart(12, "0")}`, ENDLESS, /^\/api\/attachments\//),
    list("/api/emoji/i/<none, or on no page>", (n) => `/api/emoji/i/none${n}`, ENDLESS, /^\/api\/emoji\/i\//),
    list("/api/gifs/<none, or on no page>", (n) => `/api/gifs/g${n}`, ENDLESS, /^\/api\/gifs\//),
    list("/api/posts?<anything>", (n) => `/api/posts?board=general&n=${n}`, ENDLESS, /^\/api\/posts(?:\?|$)/),
    list("/api/posts/<id>, .../replies, .../tags", (n) => `/api/posts/${at(replies)(n)}/replies`, ENDLESS, /^\/api\/posts\//),
    list("/api/session", () => "/api/session", 1, /^\/api\/session/),
    list("/api/search?q=", (n) => `/api/search?q=word${n}`, ENDLESS, /^\/api\/search/),
    list("/api/<nothing>", (n) => `/api/nothing-${n}`, ENDLESS),
    list("/ready/more/<thread without more>.json", (n) => `/ready/more/${80_000_000 + n}.json`, ENDLESS, /^\/ready\//),
    list("/posts/<id>.md", (n) => `/posts/${n + 1}.md`, ENDLESS),
    list("capital letters: /Posts/<id>", (n) => `/Posts/${n + 1}`, ENDLESS),
    list("a slash after a file's name: /feed.xml/, /api/avatars/<id>/", (n) => `/feed.xml/${"/".repeat(n)}`, ENDLESS),
    list("two slashes in front: //posts/<id>", (n) => `//posts/${n + 1}`, ENDLESS),
    list("/login, /signin, /register, /join, /take-it-down, /notifications ... (app pages)", at(["/login", "/signin", "/register", "/join", "/take-it-down", "/notifications", "/bookmarks", "/mine", "/leaderboard", "/users", "/top", "/filter", "/suggestions", "/setup", "/recover-owner", "/admin"]), 16,
      /^\/(?:login|signin|register|join|take-it-down|notifications|bookmarks|mine|leaderboard|users|top|filter|suggestions|setup|recover-owner|admin|kids\/\w+)(?:\?|$)/),
    list("/robots.txt, /llms.txt, /openapi.json, /auth.md, /.well-known/*", at(["/robots.txt", "/llms.txt", "/openapi.json", "/auth.md", "/.well-known/api-catalog", "/.well-known/agent-card.json", "/.well-known/mcp-setup"]), 9, /^\/(?:robots\.txt|llms\.txt|openapi\.json|auth\.md|\.well-known\/.*)$/),
    list("/sw.js, /emoji.css, /offline.html, /maintenance.*", at(["/sw.js?build=x", "/emoji.css", "/offline.html", "/maintenance.html"]), 6, /^\/(?:sw\.js|emoji\.css|offline|maintenance)/),
    list("what bots try: /wp-login.php, /.git/config, old addresses", (n) => `/wp-content/x${n}.php`, ENDLESS),
    // These two are fine; they're here to show it.
    list("/posts/<id>?page=2, ?utm_source=", (n) => `/posts/${withFile[n]}?page=${n}`, ENDLESS),
    list("/c/<board>?page=2, ?view=", (n) => `/c/general?page=${n}`, ENDLESS),
  ];
}

function whatThereIs(file) {
  const { sqlite } = new SqliteD1(file, { readOnly: true });
  const ids = (sql) => sqlite.prepare(sql).all().map((row) => Object.values(row)[0]);
  const replies = ids("SELECT id FROM posts WHERE parent_id IS NOT NULL AND visibility = 'public'");
  const closed = ids("SELECT id FROM posts WHERE visibility <> 'public' OR parent_id IS NULL");
  const quiet = ids("SELECT username FROM users WHERE id NOT IN (SELECT author_id FROM posts) OR id IN (SELECT user_id FROM bans WHERE revoked_at IS NULL)");
  const bare = ids("SELECT id FROM users WHERE avatar_version IS NULL");
  const threads = ids("SELECT id FROM posts WHERE parent_id IS NULL AND visibility = 'public'");
  const openings = sqlite.prepare("SELECT id, substr(body, 1, 40) AS words FROM posts WHERE parent_id IS NULL AND visibility = 'public' ORDER BY id DESC").all();
  const members = sqlite.prepare("SELECT id, username_key AS name FROM users").all();
  const repliesOf = new Map(sqlite.prepare("SELECT COALESCE(above.parent_id, p.parent_id) AS root, COUNT(*) AS n FROM posts p JOIN posts above ON above.id = p.parent_id WHERE p.visibility = 'public' GROUP BY root").all().map(({ root, n }) => [root, n]));
  sqlite.close();
  return { openings, repliesOf, replies, closed, quiet, bare, threads, members, replySet: new Set(replies.map((id) => `/posts/${id}`)), quietSet: new Set(quiet.map((name) => `/users/${name}`)) };
}

const TRIES = 5;

async function lookForHoles(site, forum, known, files, found, rules) {
  const linked = [...found].filter(([, { where }]) => where === "forum" || where === "files");
  const explained = new Set();
  const rows = [];
  for (const { what, make, count, test } of holes(known, files).filter(({ count }) => count !== 0)) {
    let [calls, rowsRead] = [0, 0];
    const statuses = new Set();
    for (let n = 0; n < TRIES; n += 1) {
      const path = make(n);
      const where = reaches(path, rules);
      if (where === "forum" || (where === "files" && (await site.ask(path)).reached)) calls += 1;
      const reply = await forum.answer(new Request(`${ORIGIN}${path}`, { headers: { "User-Agent": BROWSER, Accept: "text/html,*/*" }, redirect: "manual" }));
      await reply.arrayBuffer();
      await forum.finish();
      statuses.add(reply.status);
      rowsRead += forum.spent().rowsRead;
    }
    const mine = linked.filter(([path]) => test && (typeof test === "function" ? test(path) : test.test(path)));
    for (const [path] of mine) explained.add(path);
    rows.push({
      what, reachesTheForum: calls > 0, addressesFoundByFollowingLinks: mine.length, linksToThem: mine.reduce((sum, [, { pages }]) => sum + pages, 0),
      howManyCouldBeAskedFor: count, forumAnswers: [...statuses].join(" "), rowsReadARequest: round(rowsRead / TRIES), example: make(0),
    });
  }
  const amount = ({ howManyCouldBeAskedFor: count }) => (count === ENDLESS ? Infinity : count);
  const most = (a, b) => (amount(a) === amount(b) ? b.rowsReadARequest - a.rowsReadARequest : amount(b) - amount(a));
  const open = rows.filter(({ reachesTheForum }) => reachesTheForum);
  return {
    addressesFound: found.size,
    withAFile: [...found.values()].filter(({ where }) => where === "file").length,
    freeFilesOfTheApp: [...found.values()].filter(({ where }) => where === "free").length,
    landingOnTheForum: linked.length,
    byFollowingLinks: open.filter(({ addressesFoundByFollowingLinks: count }) => count).sort((a, b) => b.addressesFoundByFollowingLinks - a.addressesFoundByFollowingLinks || b.linksToThem - a.linksToThem),
    linkedButNotInAnyGroup: linked.map(([path]) => path).filter((path) => !explained.has(path)),
    onlyByGuessing: open.filter(({ addressesFoundByFollowingLinks: count }) => !count).sort(most),
    harmless: rows.filter(({ reachesTheForum }) => !reachesTheForum).map(({ what }) => what),
  };
}

// ---- the maker -----------------------------------------------------------------------------------------------------------------

/** What a complete new set costs, with `threads` threads. Lists of all threads grow with them. */
function fullSet({ list, counts, costs }, threads) {
  const growth = threads / counts.thread;
  const grows = { thread: growth, picture: growth };
  const all = { ...counts, picture: Math.min(4_000, Math.round(costs.picture.perThread * counts.thread)) };
  const pages = Object.fromEntries(Object.entries(all).map(([kind, count]) => [kind, Math.round(count * (grows[kind] ?? 1))]));
  if (pages.picture > 4_000) pages.picture = 4_000;
  const rows = Object.fromEntries(Object.entries(pages).map(([kind, count]) => [kind, Math.round(count * costs[kind].rowsRead * (kind === "sitemap" ? growth : 1))]));
  const rowsRead = Object.values(rows).reduce((sum, one) => sum + one, 0) + Math.round(list.rowsRead * growth);
  return { threads, pages, rowsReadByKind: rows, rowsRead, shareOfTheDaysRows: `${round(rowsRead / FREE.rowsReadADay * 100)}%` };
}

/** After one new reply: the pages pagesOf() in api/ready/publisher.js makes again (the sitemap waits for its hour). */
const afterAReply = ({ costs }) => Math.round(["home", "board", "thread"].reduce((sum, kind) => sum + costs[kind].rowsRead, 0) + 2 * costs.feed.rowsRead);

/** How many pages go when something of one member or thread changes. */
function dropsOf(files, { members, threads }) {
  const pages = new Map();
  for (const { page, mentions = [] } of files.values()) for (const mention of mentions) (pages.get(mention) ?? pages.set(mention, new Set()).get(mention)).add(page);
  const all = new Set([...files.values()].map(({ page }) => page)).size;
  const sizes = (keys) => {
    const found = keys.map((list) => new Set(list.flatMap((mention) => [...pages.get(mention) ?? []])).size).sort((a, b) => a - b);
    return { half: found[Math.floor(found.length / 2)], most: found.at(-1) };
  };
  return {
    pages: all,
    whenAMemberChanges: sizes(members.map(({ id, name }) => [memberMention(id), wordMention(name)])),
    byNameAlone: sizes(members.map(({ name }) => [wordMention(name)])),
    whenAThreadChanges: sizes(threads.map((id) => [id])),
  };
}

function makerReport(made, known, measured, larger) {
  const threads = measured.counts.thread;
  const isTooLong = new Set(made.tooLong);
  const sizes = known.threads.filter((id) => made.files.has(`/posts/${id}.html`) || isTooLong.has(`/posts/${id}`)).map((id) => ({ address: `/posts/${id}`, replies: known.repliesOf.get(id) ?? 0 }));
  const [without, withFile] = [true, false].map((wanted) => sizes.filter(({ address }) => isTooLong.has(address) === wanted).map(({ replies }) => replies));
  const pictures = made.asked.pictures / threads;
  const withPictures = (one) => ({ ...one, costs: { ...one.costs, picture: { ...one.costs.picture, perThread: pictures } } });
  const base = withPictures(measured);
  const big = larger && withPictures(larger);
  const doRequests = (pages) => pages + Math.ceil(pages / 60);
  const now = fullSet(base, base.counts.thread);
  const grown = fullSet(base, MOST_THREADS);
  const sumOf = ({ pages }) => Object.values(pages).reduce((sum, one) => sum + one, 0);
  const objectRowsAPage = made.objectRows.written / sumOf(now);
  return {
    madeHere: { pages: made.asked.pages, pictures: made.asked.pictures, seconds: round(made.seconds), msAPage: round(made.seconds * 1000 / made.asked.pages), looks: made.looks, publishes: made.publishes, objectRowsWritten: made.objectRows.written, problems: made.problems },
    byKind: measured.costs, oneCopyOfTheWorkerStarting: measured.coldStart,
    aCompleteSet: { now, grown: { ...grown, how: "calculated from this forum" }, ...(big ? { grownMeasured: { ...fullSet(big, big.counts.thread), how: "from pages made on a forum that big", byKind: big.costs } } : {}) },
    objectRequests: { now: doRequests(sumOf(now)), grown: doRequests(sumOf(grown)) },
    objectRowsWritten: { now: made.objectRows.written, grownAbout: Math.round(objectRowsAPage * sumOf(grown)) },
    rowsReadAfterOneNewReply: { now: afterAReply(measured), ...(larger ? { grownMeasured: afterAReply(larger) } : {}) },
    threadsTooLongToMake: { queriesInOneRun: MOST_QUERIES, threads: without.length, of: threads, fewestReplies: without.length ? Math.min(...without) : null, mostRepliesWithAFile: Math.max(...withFile), queriesForAllOfTheLongest: measured.costs["longest thread"].queries },
  };
}

// ---- all of it -----------------------------------------------------------------------------------------------------------------------

const MEANING = {
  measured: "every request to the files Worker went through workerd with the real files; X-Reached and the refusing Worker's own count say which ones came through to the forum",
  calculated: "which Worker an address reaches at all comes from the route patterns in ready/wrangler.toml, because wrangler dev ignores routes. A request for an address outside them is counted as a call to the forum without being sent",
  leftOut: "today's way runs without the browser check, the crawler budget and the rate limits: those turn requests away, but each one refused is still a request of the 100,000. Nothing here asks Cloudflare",
  onCloudflare: "an answer from a file runs no Worker and is free, without a limit. A request without a file runs the files Worker, which asks the forum's Worker over a service binding: that is ONE request of the day's 100,000 (https://developers.cloudflare.com/workers/platform/pricing/#service-bindings)",
};

export async function runCrowd({ threads, requests, seconds, missing, sample, larger }) {
  const work = mkdtempSync(join(tmpdir(), "forum-crowd-"));
  process.once("exit", () => rmSync(work, { recursive: true, force: true }));
  const rules = { routes: routesIn(readFileSync(join(ROOT, "ready/wrangler.toml"), "utf8")), free: freeIn(readFileSync(join(ROOT, "wrangler.toml"), "utf8")) };
  const file = join(work, "forum.sqlite");
  let site;
  try {
    say(`a made-up forum with ${threads} threads ...`);
    await makeForum(file, threads);
    say("its ready files, from the real publisher ...");
    const made = await makeFiles(file, join(work, "files"));
    const known = whatThereIs(file);
    say(`${made.up.size} files in ${round(made.seconds)} s. wrangler dev, with a forum that refuses everything ...`);
    site = await serveFiles(work, join(work, "files"));
    const { etags, result: everyAddress } = await checkEveryAddress(site, made);
    say(`${everyAddress.answeredWithTheSameBytes} of ${everyAddress.files} addresses answer with the publisher's bytes. following every link ...`);
    const counted = await countedForum(file, join(work, "d1-holes"));
    let found, attack;
    try {
      const database = new SqliteD1(file);
      const forum = forumWorker(database);
      found = await followLinks(site, forum.answer, rules);
      await forum.finish();
      database.close();
      attack = await lookForHoles(site, counted, known, { noFile: made.tooLong, withFile: known.threads.filter((id) => etags.has(`/posts/${id}`)) }, found, rules);
    } finally {
      await counted.dispose();
    }
    const everyLink = [...found].filter(([, { where }]) => where !== "free").map(([path]) => path);
    const replies = (address) => known.repliesOf.get(Number(address.slice("/posts/".length))) ?? 0;
    const addresses = [...made.tooLong, ...etags.keys()].sort((a, b) => replies(b) - replies(a));
    const plan = (amount) => crowd({ requests: amount, missing, everyLink, addresses, etags, rules });
    say(`${everyLink.length} addresses to follow, ${attack.landingOnTheForum} of them without a file. ${requests} requests ...`);
    const { result: withFiles, reached } = await replay(site, plan(requests), rules, seconds);
    say(`${withFiles.requests} requests: ${withFiles.forumCallsPer1000} forum calls per 1,000. the same crowd without files (${sample} requests) ...`);
    const today = await todaysWay(file, join(work, "d1-today"), plan(sample), rules);
    say("what making the pages costs ...");
    // What the forum would read for the requests that did come through, on a day it answers.
    const cost = await rowsOf(file, join(work, "d1-through"), reached);
    const measured = await costOfMaking(file, join(work, "d1-maker"), 60);
    let grown = null;
    if (larger) {
      const big = join(work, "larger.sqlite");
      await makeForum(big, larger);
      grown = await costOfMaking(big, join(work, "d1-larger"), 60);
    }
    say("hiding a post ...");
    const hidden = await hideOne(site, made, known.openings);
    made.close();
    const forumCalls = withFiles.forumByServiceBinding + withFiles.forumDirectly;
    return {
      short: {
        requests: withFiles.requests, reachedTheForumWorker: forumCalls,
        d1RowsRead: cost.requests ? Math.round(cost.rowsRead / cost.requests * forumCalls) : 0, d1RowsReadFrom: `${cost.requests} of those requests`,
        rowsReadToday: Math.round(today.rowsReadPer1000 / 1000 * withFiles.requests), rowsReadTodayFrom: `${today.requests} of the same requests`,
        addressesThatOpenWithTheWorkerRefusingEverything: everyAddress.answeredWithTheSameBytes, addressesWithAFile: everyAddress.files, publicAddressesWithoutAFile: everyAddress.publicAddressesWithoutAFile,
        msFromHidingToEveryCopyGone: hidden.servedMs, hiding: hidden,
        stillReachTheWorker: { byFollowingLinks: attack.byFollowingLinks, onlyByGuessing: attack.onlyByGuessing },
      },
      when: new Date().toISOString(), asked: { threads, requests, seconds, missing, sample, larger }, meaning: MEANING,
      forum: { threads: known.threads.length, replies: known.replies.length, members: known.members.length, files: everyAddress.files, averageKB: round([...made.up.values()].reduce((sum, { body }) => sum + body.length, 0) / made.up.size / 1024) },
      everyAddress, crowd: { withReadyFiles: withFiles, today }, attack,
      filesNoRouteLeadsTo: [...etags.keys()].filter((address) => reaches(address, rules) !== "files"),
      maker: makerReport(made, known, measured, grown), dropped: dropsOf(made.files, known), freePlan: FREE,
    };
  } finally {
    site?.stop();
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    threads: { type: "string", default: "2000" }, requests: { type: "string", default: "20000" }, seconds: { type: "string", default: "3600" },
    missing: { type: "string", default: "1" }, sample: { type: "string", default: "500" }, larger: { type: "string", default: "0" }, save: { type: "string" },
  } });
  const { save, ...numbers } = values;
  // So that what this started, and its folder, go too.
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit(1));
  const options = Object.fromEntries(Object.entries(numbers).map(([name, value]) => [name, Number(value)]));
  if (Object.values(options).some((value) => !Number.isFinite(value) || value < 0) || options.threads < 100) throw new Error("give numbers from 0 up, and at least 100 threads");
  const result = await runCrowd(options);
  const text = JSON.stringify(result, null, 2);
  if (save) {
    mkdirSync(dirname(save), { recursive: true });
    writeFileSync(save, text + "\n");
  }
  process.stdout.write(text + "\n");
  const isRight = !result.everyAddress.wrong.length && !result.crowd.withReadyFiles.surprises.length;
  if (!isRight) say("NOT right: an address that has a file didn't answer from it (everyAddress.wrong, surprises)");
  process.exit(isRight ? 0 : 1);
}
