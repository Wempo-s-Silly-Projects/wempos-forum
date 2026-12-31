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

// An older version of the forum, running for real on this computer, to try the
// clients on. By hand only: it needs the whole git history.
//   node clients/cli/tests/old-forum.js v5.30.0          stays up
import { execFileSync } from "node:child_process";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TestD1, openLimiter } from "../../../tests/helpers/d1.js";

export const PASSWORD = "correct horse battery";
const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const TYPES = { html: "text/html", js: "text/javascript", mjs: "text/javascript", json: "application/json", css: "text/css", svg: "image/svg+xml" };

const importFirst = async (folder, files) => {
  const file = files.map((one) => join(folder, one)).find(existsSync);
  return file ? import(pathToFileURL(file)) : {};
};

/** The body may get longer on the way in. */
const withoutLength = (headers) => Object.fromEntries(Object.entries(headers).filter(([name]) => name !== "content-length"));

/** Its own hashPassword(), wherever that version kept it. */
async function hasher(folder, worker) {
  const { hashPassword } = worker.hashPassword ? worker
    : await importFirst(folder, ["js", "ts", "mjs"].flatMap((end) => [`api/core/passwords.${end}`, `api/shared.${end}`]));
  // 1.0 keeps it to itself.
  return hashPassword ?? hashLike1;
}

async function hashLike1(password) {
  const salt = randomBytes(16);
  return { salt: salt.toString("hex"), hash: pbkdf2Sync(password, salt, 210_000, 32, "sha256").toString("hex") };
}

/** What a browser's captcha would send along, and the forum's question whether that's right. */
const HOST = "forum.example";
const CAPTCHAS = [["login", /^\/api\/auth\/login$/], ["signup", /^\/api\/auth\/register$/], ["post", /^\/api\/posts$/], ["reply", /^\/api\/posts\/\d+\/replies$/]];
function asBrowser({ method, url, headers }, body) {
  const [action] = CAPTCHAS.find(([, fits]) => method === "POST" && fits.test(url)) ?? [];
  return action && headers["content-type"]?.includes("json") ? Buffer.from(JSON.stringify({ ...JSON.parse(body), "cf-turnstile-response": action })) : body;
}
const realFetch = globalThis.fetch;
function answerCaptchas() {
  globalThis.fetch = async (url, options) => {
    if (!String(url.url ?? url).startsWith("https://challenges.cloudflare.com/")) return realFetch(url, options);
    const { response } = typeof options.body === "string" && options.body.startsWith("{") ? JSON.parse(options.body) : Object.fromEntries(new URLSearchParams(options.body));
    return Response.json({ success: true, action: response, hostname: HOST });
  };
}

