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

// The forum's real Worker, run in Node on a local D1 that counts every row
// (scripts/cost/workerd-d1.js). The other cost scripts ask it things as each
// kind of viewer. Nothing here ever touches the live or beta site.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { countingDb, newCounter, startLocalD1 } from "./workerd-d1.js";

export const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const ORIGIN = "https://wempos-forum.com";

/**
 * `root` is the checkout whose code runs, `sqliteFile` a forum from
 * seed-forum.js (copied, the file itself doesn't change). ask(path, options)
 * answers { status, body, cost }, and tick(cron, due) runs the scheduled jobs
 * and answers their cost. `log(sql, rowsRead)` hears every statement.
 * `reuseReplies` counts the same, but isn't for timing: see rememberReads.
 */
export async function startCostForum(root, sqliteFile, workDir, { bindings = {}, log, reuseReplies } = {}) {
  const checkout = resolve(root);
  const load = (file) => import(pathToFileURL(join(checkout, file)).href);
  const meta = JSON.parse(readFileSync(sqliteFile + ".viewers.json", "utf8"));
  const { default: worker } = await load("worker.js");
  const { testEnv } = await load("tests/helpers/d1.js");
  const { db, dispose } = await startLocalD1(checkout, sqliteFile, workDir, { reuseReplies });
  // Online means "seen in the last few minutes", so the made-up members are
  // brought up to now. Runs minutes apart then agree.
  await db.prepare("UPDATE presence SET last_seen = CAST(strftime('%s','now') AS INTEGER) - (user_id % 120)").run();
  // One env for the whole run, as one copy of the Worker keeps one: the caches
  // are kept per database, and a new one for each request would make every
  // request the first of a cold start.
  const counter = newCounter();
  // The real page and texts, so the Worker writes the start-up answers and the
  // drawn first screen into it too.
  const shell = readFileSync(join(checkout, "public/index.html"), "utf8");
  const assets = async (request) => {
    const { pathname } = new URL(request.url);
    const [, locale] = /^\/locales\/([\w-]+)\.json$/.exec(pathname) ?? [];
    if (locale) return new Response(readFileSync(join(checkout, "public/locales", `${locale}.json`)), { headers: { "Content-Type": "application/json" } });
    // The health check asks for a script too.
    if (pathname.endsWith(".js")) return new Response(readFileSync(join(checkout, "public", pathname)), { headers: { "Content-Type": "text/javascript; charset=utf-8" } });
    return new Response(shell, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  };
  const env = testEnv({
    CRAWLER_BUDGET: "on",
    SITE_ORIGIN: ORIGIN,
    // With one set, guests' sessions aren't stored, as on the real site.
    PASSWORD_PEPPER: randomUUID(),
    ASSETS: { fetch: assets },
    ...bindings,
    FORUM_DB: countingDb(db, counter, log),
  });
  const ask = async (path, { viewer = "guest", method = "GET", headers = {}, body } = {}) => {
    Object.assign(counter, newCounter());
    const sent = new Headers({ "User-Agent": BROWSER_UA, ...headers });
    if (meta.viewers[viewer]) sent.set("Cookie", meta.viewers[viewer]);
    const pending = [];
    const context = { waitUntil: (task) => { pending.push(task); }, passThroughOnException() {} };
    const reply = await worker.fetch(new Request(ORIGIN + path, { method, headers: sent, ...(body === undefined ? {} : { body }) }), env, context);
    const text = await reply.text();
    await Promise.allSettled(pending);
    return { status: reply.status, type: reply.headers.get("Content-Type") ?? "", body: text, cost: { ...counter } };
  };
  const tick = async (cron, due) => {
    Object.assign(counter, newCounter());
    await worker.scheduled({ cron, scheduledTime: due }, env);
    return { ...counter };
  };
  return { meta, db, ask, tick, dispose };
}
