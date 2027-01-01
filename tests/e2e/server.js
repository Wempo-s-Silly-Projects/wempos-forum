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

// The browser check's own forum: a throwaway copy of the Worker on workerd
// with the real local D1 engine, migrated from migrations/ on every run. It
// never touches .wrangler/state, .dev.vars, beta or the live site. Secrets
// are random per run, the CAPTCHA is off, and rate limits are raised so one
// machine can play several members.
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WRANGLER = join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const RAISED_LIMIT = 100_000;
const START_TIMEOUT_MS = 90_000;
const STOP_TIMEOUT_MS = 5_000;
const LOG_CHARS = 20_000;
// The live connection, which wrangler.toml has under env.beta only.
const LIVE_HUB = '\n[[durable_objects.bindings]]\nname = "LIVE_HUB"\nclass_name = "LiveHub"\n\n[[migrations]]\ntag = "v2"\nnew_sqlite_classes = ["LiveHub"]\n';
// Extra databases for a very big old forum (scripts/import-shelves.js).
const shelfName = (_, index) => `e2e-posts-${index + 1}`;
const shelfToml = (name, index) => `\n[[d1_databases]]\nbinding = "PACKS_${index + 1}"\ndatabase_name = "${name}"\ndatabase_id = "00000000-0000-4000-8000-00000000000${index + 1}"\nmigrations_dir = "migrations-packs"\n`;
const CHILD_ENV = { ...process.env, CI: "1", WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" };

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const secret = () => randomBytes(32).toString("hex");

const isFree = (port) => new Promise((done) => {
  const probe = createServer();
  probe.once("error", () => done(false));
  probe.listen(port, "127.0.0.1", () => { probe.close(() => done(true)); });
});

// Wrangler opens its ports seconds after we pick them. A port the system hands
// out can be given to somebody else in between (any browser connection takes
// one from the same range), and then the forum doesn't start. Those begin at
// 32768 on Linux and higher elsewhere, so ours stay below, and every process
// starts looking in a block of its own.
const [FIRST_PORT, PORTS, PORTS_EACH] = [20_000, 12_000, 8];
let nextPort = (process.pid * PORTS_EACH) % PORTS;

async function freePort() {
  for (let tries = 0; tries < PORTS; tries++) {
    const port = FIRST_PORT + nextPort;
    nextPort = (nextPort + 1) % PORTS;
    if (await isFree(port)) return port;
  }
  throw new Error(`no free port from ${FIRST_PORT} to ${FIRST_PORT + PORTS - 1}`);
}

function migrate(configPath, persistDir, database) {
  const run = spawnSync(process.execPath, [
    WRANGLER, "d1", "migrations", "apply", database, "--local", "--config", configPath, "--persist-to", persistDir,
  ], { cwd: ROOT, encoding: "utf8", env: CHILD_ENV, maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`migrating ${database} failed:\n${(run.stdout + run.stderr).slice(-LOG_CHARS)}`);
}

/**
 * WebKit keeps no Secure cookies on plain http, not even on this machine.
 * This makes a certificate that only our own test processes trust: answers the
 * settings they need for it.
 */
export function madeUpCertificate(folder) {
  const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
  const made = spawnSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert,
  ], { encoding: "utf8" });
  if (made.status !== 0) throw new Error(`openssl couldn't make a certificate:\n${made.stderr ?? made.error}`);
  return { E2E_CERTIFICATE: folder, NODE_EXTRA_CA_CERTS: cert };
}

const answers = (baseUrl) => fetch(baseUrl + "/api/version", { signal: AbortSignal.timeout(2000) }).then((reply) => reply.ok, () => false);

async function untilUp(baseUrl, child, log, isHttps) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    // scripts/e2e.js itself doesn't trust the certificate, so there we go by what wrangler says.
    if (isHttps ? log().includes("Ready on") : await answers(baseUrl)) return;
    await wait(300);
  }
  throw new Error("the forum didn't start:\n" + log());
}

// Phone notifications are on with keys made for this run only. Nothing is ever
// sent: no check leaves a device on the list when it presses the test button.
function pushVars() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y, d } = privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
  return { VAPID_PUBLIC_KEY: point.toString("base64url"), VAPID_PRIVATE_KEY: d, VAPID_SUBJECT: "https://forum.localhost" };
}

