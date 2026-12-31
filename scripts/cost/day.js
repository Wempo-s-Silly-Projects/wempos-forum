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

// A whole day on a big forum, replayed against the real Worker on a local D1
// that counts rows as Cloudflare bills them. It answers one question: does a
// normal day fit the free plan? Never touches the live or beta site.
//
// Usage: node scripts/cost/day.js [forum.sqlite] [--members 500] [--places 4] [--polls 1] [--json file]
//   forum.sqlite  from seed-forum.js --scale prod; made up when left out
//   --members     how many different members come by, 20 minutes each
//   --places      how many Cloudflare data centres they come through: the
//                 shared copies live in one data centre only
//   --polls       1 (default): tabs poll, as on the live site; 0: they have
//                 the live connection
//
//   --json        also keep the numbers in this file
//
// The requests of a visit were counted in a real browser (2026-12-31). It takes
// a few minutes, and exits with 1 when the day goes over a limit.
import { mkdtempSync, copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { createSession } from "../../api/core/auth.js";
import { SqliteD1 } from "../../deploy/host/sqlite-d1.js";
import { startCostForum } from "./cost-forum.js";
import { REPO_ROOT } from "./route-budget.js";
import { moduleIds, SCALES, seedForum } from "./seed-forum.js";

export const FREE_PLAN_DAY = Object.freeze({ requests: 100_000, rowsRead: 5_000_000, rowsWritten: 100_000 });
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const AWAKE = 16 * 60 * MINUTE; // when people come by
const VISIT_MINUTES = 20;
const PAGES_PER_VISIT = 5;
const VERSION_MINUTES = 5; // how often a tab asks for a newer build
const FIRST_MEMBER = 30; // past the staff and the banned ones
// Off on beta and the live site; the made-up forum has every module on.
const LIKE_THE_SITE = { MODULE_LOOKOUT: "off" };
const HTML = { Accept: "text/html" };
// What the members and guests do besides reading, over the whole day.
const EVENTS = { reply: 100, thread: 20, react: 150, edit: 10, remove: 3, profile: 100, search: 50, leaderboard: 25, directory: 25, about: 10, rewind: 5, showcase: 10 };
const GUESTS_PER_MEMBER = 1;
const ROBOT_READS = 500;

function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

/** Sessions for `count` members, written into the forum before it opens. */
async function signIn(file, count) {
  const sqlite = new DatabaseSync(file);
  const ids = sqlite.prepare("SELECT id FROM users u WHERE role = 'member' AND id >= ? AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = u.id) ORDER BY id LIMIT ?")
    .all(FIRST_MEMBER, count).map(({ id }) => Number(id));
  sqlite.close();
  const database = new SqliteD1(file);
  const members = [];
  for (const id of ids) {
    const { setCookie, csrfToken } = await createSession(new Request("https://wempos-forum.com"), { FORUM_DB: database }, id);
    members.push({ id, name: "member" + id, cookie: setCookie.split(";")[0], csrfToken });
  }
  database.sqlite.exec("PRAGMA journal_mode = DELETE");
  database.sqlite.close();
  return members;
}

/** Cloudflare's cache, one per data centre, on the replay's own clock. */
function fakeCaches() {
  const places = new Map();
  let here = 0;
  const shelf = () => places.get(here) ?? places.set(here, new Map()).get(here);
  const store = {
    async match(request) {
      const copy = shelf().get(request.url);
      return copy && copy.until > Date.now() ? new Response(copy.body) : undefined;
    },
    async put(request, response) {
      const seconds = Number(/max-age=(\d+)/.exec(response.headers.get("Cache-Control") ?? "")?.[1] ?? 0);
      shelf().set(request.url, { body: await response.text(), until: Date.now() + seconds * 1000 });
    },
    async delete(request) { return shelf().delete(request.url); },
  };
  return { caches: { default: store }, go: (place) => { here = place; } };
}

/** Everything that happens, in order: [{ at, what, who, post, chance }]. */
export function planDay({ members, roots, polls }, random = randomFrom(4242)) {
  const plan = [];
  const add = (at, what, more = {}) => { plan.push({ at, what, chance: random(), ...more }); };
  const newest = roots.slice(-600).reverse();
  const popular = () => newest[Math.floor(random() ** 3 * newest.length)];
  const any = () => roots[Math.floor(random() * roots.length)];
  for (const who of members) {
    const start = random() * (AWAKE - VISIT_MINUTES * MINUTE);
    add(start, random() < 0.7 ? "open home" : "open thread", { who, post: popular() });
    for (let page = 1; page < PAGES_PER_VISIT; page += 1) {
      add(start + (page * VISIT_MINUTES * MINUTE) / PAGES_PER_VISIT, page % 3 === 0 ? "go home" : "go to thread", { who, post: popular() });
    }
    add(start + MINUTE / 2, "alerts", { who });
    if (!polls) continue;
    add(start + 1000, "heartbeat", { who });
    for (let minute = 1; minute <= VISIT_MINUTES; minute += 1) {
      add(start + minute * MINUTE, "heartbeat", { who });
      if (minute % VERSION_MINUTES === 0) add(start + minute * MINUTE + 1, "version", { who });
    }
  }
  for (let i = 0; i < members.length * GUESTS_PER_MEMBER; i += 1) add(random() * AWAKE, random() < 0.4 ? "guest home" : "guest thread", { post: random() < 0.5 ? popular() : any() });
  for (let i = 0; i < ROBOT_READS; i += 1) add(random() * DAY, "robot thread", { post: any() });
  for (const [what, times] of Object.entries(EVENTS)) {
    for (let i = 0; i < times; i += 1) add(random() * AWAKE, what, { who: members[Math.floor(random() * members.length)], post: popular() });
  }
  for (let minute = 0; minute < 1440; minute += 1) add(minute * MINUTE, "every minute");
  return plan.sort((a, b) => a.at - b.at);
}

// What each thing asks the Worker for: [method, path, body?, headers?].
const page = (path) => ["GET", path, undefined, HTML];
const get = (path) => ["GET", path];
const SESSION = get("/api/session");
const DIRECTORY_VIEWS = ["", "?order=posts", "?period=month", "?period=week", "?page=1"];
const PERIODS = ["all", "month", "year"];
const pickFrom = (list, chance) => list[Math.floor(chance * list.length)];
const ASKS = {
  "open home": () => [page("/"), get("/sw.js"), get("/api/setup/status")],
  "open thread": ({ post }) => [page(`/posts/${post}`), get("/sw.js")],
  "go home": () => [SESSION, get("/api/posts"), get("/api/setup/status")],
  "go to thread": ({ post }) => [SESSION, get(`/api/posts/${post}`), get(`/api/posts/${post}/tags`), get("/api/tags")],
  "guest home": () => [page("/"), get("/sw.js"), get("/api/setup/status"), get("/api/presence")],
  "guest thread": ({ post }) => [page(`/posts/${post}`), get("/sw.js"), get("/api/presence")],
  "robot thread": ({ post }) => [page(`/posts/${post}`)],
  alerts: () => [SESSION, get("/api/me/notifications")],
  heartbeat: () => [["POST", "/api/presence", { roster: true }]],
  version: () => [get("/api/version")],
  profile: ({ post }) => [SESSION, get(`/api/users/user${10 + (post % 4000)}`), get(`/api/users/${11 + (post % 4000)}/threads`), get(`/api/users/${11 + (post % 4000)}/wall`)],
  search: ({ chance }) => [SESSION, get("/api/search?q=" + pickFrom(["texture", "map", "server", "lag patch"], chance))],
  leaderboard: ({ chance }) => [SESSION, get("/api/leaderboard?period=" + pickFrom(PERIODS, chance))],
  directory: ({ chance }) => [SESSION, get("/api/user-directory" + pickFrom(DIRECTORY_VIEWS, chance))],
  about: () => [SESSION, get("/api/about")],
  rewind: () => [SESSION, get("/api/me/rewind")],
  showcase: () => [SESSION, get("/api/traditions/showcase")],
  reply: ({ post, chance }) => [["POST", `/api/posts/${post}/replies`, { body: "a reply from the replayed day " + chance }]],
  thread: ({ chance }) => [["POST", "/api/posts", { board: "general", body: "a post from the replayed day " + chance }]],
  react: ({ post }) => [["PUT", `/api/posts/${post}/reaction`, { value: "like" }]],
};

const ROBOT_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

function newTally() {
  const totals = {};
  return {
    totals,
    add(name, { rowsRead, rowsWritten }, status = "") {
      const was = totals[name] ?? { requests: 0, rowsRead: 0, rowsWritten: 0, most: 0, statuses: {} };
      totals[name] = {
        requests: was.requests + (status === "" ? 0 : 1), rowsRead: was.rowsRead + rowsRead,
        rowsWritten: was.rowsWritten + rowsWritten, most: Math.max(was.most, rowsRead),
        statuses: { ...was.statuses, [status]: (was.statuses[status] ?? 0) + 1 },
      };
    },
  };
}

/** Replays the day: { totals: { what: { requests, rowsRead, rowsWritten, most, statuses } }, sum }. */
export async function replayDay(file, workDir, { members: count = 500, places = 4, polls = true, bindings = {}, log } = {}) {
  const members = await signIn(file, count);
  const { caches, go } = fakeCaches();
  const realNow = Date.now;
  const hadCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const begin = realNow();
  let clock = begin;
  Date.now = () => clock;
  Object.defineProperty(globalThis, "caches", { value: caches, configurable: true, writable: true });
  const forum = await startCostForum(REPO_ROOT, file, workDir, { bindings: { VERSION: "day", COMMIT_SHA: "day", ...LIKE_THE_SITE, ...bindings }, log });
  const tally = newTally();
  const mine = [];
  try {
    const roots = forum.meta.roots;
    const send = async (event, [method, path, body, headers = {}]) => {
      const { who } = event;
      go((who?.id ?? event.post) % places);
      const isRobot = event.what === "robot thread";
      return forum.ask(path, { method, ...(body ? { body: JSON.stringify(body) } : {}), headers: {
        "CF-Connecting-IP": "192.0.2." + ((who?.id ?? event.post) % 250), ...headers,
        ...(isRobot ? { "User-Agent": ROBOT_UA } : {}), ...(who ? { Cookie: who.cookie } : {}),
        ...(body || method !== "GET" ? { "Content-Type": "application/json", Origin: "https://wempos-forum.com", "X-CSRF-Token": who?.csrfToken ?? "" } : {}),
      } });
    };
    for (const event of planDay({ members, roots, polls })) {
      clock = begin + event.at;
      if (event.what === "every minute") {
        tally.add(event.what, await forum.tick("* * * * *", clock));
        continue;
      }
      const own = event.what === "edit" || event.what === "remove" ? mine.pop() : null;
      const asks = own ? [[event.what === "edit" ? "PATCH" : "DELETE", `/api/posts/${own.id}`, event.what === "edit" ? { body: "edited " + event.chance } : undefined]] : ASKS[event.what]?.(event) ?? [];
      for (const ask of asks) {
        const answer = await send(own ? { ...event, who: own.who } : event, ask);
        const isShell = ask[3] === HTML;
        const name = ask[0] + " " + (isShell ? "page " : "") + new URL(ask[1], "https://forum.test").pathname.replace(/\/\d+/g, "/:id").replace(/\/user\d+/, "/:name");
        tally.add((event.who ? "" : event.what.split(" ")[0] + " ") + name, answer.cost, answer.status);
        if (answer.status === 201 && (event.what === "reply" || event.what === "thread")) mine.push({ who: event.who, id: JSON.parse(answer.body).id });
      }
    }
  } finally {
    await forum.dispose();
    Date.now = realNow;
    if (hadCaches) Object.defineProperty(globalThis, "caches", hadCaches);
    else delete globalThis.caches;
  }
  const all = Object.values(tally.totals);
  const sum = Object.fromEntries(["requests", "rowsRead", "rowsWritten"].map((key) => [key, all.reduce((total, one) => total + one[key], 0)]));
  return { totals: tally.totals, sum };
}

function printDay({ totals, sum }) {
  const n = (value, width) => value.toLocaleString("en-US").padStart(width);
  console.log("what".padEnd(48) + "requests".padStart(10) + "rows read".padStart(13) + "most".padStart(12) + "written".padStart(10));
  for (const [name, one] of Object.entries(totals).sort(([, a], [, b]) => b.rowsRead - a.rowsRead)) {
    const odd = Object.keys(one.statuses).filter((status) => status && !/^20\d$/.test(status)).map((status) => `${status}:${one.statuses[status]}`).join(" ");
    console.log(name.padEnd(48) + n(one.requests, 10) + n(one.rowsRead, 13) + n(one.most, 12) + n(one.rowsWritten, 10) + (odd && "  " + odd));
  }
  for (const [key, limit] of Object.entries(FREE_PLAN_DAY)) console.log(`${key}: ${n(sum[key], 0)} of ${n(limit, 0)} (${Math.round((sum[key] / limit) * 100)}%)`);
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { members: { type: "string", default: "500" }, places: { type: "string", default: "4" }, polls: { type: "string", default: "1" }, json: { type: "string" } } });
  const dir = mkdtempSync(join(tmpdir(), "forum-day-"));
  try {
    const file = join(dir, "forum.sqlite");
    if (positionals[0]) {
      copyFileSync(positionals[0], file);
      writeFileSync(file + ".viewers.json", readFileSync(positionals[0] + ".viewers.json"));
    } else await seedForum(file, SCALES.prod, await moduleIds());
    const day = await replayDay(file, join(dir, "work"), { members: Number(values.members), places: Number(values.places), polls: values.polls !== "0" });
    printDay(day);
    if (values.json) writeFileSync(values.json, JSON.stringify(day, null, 1));
    if (Object.entries(FREE_PLAN_DAY).some(([key, limit]) => day.sum[key] > limit)) process.exitCode = 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
