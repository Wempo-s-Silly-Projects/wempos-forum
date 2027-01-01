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

import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { afterEach, test } from "node:test";
import { createClient } from "@libsql/client";
import worker from "../worker.js";
import { createSession } from "../api/core/auth.js";
import { isAutoMaintenanceActive, recordMaintenanceHealth } from "../api/core/auto-maintenance.js";
import { LibsqlForumDb } from "../api/core/db-libsql.js";
import { setMaintenanceCache } from "../api/core/maintenance-state.js";
import { parseUsage, runTursoUsageGuard } from "../api/core/turso-usage.js";
import { runScheduledJobs } from "../api/scheduled.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const [OWNER, ADMIN, MEMBER] = [1, 2, 3];

// The switch is cached for two seconds, longer than a test takes.
afterEach(() => setMaintenanceCache(false));

const files = (missing = []) => ({
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    if (missing.includes(pathname)) return new Response("gone", { status: 404 });
    const type = pathname.endsWith(".js") ? "text/javascript" : "text/html";
    return new Response("file " + pathname, { headers: { "Content-Type": type } });
  },
});

async function forum(vars = {}) {
  const env = testEnv({ ASSETS: files(), ...vars });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [id, name, role] of [[OWNER, "Olu", "admin"], [ADMIN, "Mia", "moderator"], [MEMBER, "Ann", "member"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled) VALUES (?, ?, ?, 's', 'h', ?, ?, ?)",
      id, name, name.toLowerCase(), NOW, role, role === "member" ? 0 : 1);
  }
  const as = async (userId) => {
    const { setCookie, csrfToken } = await createSession(new Request(ORIGIN), env, userId);
    const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken };
    return (path, method = "GET", body = undefined) =>
      worker.fetch(new Request(ORIGIN + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
  };
  return { env, run, as };
}

test("only the owner flips the switch, and then only the owner gets in", async () => {
  const { as } = await forum();
  const [owner, admin, member, guest] = await Promise.all([OWNER, ADMIN, MEMBER, null].map(as));
  const path = "/api/admin/maintenance";
  assert.equal((await admin(path, "PUT", { enabled: true })).status, 403);
  assert.equal((await owner(path, "PUT", { enabled: "yes" })).status, 400);
  assert.equal((await owner(path, "PUT", { enabled: true, extra: 1 })).status, 400);
  assert.deepEqual(await (await owner(path, "PUT", { enabled: true })).json(), { saved: true, enabled: true });
  assert.deepEqual(await (await owner(path)).json(), { enabled: true });
  for (const who of [admin, member]) {
    const refused = await who("/api/users/ann");
    assert.deepEqual([refused.status, refused.headers.get("Retry-After"), (await refused.json()).code], [503, "60", "maintenance_mode"]);
  }
  assert.equal((await owner("/api/users/ann")).status, 200);
  // The sign-in form and the legal pages can't draw without these.
  for (const who of [member, guest]) {
    for (const read of ["/api/session", "/api/setup/status", "/api/legal/terms", "/api/legal/privacy", "/api/legal/copyright", "/api/legal/take-it-down"]) {
      assert.equal((await who(read)).status, 200, read);
    }
  }
  assert.equal((await member("/api/take-it-down", "POST", {})).status, 400, "the takedown form is read, not turned away");
  assert.equal((await guest("/api/users/ann")).status, 503);
  assert.equal((await guest("/api/auth/register", "POST", { username: "newbie" })).status, 503, "nobody signs up meanwhile");
  assert.equal((await guest("/mcp")).status, 503);
  assert.equal((await guest("/c/general/feed.xml")).status, 503);
  assert.equal((await guest("/api/version")).status, 200);
  await owner(path, "PUT", { enabled: false });
  assert.equal((await member("/api/users/ann")).status, 200);
});

test("with the switch on, visitors get the maintenance page and the owner's way in stays open", async () => {
  const { as } = await forum();
  const [owner, member, guest] = await Promise.all([OWNER, MEMBER, null].map(as));
  const read = async (who, path) => {
    const page = await who(path);
    return [page.status, await page.text() === "file /maintenance.html"];
  };
  await owner("/api/admin/maintenance", "PUT", { enabled: true });
  for (const who of [guest, member]) {
    for (const path of ["/", "/posts/1", "/?settings"]) assert.deepEqual(await read(who, path), [503, true], path);
    for (const path of ["/signin", "/recover-owner", "/admin", "/privacy", "/take-it-down"]) assert.deepEqual(await read(who, path), [200, false], path);
    assert.deepEqual(await read(who, "/no/such/page"), [404, false]);
    assert.deepEqual(await read(who, "/offline.html"), [200, false], "the browser keeps a copy of this one");
    assert.equal((await who("/maintenance.js")).status, 200);
  }
  assert.equal((await guest("/")).headers.get("Retry-After"), "300");
  assert.deepEqual(await read(owner, "/"), [200, false]);
  await owner("/api/admin/maintenance", "PUT", { enabled: false });
  assert.deepEqual(await read(guest, "/"), [200, false]);
});

