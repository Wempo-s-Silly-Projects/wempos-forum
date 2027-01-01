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

// Runs the forum (worker.js, unchanged) on plain Node: an HTTP server, the
// bindings Cloudflare would supply, and the timed jobs. start.js is the way in.
import "./loader-hooks.js";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { makeAssets, servedDirectly } from "./assets.js";
import { installCaches } from "./cache.js";
import { loadConfig, textIfThere } from "./config.js";
import { admit, makeGuard, readFloodSettings } from "./guard.js";
import { clientAddress, proxyCheck, send, toRequest } from "./http.js";
import { makeLimiter, readLimitRules, requireLimiters } from "./limiter.js";
import { applyMigrations } from "./migrate.js";
import { readyFolder } from "./ready-folder.js";
import { readyObjects } from "./ready-object.js";
import { SqliteD1 } from "./sqlite-d1.js";

// The [triggers] in wrangler.toml: every minute, and 03:17 UTC every day.
const EVERY_MINUTE = "* * * * *";
const DAILY = Object.freeze({ cron: "17 3 * * *", hour: 3, minute: 17 });
const MINUTE_MS = 60_000;
const BROKEN = "something broke on our side. try again in a moment.";

const log = (line) => process.stdout.write(`[forum] ${line}\n`);
const warn = (line) => process.stderr.write(`[forum] ${line}\n`);

/** What the forum's version page shows: package.json's version, and COMMIT. */
export function readVersion(appDir) {
  const manifest = textIfThere(join(appDir, "package.json"));
  return {
    version: manifest ? String(JSON.parse(manifest).version ?? "") : "",
    commit: (textIfThere(join(appDir, "COMMIT")) ?? "").trim().slice(0, 12),
  };
}

function openDatabase(config, file, migrations) {
  const database = new SqliteD1(join(config.dataDir, file));
  const { applied, total } = applyMigrations(database, join(config.appDir, migrations), log);
  log(`${file} is ready: ${total} migrations, ${applied.length} new`);
  return database;
}

async function openLimiters(appDir) {
  const { RATE_LIMIT_BINDINGS } = await import(pathToFileURL(join(appDir, "api", "core", "config.js")));
  const rules = readLimitRules(readFileSync(join(appDir, "wrangler.toml"), "utf8"));
  requireLimiters(rules, Object.values(RATE_LIMIT_BINDINGS));
  return Object.fromEntries([...rules].map(([name, rule]) => [name, makeLimiter(rule)]));
}

function captchaSetting({ vars, appDir }) {
  if (vars.CAPTCHA !== "anubis" || existsSync(join(appDir, "anubis", "build", "anubis.wasm"))) return vars.CAPTCHA;
  warn("CAPTCHA is set to anubis but anubis/build/anubis.wasm is missing; the CAPTCHA is OFF until it is built.");
  return "off";
}

// Cloudflare has one named Durable Object for the CAPTCHA; here one object
// does it, made when it's first asked for.
function captchaBinding(AnubisRuntime, env) {
  let runtime = null;
  return {
    getByName(name) {
      runtime ??= new AnubisRuntime({ id: { name } }, env());
      return runtime;
    },
  };
}

function makeEnv(config, bindings, AnubisRuntime) {
  const { version, commit } = readVersion(config.appDir);
  const env = {
    VERSION: version,
    COMMIT_SHA: commit,
    ...config.vars,
    CAPTCHA: captchaSetting(config),
    SELF_HOSTED: "true",
    ...bindings,
    ANUBIS: captchaBinding(AnubisRuntime, () => env),
  };
  return env;
}

// Answers, and work the forum goes on with after them. Stopping waits for it.
function backgroundWork() {
  const running = new Set();
  const track = (promise) => {
    const work = Promise.resolve(promise)
      .catch((error) => warn(`background task failed: ${error}`))
      .finally(() => running.delete(work));
    running.add(work);
  };
  return {
    track,
    context: () => ({ waitUntil: track, passThroughOnException() {}, props: {} }),
    // Finishing one task can start another.
    async settle() {
      while (running.size) await Promise.all(running);
    },
  };
}

function answerBroken(outgoing, error) {
  warn(`request failed: ${error?.stack ?? error}`);
  if (outgoing.headersSent) {
    // Half an answer is out already, and must not look like a whole one.
    outgoing.destroy();
    return;
  }
  outgoing.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
  outgoing.end(BROKEN);
}

