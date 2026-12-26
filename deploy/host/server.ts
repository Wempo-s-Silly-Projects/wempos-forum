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

// Runs the unchanged worker.ts on plain Node: an HTTP server in front of
// worker.fetch, the bindings Cloudflare would supply (D1, static assets, rate
// limits, the CAPTCHA's Durable Object), and the two cron triggers.
// Start it with start.ts, which registers the module hooks first.
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { BlockList, isIP } from "node:net";
import { join } from "node:path";
import { Readable } from "node:stream";
import { loadConfig } from "./config.ts";
import type { HostConfig } from "./config.ts";
import { SqliteD1 } from "./sqlite-d1.ts";
import { applyMigrations } from "./migrate.ts";
import { makeAssets, servedDirectly } from "./assets.ts";
import { makeLimiter, readLimitRules, requireLimiters } from "./limiter.ts";
import { admit, capBody, makeGuard, readFloodSettings } from "./guard.ts";
import { installCaches } from "./cache.ts";

interface WorkerModule {
  default: {
    fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>;
    scheduled(controller: { cron: string; scheduledTime: number; noRetry(): void }, env: unknown, ctx: unknown): Promise<void>;
  };
  AnubisRuntime: new (state: unknown, env: unknown) => { fetch(request: Request): Promise<Response> };
}

const log = (line: string): void => { process.stdout.write(`[forum] ${line}\n`); };
const warn = (line: string): void => { process.stderr.write(`[forum] ${line}\n`); };

function makeContext(): { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void; props: object; settle(): Promise<void> } {
  const pending: Promise<unknown>[] = [];
  return {
    waitUntil(promise) {
      pending.push(Promise.resolve(promise).catch((error: unknown) => warn(`background task failed: ${String(error)}`)));
    },
    passThroughOnException() {},
    props: {},
    async settle() { await Promise.allSettled(pending); },
  };
}

function isLoopback(address: string): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

const proxyLists = new WeakMap<readonly string[], BlockList>();

function proxyList(entries: readonly string[]): BlockList {
  let list = proxyLists.get(entries);
  if (!list) {
    list = new BlockList();
    for (const entry of entries) {
      const [address = "", prefix] = entry.split("/");
      const family = isIP(address) === 6 ? "ipv6" : "ipv4";
      if (prefix === undefined) list.addAddress(address, family);
      else list.addSubnet(address, Number(prefix), family);
    }
    proxyLists.set(entries, list);
  }
  return list;
}

// Is this connection from the reverse proxy we were told to believe?
function fromTrustedProxy(remoteAddress: string, trust: HostConfig["trustProxy"]): boolean {
  if (trust === "all") return true;
  if (trust === "none") return false;
  if (trust === "loopback") return isLoopback(remoteAddress);
  const peer = remoteAddress.replace(/^::ffff:/, "");
  const family = isIP(peer);
  return family !== 0 && proxyList(trust).check(peer, family === 6 ? "ipv6" : "ipv4");
}

// The visitor's real address. Headers a visitor could forge are only
// believed when they come from the reverse proxy (TRUST_PROXY).
export function clientAddress(request: IncomingMessage, trust: HostConfig["trustProxy"]): string {
  const peer = (request.socket.remoteAddress || "").replace(/^::ffff:/, "");
  if (fromTrustedProxy(request.socket.remoteAddress || "", trust)) {
    const forwarded = String(request.headers["x-forwarded-for"] || "").split(",").map((part) => part.trim()).filter(Boolean);
    const last = forwarded.at(-1);
    if (last && isIP(last)) return last;
  }
  return peer || "unknown";
}

const STRIP = /^(cf-|x-forwarded-|x-real-ip$|true-client-ip$|forwarded$)/i;