test("with the switch on, programs don't get the pages either", async () => {
  const { env, run, as } = await forum();
  run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (1, ?, NULL, 'the post itself', 1)", MEMBER);
  const [owner, guest] = await Promise.all([OWNER, null].map(as));
  const ask = async (path, accept) => {
    const answer = await worker.fetch(new Request(ORIGIN + path, { headers: { Accept: accept } }), env, {});
    return [answer.status, (await answer.text()).includes("the post itself")];
  };
  assert.deepEqual(await ask("/posts/1", "text/markdown"), [200, true]);
  await owner("/api/admin/maintenance", "PUT", { enabled: true });
  for (const type of ["text/markdown", "application/activity+json"]) {
    for (const path of ["/", "/c/general", "/posts/1", "/users/ann"]) assert.deepEqual(await ask(path, type), [503, false], `${path} as ${type}`);
  }
  for (const path of ["/sitemap.xml", "/ap/p/1", "/ap/inbox", "/nodeinfo/2.1", "/.well-known/webfinger", "/.well-known/nodeinfo"]) {
    assert.equal((await guest(path)).status, 503, path);
  }
  // Nothing from the forum in it, and a crawler that can't read this one may stay away for good.
  assert.equal((await guest("/robots.txt")).status, 200);
  await owner("/api/admin/maintenance", "PUT", { enabled: false });
  assert.deepEqual(await ask("/posts/1", "text/markdown"), [200, true]);
});

test("three failed checks put the page up and three good ones take it down", async () => {
  const { env, as } = await forum();
  const guest = await as(null);
  const check = async (healthy) => (await recordMaintenanceHealth(env, healthy)).active;
  assert.deepEqual([await check(false), await check(false), await check(true)], [false, false, false]);
  assert.deepEqual([await check(false), await check(false), await check(false)], [false, false, true]);
  const page = await guest("/p/1");
  assert.deepEqual([page.status, page.headers.get("Retry-After"), await page.text()], [503, "300", "file /maintenance.html"]);
  assert.deepEqual((await (await guest("/api/version")).json()).scene, "upkeep");
  const asked = new Request(ORIGIN + "/api/version", { headers: { Accept: "application/problem+json" } });
  const problem = await worker.fetch(asked, env, {});
  assert.deepEqual([problem.headers.get("Content-Type").split(";")[0], problem.headers.get("Vary"), (await problem.json()).retry_after], ["application/problem+json", "Accept", 300]);
  assert.deepEqual([await check(true), await check(false), await check(true), await check(true)], [true, true, true, true]);
  assert.equal(await check(true), false);
  assert.equal(await isAutoMaintenanceActive(env), false);
});

test("the maintenance page still loads its own files, and works without any", async () => {
  const { as, env } = await forum({ MAINTENANCE_MODE: "moving" });
  const guest = await as(null);
  const locale = await guest("/locales/pt-BR.json");
  assert.deepEqual([locale.status, await locale.text()], [200, "file /locales/pt-BR.json"]);
  assert.equal((await guest("/js/app.js")).status, 503);
  const music = await guest("/img/maintenance-music.mp3");
  assert.deepEqual([music.status, await music.text()], [200, "file /img/maintenance-music.mp3"]);
  assert.equal((await guest("/img/something-else.mp3")).status, 503);
  // The picture in the browser's tab: let through, and allowed by the page's own rules.
  for (const icon of ["/icons/icon.svg", "/icons/icon-192.png"]) assert.equal((await guest(icon)).status, 200, icon);
  assert.match((await guest("/")).headers.get("Content-Security-Policy"), /img-src 'self'/);
  env.ASSETS = files(["/maintenance.html"]);
  const plain = await guest("/");
  assert.equal(plain.status, 503);
  assert.match(plain.headers.get("Content-Type"), /text\/html/);
  assert.match(await plain.text(), /down for maintenance/);
});