// Two hosts of one site, like wempos-forum.com and admin.wempos-forum.com: the
// admin sign-in handoff refuses a trip between unrelated sites. Chromium sends
// every *.localhost name to this machine by itself.
function adminHostVars(port) {
  return { SITE_ORIGIN: `http://forum.localhost:${port}`, ADMIN_ORIGIN: `http://admin.forum.localhost:${port}`, ...pushVars() };
}

/**
 * Starts the forum; answers { baseUrl, setupSecret, persistDir, stop }.
 * extraVars: settings this forum has and the usual one doesn't. fill(persistDir)
 * may put rows in the migrated databases before the forum opens
 * (scripts/live-soak.js). adminHost: the admin panel gets its own host, as on
 * the live site; its address comes back as adminUrl. shelves: how many extra
 * databases for old posts it has.
 */
export async function startForum(extraVars = {}, fill = null, { adminHost = false, shelves = 0 } = {}) {
  const persistDir = mkdtempSync(join(tmpdir(), "wempos-e2e-"));
  // Next to wrangler.toml, so its relative paths still work.
  const configPath = join(ROOT, `.wrangler-e2e-${process.pid}.toml`);
  const extra = Array.from({ length: shelves }, shelfName);
  const toml = readFileSync(join(ROOT, "wrangler.toml"), "utf8")
    .replace(/^(\s*limit\s*=\s*)\d+/gm, `$1${RAISED_LIMIT}`)
    .replace(/^main = "worker\.js"$/m, 'main = "tests/e2e/worker-with-door.js"') + LIVE_HUB + extra.map(shelfToml).join("");
  let child = null;
  const stop = async () => {
    if (child?.pid && child.exitCode === null) {
      const gone = new Promise((done) => { child.once("exit", done); });
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // already gone
      }
      await Promise.race([gone, wait(STOP_TIMEOUT_MS)]);
    }
    rmSync(configPath, { force: true });
    rmSync(persistDir, { recursive: true, force: true });
  };
  try {
    writeFileSync(configPath, toml);
    // The top level's two databases come first; the other environments follow.
    const databases = [...new Set([...toml.matchAll(/^\s*database_name\s*=\s*"([^"]+)"/gm)].map((match) => match[1]))].slice(0, 2);
    for (const database of [...databases, ...extra]) migrate(configPath, persistDir, database);
    await fill?.(persistDir);
    const [port, inspector, setupSecret] = [await freePort(), await freePort(), secret()];
    const certificate = process.env.E2E_CERTIFICATE;
    const protocol = certificate ? "https" : "http";
    const baseUrl = `${protocol}://127.0.0.1:${port}`;
    const vars = { PASSWORD_PEPPER: secret(), SETUP_SECRET: setupSecret, CAPTCHA: "off", REMOVAL_CLOCK: "on", SITE_ORIGIN: baseUrl, ...(adminHost ? adminHostVars(port) : {}), ...extraVars };
    let output = "";
    child = spawn(process.execPath, [
      WRANGLER, "dev", "--local", "--config", configPath, "--persist-to", persistDir, "--port", String(port),
      "--inspector-port", String(inspector), "--ip", "127.0.0.1", "--local-protocol", protocol, "--infer-origin-from-routes=false",
      "--show-interactive-dev-session=false", ...Object.entries(vars).flatMap(([key, value]) => ["--var", `${key}:${value}`]),
      ...(certificate ? ["--https-key-path", join(certificate, "key.pem"), "--https-cert-path", join(certificate, "cert.pem")] : []),
    ], { cwd: ROOT, env: CHILD_ENV, stdio: ["ignore", "pipe", "pipe"], detached: true });
    // The whole log stays next to the screenshots: only there does the forum say why it answered 500.
    const logFile = join(ROOT, ".e2e-out", `forum-${port}.log`);
    mkdirSync(join(ROOT, ".e2e-out"), { recursive: true });
    const keep = (chunk) => {
      output = (output + chunk).slice(-LOG_CHARS);
      appendFileSync(logFile, chunk);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    await untilUp(baseUrl, child, () => output, Boolean(certificate));
    return adminHost
      ? { baseUrl: vars.SITE_ORIGIN, adminUrl: vars.ADMIN_ORIGIN, setupSecret, persistDir, stop }
      : { baseUrl, setupSecret, persistDir, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
