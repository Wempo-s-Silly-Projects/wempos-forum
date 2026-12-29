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

// The browser check's own forum: a fresh, isolated copy of the Worker on
// workerd with the real local D1 engine (the same SQLite build and the same
// meta.changes counting as hosted D1), migrated from migrations/ on every
// run. It never touches .wrangler/state, .dev.vars, beta or the live site.
// Secrets are random per run; the Anubis check is off (CAPTCHA=off) like in
// `pnpm dev`, because a browser check can't solve a proof-of-work captcha
// in a fixed time. Rate limits are raised so one machine can play many
// members at once, and the live connection is on, as on beta; everything else
// is the top-level (production) config. The generated config adds the beta
// live hub locally, without touching beta or production.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const WRANGLER = join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const E2E_RATE_LIMIT = 100_000;

export interface Forum {
  readonly baseUrl: string;
  // The admin panel's own host (api/admin-host.ts): same server, another
  // origin, so the sign-in handoff runs like on the real site.
  readonly adminUrl: string;
  // For Node: not every system resolves *.localhost, only browsers always do.
  readonly loopbackUrl: string;
  readonly setupSecret: string;
  readonly persistDir: string;
  readonly configPath: string;
  stop(): Promise<void>;
}

// The live connection is on for beta only (wrangler.toml, env.beta), and this
// forum runs the top level. live.e2e.ts needs it, so it is switched on here.
// wrangler.toml with every [ratelimits.simple] limit raised and the live
// connection on; same file otherwise, written next to it so relative paths
// (main, assets) still work.
export function e2eConfigText(toml: string): string {
  const raised = toml.replace(/^(\s*limit\s*=\s*)\d+/gm, `$1${E2E_RATE_LIMIT}`);
  // Browser tests exercise beta's live connection. Add its binding only to
  // this throwaway local config; production and beta config stay untouched.
  const beta = "\n# ---------------------------------------------------------------------------\n# BETA";
  const at = raised.indexOf(beta);
  if (at < 0) throw new Error("wrangler.toml: cannot find the beta config boundary");
  return `${raised.slice(0, at)}
# E2E-only: beta's live connection on the isolated local workerd instance.
[[durable_objects.bindings]]
name = "LIVE_HUB"
class_name = "LiveHub"

[[migrations]]
tag = "v2"
new_sqlite_classes = ["LiveHub"]
${raised.slice(at)}`;
}

async function freePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

// Phone notifications are on with keys made for this run only. Nothing is ever
// sent: no check leaves a device on the list when it presses the test button.
function pushVars(): Record<string, string> {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x = "", y = "", d = "" } = privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
  return { VAPID_PUBLIC_KEY: point.toString("base64url"), VAPID_PRIVATE_KEY: d, VAPID_SUBJECT: "https://forum.localhost" };
}

function migrate(configPath: string, persistDir: string, database: string): void {
  const run = spawnSync(process.execPath, [WRANGLER, "d1", "migrations", "apply", database, "--local",
    "--config", configPath, "--persist-to", persistDir], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, CI: "1", WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" },
  });
  if (run.status !== 0) {
    throw new Error(`migrating ${database} failed (${run.status ?? run.signal}):\n${String(run.stdout).slice(-4000)}\n${String(run.stderr).slice(-4000)}`);
  }
}

async function waitUntilUp(baseUrl: string, child: ChildProcess, log: () => string, timeoutMs = 90_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`wrangler dev exited (${child.exitCode}):\n${log()}`);
    try {
      const response = await fetch(baseUrl + "/api/version", { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((wake) => setTimeout(wake, 300));
  }
  throw new Error(`the forum did not answer within ${timeoutMs} ms:\n${log()}`);
}

// `commit` stamps the pages like a real deploy, which turns the service
// worker and the app archives on; without it the forum runs like `pnpm dev`.
// `seed` fills the migrated database before the Worker starts (scripts/live-soak.ts).
interface ForumOptions { commit?: string; seed?: (persistDir: string) => void }
export async function startForum({ commit = "", seed }: ForumOptions = {}): Promise<Forum> {
  const persistDir = mkdtempSync(join(tmpdir(), "wempos-e2e-"));
  const configPath = join(ROOT, `.wrangler-e2e-${process.pid}.toml`);
  writeFileSync(configPath, e2eConfigText(readFileSync(join(ROOT, "wrangler.toml"), "utf8")));
  const names = [...readFileSync(configPath, "utf8").matchAll(/^\s*database_name\s*=\s*"([^"]+)"/gm)]
    .map((match) => match[1] as string)
    .filter((name, index, all) => all.indexOf(name) === index)
    .slice(0, 2); // top level: FORUM_DB and SEARCH_DB; [env.beta] comes later
  for (const name of names) migrate(configPath, persistDir, name);
  seed?.(persistDir);

  const port = await freePort();
  const inspector = await freePort();
  // Two hosts of one site, like wempos-forum.com and admin.wempos-forum.com:
  // the admin sign-in handoff refuses a trip between unrelated sites.
  // Chromium sends every *.localhost name to this machine by itself.
  const baseUrl = `http://forum.localhost:${port}`;
  const adminUrl = `http://admin.forum.localhost:${port}`;
  const loopbackUrl = `http://127.0.0.1:${port}`;
  const setupSecret = randomBytes(32).toString("hex");
  const vars: Record<string, string> = {
    PASSWORD_PEPPER: randomBytes(32).toString("hex"),
    SETUP_SECRET: setupSecret,
    RELAY_TOKEN: randomBytes(32).toString("hex"),
    RELAY_KEYS_ACCOUNTS: randomBytes(32).toString("hex"),
    ...pushVars(),
    CAPTCHA: "off",
    SITE_ORIGIN: baseUrl,
    ADMIN_ORIGIN: adminUrl,
    ...(commit ? { COMMIT_SHA: commit } : {}),
  };
  const varArgs = Object.entries(vars).flatMap(([key, value]) => ["--var", `${key}:${value}`]);
  let output = "";
  const child = spawn(process.execPath, [WRANGLER, "dev", "--local", "--config", configPath,
    "--persist-to", persistDir, "--port", String(port), "--inspector-port", String(inspector),
    "--ip", "127.0.0.1", "--infer-origin-from-routes=false", "--show-interactive-dev-session=false", ...varArgs], {
    cwd: ROOT, env: { ...process.env, CI: "1", WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  const keep = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-20_000); };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  const stop = async () => {
    if (child.exitCode === null && child.pid) {
      try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ }
      await new Promise((done) => { child.once("exit", done); setTimeout(done, 5000); });
    }
    rmSync(configPath, { force: true });
    rmSync(persistDir, { recursive: true, force: true });
  };
  try {
    await waitUntilUp(loopbackUrl, child, () => output);
  } catch (error) {
    await stop();
    throw error;
  }
  return { baseUrl, adminUrl, loopbackUrl, setupSecret, persistDir, configPath, stop };
}