export function toRequest(incoming: IncomingMessage, config: HostConfig): Request {
  const viaProxy = fromTrustedProxy(incoming.socket.remoteAddress || "", config.trustProxy);
  const proto = viaProxy && incoming.headers["x-forwarded-proto"] === "https" ? "https" : "http";
  const host = String(incoming.headers.host || `localhost:${config.port}`);
  const url = new URL(incoming.url || "/", `${proto}://${host}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (value === undefined || STRIP.test(name) || name.startsWith(":")) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else headers.set(name, value);
  }
  headers.set("CF-Connecting-IP", clientAddress(incoming, config.trustProxy));
  headers.set("X-Forwarded-Proto", proto);
  const method = incoming.method || "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  return new Request(url, {
    method,
    headers,
    body: hasBody ? capBody(Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array>) : undefined,
    duplex: hasBody ? "half" : undefined,
  } as RequestInit);
}

async function send(response: Response, outgoing: ServerResponse, method: string): Promise<void> {
  const headers: Record<string, string | string[]> = {};
  const cookies = response.headers.getSetCookie();
  response.headers.forEach((value, name) => {
    if (name !== "set-cookie") headers[name] = value;
  });
  if (cookies.length) headers["set-cookie"] = cookies;
  outgoing.writeHead(response.status, response.statusText, headers);
  if (!response.body || method === "HEAD") {
    outgoing.end();
    await response.body?.cancel();
    return;
  }
  const stream = Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream<Uint8Array>);
  await new Promise<void>((resolveSend, rejectSend) => {
    stream.on("error", rejectSend);
    outgoing.on("close", () => resolveSend());
    stream.pipe(outgoing);
  });
}

function readVersion(appDir: string): { version: string; commit: string } {
  let version: string;
  try {
    version = String(JSON.parse(readFileSync(join(appDir, "package.json"), "utf8")).version || "");
  } catch {
    version = "";
  }
  const stamp = join(appDir, "COMMIT");
  const commit = existsSync(stamp) ? readFileSync(stamp, "utf8").trim().slice(0, 12) : "";
  return { version, commit };
}

export interface RunningForum {
  readonly url: string;
  close(): Promise<void>;
}

export async function startForum(appDir: string): Promise<RunningForum> {
  const config = loadConfig(appDir);
  installCaches();
  mkdirSync(config.dataDir, { recursive: true });
  if (!config.vars.PASSWORD_PEPPER) {
    throw new Error(`no PASSWORD_PEPPER in ${join(config.dataDir, "secrets.env")}: run the installer (deploy/install.sh) or deploy/forumctl.sh init first.`);
  }
  const forumDb = new SqliteD1(join(config.dataDir, "forum.sqlite"));
  const searchDb = new SqliteD1(join(config.dataDir, "search.sqlite"));
  const main = applyMigrations(forumDb, join(appDir, "migrations"), log);
  const search = applyMigrations(searchDb, join(appDir, "migrations-search"), log);
  log(`database ready: ${main.total} forum migrations, ${search.total} search migrations (${main.applied.length + search.applied.length} new)`);

  const worker = (await import(join(appDir, "worker.ts"))) as WorkerModule;
  const assets = makeAssets(join(appDir, "public"));
  const rules = readLimitRules(readFileSync(join(appDir, "wrangler.toml"), "utf8"));
  const { RATE_LIMIT_BINDINGS } = (await import(join(appDir, "constants.ts"))) as { RATE_LIMIT_BINDINGS: Record<string, string> };
  requireLimiters(rules, Object.values(RATE_LIMIT_BINDINGS));
  const guard = makeGuard(readFloodSettings(config.vars));
  const limiters = new Map([...rules].map(([name, rule]) => [name, makeLimiter(rule)]));
  const { version, commit } = readVersion(appDir);

  const anubisBuilt = existsSync(join(appDir, "anubis", "build", "anubis.wasm"));
  const vars = { ...config.vars };
  if (vars.CAPTCHA === "anubis" && !anubisBuilt) {
    warn("CAPTCHA is set to anubis but anubis/build/anubis.wasm is missing; the CAPTCHA is OFF until it is built.");
    vars.CAPTCHA = "off";
  }

  const env: Record<string, unknown> = {
    VERSION: version,
    COMMIT_SHA: commit,
    ...vars,
    FORUM_DB: forumDb,
    SEARCH_DB: searchDb,
    ASSETS: assets,
    SELF_HOSTED: "true",
    ...Object.fromEntries(limiters),
  };
  // One CAPTCHA runtime per process, like the single named Durable Object.
  let anubis: { fetch(request: Request): Promise<Response> } | null = null;
  env.ANUBIS = {
    getByName() {
      anubis ??= new worker.AnubisRuntime({ id: { name: "anubis" } }, env);
      return anubis;
    },
  };

  const server = createServer((incoming, outgoing) => {
    void (async () => {
      const ctx = makeContext();
      try {
        const request = toRequest(incoming, config);
        const url = new URL(request.url);
        const isStatic = servedDirectly(url.pathname) && (request.method === "GET" || request.method === "HEAD");
        if (!isStatic && !admit(guard, clientAddress(incoming, config.trustProxy), incoming, outgoing)) return;
        const response = isStatic
          ? await assets.fetch(request)
          : await worker.default.fetch(request, env, ctx);
        await send(response, outgoing, request.method);
      } catch (error) {
        warn(`request failed: ${error instanceof Error ? error.stack || error.message : String(error)}`);
        if (!outgoing.headersSent) {
          outgoing.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        }
        outgoing.end("something broke on our side. try again in a moment.");
      } finally {
        void ctx.settle();
      }
    })();
  });
  server.headersTimeout = 20_000;
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 5_000;

  // Cron triggers from wrangler.toml: every minute, and 03:17 UTC daily.
  let lastMinute = -1;
  const tick = setInterval(() => {
    const now = new Date();
    const minute = Math.floor(now.getTime() / 60_000);
    if (minute === lastMinute) return;
    lastMinute = minute;
    const fire = (cron: string): void => {
      const ctx = makeContext();
      worker.default.scheduled({ cron, scheduledTime: minute * 60_000, noRetry() {} }, env, ctx)
        .catch((error: unknown) => warn(`timed job ${cron} failed: ${String(error)}`))
        .finally(() => void ctx.settle());
    };
    fire("* * * * *");
    if (now.getUTCHours() === 3 && now.getUTCMinutes() === 17) fire("17 3 * * *");
    for (const limiter of limiters.values()) limiter.sweep();
    guard.sweep();
  }, 1_000);
  tick.unref();

  await new Promise<void>((resolveListen) => server.listen(config.port, config.host, resolveListen));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : config.port;
  const url = `http://${config.host.includes(":") ? `[${config.host}]` : config.host}:${port}`;
  log(`listening on ${url} (version ${version}${commit ? "@" + commit : ""}, CAPTCHA ${vars.CAPTCHA})`);

  return {
    url,
    async close() {
      clearInterval(tick);
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      server.closeAllConnections();
      forumDb.close();
      searchDb.close();
    },
  };
}