test("the maintenance music is there, and small enough for a phone", async () => {
  const { size } = await stat(new URL("../public/img/maintenance-music.mp3", import.meta.url));
  assert.ok(size > 0 && size < 2_000_000, `${size} bytes`);
});

test("the minute tick checks health; the daily run cleans up and counts no second check", async () => {
  const { env, run } = await forum();
  run("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES ('t', ?, 'reset', 1, 2)", MEMBER);
  const answer = async () => new Response("{}");
  const look = () => ({ ...env.FORUM_DB.prepare("SELECT (SELECT COUNT(*) FROM email_tokens) AS links, (SELECT failure_streak FROM automatic_maintenance_state) AS failures").runSync().results[0] });
  await runScheduledJobs("* * * * *", env, answer);
  assert.deepEqual(look(), { links: 1, failures: 0 });
  env.ASSETS = files(["/js/app.js"]);
  await runScheduledJobs("* * * * *", env, answer);
  assert.deepEqual(look(), { links: 1, failures: 1 });
  await runScheduledJobs("17 3 * * *", env, answer);
  assert.deepEqual(look(), { links: 0, failures: 1 }, "the minute cron just checked");
  run("UPDATE automatic_maintenance_state SET last_checked_at = '2026-01-01T00:00:00.000Z'");
  await runScheduledJobs("17 3 * * *", env, answer);
  assert.equal(look().failures, 2, "a copy with only the daily cron is still checked");
});

test("a broken job doesn't stop the ones after it", async () => {
  const { env, run } = await forum();
  run("DROP TABLE email_sends");
  // By hand, with no cron name: everything runs.
  await runScheduledJobs(undefined, env, async () => new Response("{}"));
  assert.ok(env.FORUM_DB.prepare("SELECT last_checked_at FROM automatic_maintenance_state").runSync().results[0].last_checked_at);
});

const MINUTE_JOBS = {
  "post timers": {
    asks: "SELECT key, value FROM site_settings WHERE key >= 'topic_timer.'",
    waiting: [`INSERT INTO site_settings (key, value, updated_at) VALUES ('topic_timer.1.close', '{"at":${NOW - 60},"setBy":1,"setAt":1}', 1)`],
    notYet: [`INSERT INTO site_settings (key, value, updated_at) VALUES ('topic_timer.1.close', '{"at":${NOW + 900},"setBy":1,"setAt":1}', 1)`],
  },
  "bookmark reminders": {
    asks: "SELECT user_id, post_id, remind_at FROM bookmark_reminders",
    waiting: [`INSERT INTO bookmark_reminders (user_id, post_id, remind_at, set_at) VALUES (${MEMBER}, 1, ${NOW - 60}, 1)`],
    notYet: [`INSERT INTO bookmark_reminders (user_id, post_id, remind_at, set_at) VALUES (${MEMBER}, 1, ${NOW + 900}, 1)`],
  },
  lookout: {
    asks: "SELECT enabled FROM instance_modules WHERE id = ?",
    waiting: ["INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('lookout', 1, 1) ON CONFLICT (id) DO UPDATE SET enabled = 1"],
    notYet: ["INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('lookout', 0, 1) ON CONFLICT (id) DO UPDATE SET enabled = 0"],
  },
  "community import": {
    asks: "FROM import_jobs WHERE status IN ('scanning', 'importing')",
    waiting: ["INSERT INTO import_jobs (source, status, created_at, updated_at) VALUES ('discord', 'scanning', 1, 1)"],
    // An upload that's still coming in isn't work for the timer.
    notYet: ["INSERT INTO import_jobs (source, status, created_at, updated_at) VALUES ('phpbb', 'scanning', 1, 1)"],
  },
};

/** One minute tick: which of the four asked for their work, and how often all of them were asked at once. */
async function minuteTick({ env }) {
  const asked = [];
  const database = env.FORUM_DB;
  const { prepare } = database;
  database.prepare = (sql) => {
    asked.push(sql);
    return prepare.call(database, sql);
  };
  await runScheduledJobs("* * * * *", env, async () => new Response("{}"));
  database.prepare = prepare;
  const together = asked.filter((sql) => sql.includes("bookmark_reminders") && sql.includes("import_jobs"));
  const alone = asked.filter((sql) => !together.includes(sql));
  return { together: together.length, ran: Object.keys(MINUTE_JOBS).filter((name) => alone.some((sql) => sql.includes(MINUTE_JOBS[name].asks))) };
}

