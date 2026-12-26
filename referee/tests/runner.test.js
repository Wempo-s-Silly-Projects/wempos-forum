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

/* global process */
// Plays a tiny made-up build through the real runner process.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readJsonLines } from "../lib/lines.js";
import { nextPagePath } from "../lib/runner.js";

const RUNNER = resolve(import.meta.dirname, "../lib/runner.js");

// Remembers its switch for two seconds, like the forum's maintenance state,
// and has an insert that is ignored but still uses up an id.
const WORKER = `
let cached = null, at = 0;
const read = async (env) => {
  if (cached === null || Date.now() - at >= 2000) { cached = (await env.FORUM_DB.prepare("SELECT value FROM switches").first()).value; at = Date.now(); }
  return cached;
};
export default { async scheduled(event, env) {
  await env.FORUM_DB.prepare("INSERT INTO things (name) VALUES (?)").bind(event.cron + " at " + event.scheduledTime).run();
}, async fetch(request, env, ctx) {
  const path = new URL(request.url).pathname;
  if (path === "/place") return Response.json(request.cf);
  if (path === "/slow") { ctx.waitUntil(new Promise((done) => setTimeout(done, 20)).then(() => env.FORUM_DB.prepare("INSERT INTO things (name) VALUES (?)").bind("done at " + Date.now()).run())); return new Response(null, { status: 204 }); }
  if (path === "/flip") { await env.FORUM_DB.prepare("UPDATE switches SET value = 'on'").run(); cached = "on"; at = Date.now(); }
  if (path === "/add") return Response.json(await env.FORUM_DB.prepare("INSERT INTO things (name) VALUES ('new') RETURNING id").first());
  if (path === "/again") await env.FORUM_DB.prepare("INSERT OR IGNORE INTO things (name) VALUES ('taken')").run();
  if (path === "/hop") return new Response(null, { status: 302, headers: { Location: "/landed?x=1", "Set-Cookie": "hop=secret; Path=/" } });
  if (path === "/landed") return Response.json({ cookie: request.headers.get("Cookie") });
  if (path === "/edge") {
    const hit = await caches.default.match(request.url);
    if (hit) return hit;
    const fresh = Response.json({ built: Date.now() }, { headers: { "Cache-Control": "public, max-age=60" } });
    await caches.default.put(request.url, fresh.clone());
    return fresh;
  }
  if (path === "/dice") return Response.json({ roll: Math.random(), id: crypto.randomUUID(), now: Date.now() });
  return Response.json({ value: await read(env) });
} };`;

function play(paths, reverse = false) {
  const dir = mkdtempSync(join(tmpdir(), "referee-runner-"));
  try {
    mkdirSync(join(dir, "build/public"), { recursive: true });
    mkdirSync(join(dir, "templates"));
    writeFileSync(join(dir, "build/package.json"), '{"type":"module"}');
    writeFileSync(join(dir, "build/worker.js"), WORKER);
    const sqlite = new DatabaseSync(join(dir, "templates/base.sqlite"));
    sqlite.exec("CREATE TABLE switches (value TEXT); INSERT INTO switches VALUES ('off'); CREATE TABLE sessions (expires_at INTEGER); CREATE TABLE things (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE); INSERT INTO things (name) VALUES ('taken')");
    sqlite.close();
    const cases = paths.map((path, i) => ({ id: `${i}`, world: "default", viewer: "guest", method: "POST", ...(typeof path === "string" ? { path } : path) }));
    writeFileSync(join(dir, "cases.jsonl"), cases.map((c) => JSON.stringify(c)).join("\n"));
    writeFileSync(join(dir, "job.json"), JSON.stringify({ buildDir: join(dir, "build"), templatesDir: join(dir, "templates"), casesFile: join(dir, "cases.jsonl"), shard: 0, shards: 1, reverse, out: join(dir, "out.jsonl") }));
    execFileSync(process.execPath, ["--no-warnings", RUNNER, join(dir, "job.json")], { stdio: "pipe" });
    return [...readJsonLines(join(dir, "out.jsonl"))];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a case never sees what an earlier one wrote, cached or used up", () => {
  const [before, flip, after, , added] = play(["/read", "/flip", "/read", "/again", "/add"]);
  assert.equal(before.body.value.value, "off");
  assert.equal(flip.body.value.value, "on");
  assert.ok(flip.db.switches);
  assert.equal(after.body.value.value, "off");
  assert.equal(added.body.value.id, 2);
});

test("playing the list backwards gives the same recordings in the same order", () => {
  const list = ["/read", "/flip", "/dice", "/again", "/add", "/read"];
  assert.deepEqual(play(list, true), play(list));
});

test("the next page is asked for the way the client does", () => {
  const json = (value) => ({ kind: "json", value });
  assert.equal(nextPagePath("/api/posts?board=general", json({ nextBefore: 12 })), "/api/posts?board=general&before=12");
  assert.equal(nextPagePath("/api/search?q=a", json({ hasMore: true })), "/api/search?q=a&page=2");
  assert.equal(nextPagePath("/api/posts", json({ nextBefore: null, hasMore: false })), null);
  assert.equal(nextPagePath("/api/posts", { kind: "text", value: "x" }), null);
});

test("a scheduled job runs at the time the check names, and the clock goes back after it", () => {
  const [job, after] = play([{ method: "CRON", path: "17 3 * * *", later: 60 }, "/dice"]);
  const at = after.body.value.now + 60_000;
  assert.equal(job.db.things.added[0].name, `17 3 * * * at ${at}`);
});

test("a build is told where the visitor is the way Cloudflare tells it", () => {
  const [home, away] = play(["/place", { path: "/place", headers: { "CF-IPCountry": "US", "CF-Region-Code": "NY" } }]);
  assert.deepEqual(home.body.value, { country: "US", regionCode: "FL" });
  assert.deepEqual(away.body.value, { country: "US", regionCode: "NY" });
});

test("what a step leaves running is finished before the clock moves on", () => {
  const [slow, dice] = play([{ path: "/read", later: 3600, before: [{ viewer: "guest", method: "POST", path: "/slow" }] }, "/dice"]);
  assert.equal(slow.db.things.added[0].name, `done at ${dice.body.value.now}`);
});

test("a build's memory from a check far in the future doesn't reach the next one", () => {
  const [ahead, after] = play([{ path: "/flip", later: 400 * 86400 }, "/read"]);
  assert.equal(ahead.body.value.value, "on");
  assert.equal(after.body.value.value, "off");
});

test("a redirect is followed with the cookie it handed out", () => {
  const [{ status, follow }] = play([{ path: "/hop", follow: true }]);
  assert.equal(status, 302);
  assert.equal(follow[0].path, "/landed?x=1");
  assert.equal(follow[0].body.value.cookie, "hop=secret");
});

test("the city cache serves a page again until it runs out, and never to the next check", () => {
  const before = [{ path: "/edge" }];
  const [again, late, fresh] = play([{ path: "/edge", before, later: 59 }, { path: "/edge", before, later: 60 }, "/edge"]);
  assert.equal(again.body.value.built, fresh.body.value.built);
  assert.equal(late.body.value.built, fresh.body.value.built + 60_000);
  assert.deepEqual(again.outbound, ["CACHE 200 public, max-age=60"]);
  assert.equal(late.outbound.length, 2);
});