/** `hasBrowser`: Turnstile gets its answer, like when a person did it. */
export async function startOld(ref, { env: more = {}, port = 0, hasBrowser = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "wempos-forum-old-"));
  const packed = execFileSync("git", ["-C", process.env.OLD_FORUM_GIT ?? REPO, "archive", ref, "--", ":!public/js/vendor", ":!docs"], { maxBuffer: 1 << 30 });
  execFileSync("tar", ["-x", "-C", folder], { input: packed });
  // Its own packages, as its lockfile says. Only what the server needs, and none of their scripts.
  if (existsSync(join(folder, "pnpm-lock.yaml"))) {
    const { dependencies } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    if (dependencies) execFileSync("pnpm", ["install", "--prod", "--frozen-lockfile", "--ignore-scripts"], { cwd: folder, stdio: ["ignore", "ignore", "inherit"] });
  }
  const pepper = "a pepper only the tests use, long enough";
  const config = readFileSync(join(folder, "wrangler.toml"), "utf8");
  const env = {
    VERSION: /^VERSION\s*=\s*"([^"]*)"/m.exec(config)?.[1] ?? "", FORUM_DB: new TestD1(), PASSWORD_PEPPER: pepper, CRAWLER_BUDGET: "off", SETUP_SECRET: "a setup secret only the tests use, long enough",
    ASSETS: { fetch: (request) => {
      const { pathname } = new URL(request.url ?? request);
      const file = join(folder, "public", normalize(pathname));
      const found = pathname !== "/" && existsSync(file) ? file : join(folder, "public/index.html");
      return Promise.resolve(new Response(request.method === "HEAD" ? null : readFileSync(found), { headers: { "Content-Type": TYPES[found.split(".").at(-1)] ?? "application/octet-stream" } }));
    } },
    ...(hasBrowser && { TURNSTILE_SECRET: "a secret only the tests use", TURNSTILE_HOSTNAMES: HOST }), ...more,
  };
  if (hasBrowser) answerCaptchas();
  for (const [, name] of config.matchAll(/^\[\[(?:ratelimits|unsafe\.bindings)\]\][ \t]*\n(?:[ \t]*(?:(?:#|type).*)?\n)*[ \t]*name\s*=\s*"(\w+)"/gm)) env[name] ??= openLimiter;
  for (const file of globSync("migrations/[0-9]*.sql", { cwd: folder }).sort()) env.FORUM_DB.database.exec(readFileSync(join(folder, file), "utf8"));
  // Everything that version can do, switched on.
  const { MODULES = [], moduleEnvName } = await importFirst(folder, ["js", "ts", "mjs"].map((end) => `api/core/modules.${end}`));
  if (moduleEnvName) for (const { id } of MODULES) env[moduleEnvName(id)] ??= "on";
  const worker = await importFirst(folder, ["worker.js", "worker.mjs", "worker.ts"]);
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync().results;
  const columns = new Set(run("SELECT name FROM pragma_table_info('users')").map(({ name }) => name));
  const { salt, hash, version: hashVersion } = await (await hasher(folder, worker))(PASSWORD, pepper);
  const at = Math.floor(Date.now() / 1000);
  for (const [id, name, role] of [[1, "Olu", "admin"], [2, "Ann", "member"], [3, "Bob", "member"]]) {
    const row = { id, username: name, username_key: name.toLowerCase(), password_salt: salt, password_hash: hash, role, created_at: at - 90 * 86400, bio: "", ...(hashVersion && columns.has("password_version") && { password_version: hashVersion }) };
    run(`INSERT INTO users (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, ...Object.values(row));
    if (run("SELECT 1 FROM sqlite_master WHERE name = 'member_facts'").length) run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, at);
  }
  const seen = [];
  const server = createServer(async (incoming, outgoing) => {
    const parts = [];
    for await (const part of incoming) parts.push(part);
    seen.push({ method: incoming.method, path: incoming.url, headers: incoming.headers });
    const whole = parts.length ? Buffer.concat(parts) : undefined;
    const isRead = ["GET", "HEAD"].includes(incoming.method);
    const background = [];
    let reply;
    try {
      reply = await worker.default.fetch(new Request(`http://${incoming.headers.host}${incoming.url}`, {
        method: incoming.method, headers: withoutLength(incoming.headers), body: isRead || !whole ? undefined : hasBrowser ? asBrowser(incoming, whole) : whole,
      }), env, { waitUntil: (task) => background.push(task), passThroughOnException() {} });
      await Promise.allSettled(background);
    } catch (error) {
      process.stderr.write(`${ref}: ${incoming.method} ${incoming.url}: ${error.stack}\n`);
      reply = new Response("it broke", { status: 500 });
    }
    outgoing.writeHead(reply.status, [...reply.headers].flat());
    outgoing.end(Buffer.from(await reply.arrayBuffer()));
  });
  await new Promise((resolve) => { server.listen(port, "127.0.0.1", resolve); });
  const close = () => {
    server.closeAllConnections();
    rmSync(folder, { recursive: true, force: true });
    return new Promise((resolve) => { server.close(resolve); });
  };
  return { site: `http://127.0.0.1:${server.address().port}`, folder, run, seen, env, close };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { site } = await startOld(process.argv[2], { port: Number(process.env.PORT ?? 0) });
  process.stdout.write(`${process.argv[2]} is up at ${site}\nsign in as Ann or Bob, or as Olu (admin), with: ${PASSWORD}\n`);
}