async function minuteForum(statements) {
  const site = await forum();
  site.run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (1, ?, NULL, 'hello', 1)", MEMBER);
  for (const sql of statements) site.run(sql);
  return site;
}

test("a quiet minute asks once for timers, reminders, Lookout and the import together", async () => {
  const site = await minuteForum(Object.values(MINUTE_JOBS).flatMap(({ notYet }) => notYet));
  assert.deepEqual(await minuteTick(site), { together: 1, ran: [] });
});

for (const [name, { waiting }] of Object.entries(MINUTE_JOBS)) {
  test(`${name}: work that's waiting gets done, and only that job runs`, async () => {
    assert.deepEqual(await minuteTick(await minuteForum(waiting)), { together: 1, ran: [name] });
  });
}

test("when that one question breaks, every job looks for itself", async () => {
  const site = await minuteForum(MINUTE_JOBS["post timers"].waiting);
  site.run("INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('topic-timers', 1, 1) ON CONFLICT (id) DO UPDATE SET enabled = 1");
  site.run("DROP TABLE import_jobs");
  assert.deepEqual((await minuteTick(site)).ran, Object.keys(MINUTE_JOBS));
  assert.equal(site.env.FORUM_DB.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'topic_timer.%'").runSync().results[0].n, 0, "the due timer was still handled");
});

test("requests to Turso share one maintenance read", async () => {
  const { env: onD1 } = await forum();
  const { sql } = onD1.FORUM_DB.prepare("SELECT sql FROM sqlite_master WHERE name = 'automatic_maintenance_state'").runSync().results[0];
  const turso = new LibsqlForumDb(createClient({ url: ":memory:", intMode: "number" }));
  await turso.exec(sql + "; INSERT INTO automatic_maintenance_state (id, active) VALUES (1, 0)");
  const before = turso.roundTrips;
  for (let i = 0; i < 5; i++) assert.equal(await isAutoMaintenanceActive({ FORUM_DB: LibsqlForumDb.requestView(turso) }), false);
  assert.equal(turso.roundTrips - before, 1);
});

test("the usage guard holds at 95%, lets go below 90%, and never guesses", async () => {
  const { env: onD1 } = await forum();
  const { sql } = onD1.FORUM_DB.prepare("SELECT sql FROM sqlite_master WHERE name = 'automatic_maintenance_state'").runSync().results[0];
  const turso = new LibsqlForumDb(createClient({ url: ":memory:", intMode: "number" }));
  await turso.exec(sql + "; INSERT INTO automatic_maintenance_state (id, active) VALUES (1, 0)");
  const keys = { TURSO_PLATFORM_TOKEN: "t", TURSO_ORG: "o" };
  // What a cron run gets from withRequestDb(): a request handle, no URL.
  const env = { ...keys, FORUM_DB: LibsqlForumDb.requestView(turso), TURSO_DATABASE_URL: undefined };
  const guard = (rowsWritten, status = 200) => runTursoUsageGuard(env,
    async () => new Response(JSON.stringify({ usage: { rows_read: 1, rows_written: rowsWritten } }), { status }));
  const outcomes = [];
  for (const written of [1e6, 8e6, 9.5e6, 9.2e6]) outcomes.push([await guard(written), await isAutoMaintenanceActive(env)]);
  outcomes.push([await guard(1, 500), await isAutoMaintenanceActive(env)], [await guard(1), await isAutoMaintenanceActive(env)]);
  assert.deepEqual(outcomes, [["ok", false], ["warn", false], ["hold", true], ["warn", true], ["unknown", true], ["ok", false]]);
  assert.equal(await runTursoUsageGuard({ ...onD1, ...keys }), "off");
  assert.equal(parseUsage({ anything: 1 }), null);
});

test("a calm forum's health check is written every five minutes, anything else at once", async () => {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const start = Date.parse("2026-12-26T12:00:00Z");
  const checked = async (healthy, seconds) => Date.parse((await recordMaintenanceHealth(env, healthy, start + seconds * 1000)).lastCheckedAt) - start;
  assert.deepEqual([await checked(true, 0), await checked(true, 60), await checked(true, 299), await checked(true, 300)], [0, 0, 0, 300_000]);
  assert.equal(await checked(false, 301), 301_000);
  assert.equal(await checked(true, 302), 302_000, "a good check after a bad one clears the streak");
  for (const seconds of [310, 320, 330]) await checked(false, seconds);
  assert.equal(await checked(true, 340), 340_000, "and the way back up is counted check by check");
});