function requestListener({ config, worker, env, ready, guard, background }) {
  const isProxy = proxyCheck(config.trustProxy);
  async function answer(incoming, outgoing) {
    let request;
    try {
      request = toRequest(incoming, isProxy, `localhost:${config.port}`);
    } catch {
      outgoing.writeHead(400, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" });
      outgoing.end("that request doesn't make sense.");
      return;
    }
    const reading = request.method === "GET" || request.method === "HEAD";
    const isStatic = reading && servedDirectly(new URL(request.url).pathname);
    // Ready files are for everybody and cost next to nothing, so they don't
    // count against a visitor's budget either.
    const readyAnswer = isStatic ? null : await ready.answer(request);
    if (readyAnswer) {
      await send(readyAnswer, outgoing, request.method);
      return;
    }
    if (!isStatic && !admit(guard, clientAddress(incoming, isProxy), incoming, outgoing)) return;
    const response = isStatic ? await env.ASSETS.fetch(request) : await worker.fetch(request, env, background.context());
    await send(response, outgoing, request.method);
  }
  return (incoming, outgoing) => {
    // Tracked, because it goes on when the visitor has already left.
    background.track(answer(incoming, outgoing).catch((error) => answerBroken(outgoing, error)));
  };
}

function startClock({ worker, env, background, sweep }) {
  let last = -1;
  const fire = (cron, scheduledTime) => background.track(
    worker.scheduled({ cron, scheduledTime, noRetry() {} }, env, background.context())
      .catch((error) => warn(`timed job ${cron} failed: ${error}`)),
  );
  const clock = setInterval(() => {
    const now = new Date();
    const minute = Math.floor(now.getTime() / MINUTE_MS);
    if (minute === last) return;
    last = minute;
    fire(EVERY_MINUTE, minute * MINUTE_MS);
    if (now.getUTCHours() === DAILY.hour && now.getUTCMinutes() === DAILY.minute) fire(DAILY.cron, minute * MINUTE_MS);
    sweep();
  }, 1000);
  clock.unref();
  return () => clearInterval(clock);
}

async function listen(server, { host, port }) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  return `http://${host.includes(":") ? `[${host}]` : host}:${server.address().port}`;
}

/** Starts the forum in `appDir`. Returns its address and how to stop it. */
export async function startForum(appDir) {
  const config = loadConfig(appDir);
  if (!config.vars.PASSWORD_PEPPER) {
    throw new Error(`no PASSWORD_PEPPER in ${join(config.dataDir, "secrets.env")}: run the installer (deploy/install.sh) or deploy/forumctl.sh init first.`);
  }
  installCaches();
  mkdirSync(config.dataDir, { recursive: true });
  const limiters = await openLimiters(appDir);
  const { default: worker, AnubisRuntime, ReadyPublisher } = await import(pathToFileURL(join(appDir, "worker.js")));
  const databases = {
    FORUM_DB: openDatabase(config, "forum.sqlite", "migrations"),
    SEARCH_DB: openDatabase(config, "search.sqlite", "migrations-search"),
  };
  const ready = readyFolder(join(config.dataDir, "ready"), config.vars.ADMIN_ORIGIN);
  const background = backgroundWork();
  const objects = readyObjects(ReadyPublisher, () => env, background.track);
  const env = makeEnv(config, { ...limiters, ...databases, ASSETS: makeAssets(join(appDir, "public")), READY_TARGET: ready, READY: objects.binding }, AnubisRuntime);
  const guard = makeGuard(readFloodSettings(config.vars));

  const server = createServer(requestListener({ config, worker, env, ready, guard, background }));
  server.headersTimeout = 20_000;
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 5_000;
  const url = await listen(server, config);
  const sweep = () => [guard, ...Object.values(limiters)].forEach((counter) => counter.sweep());
  const stopClock = startClock({ worker, env, background, sweep });
  log(`listening on ${url} (version ${env.VERSION}${env.COMMIT_SHA ? "@" + env.COMMIT_SHA : ""}, CAPTCHA ${env.CAPTCHA})`);

  return {
    url,
    readyTarget: ready,
    /** Finishes the open requests and background work, then stops. */
    async close() {
      stopClock();
      objects.stop();
      await new Promise((resolve) => server.close(resolve));
      await background.settle();
      objects.close();
      for (const database of Object.values(databases)) database.close();
    },
  };
}
