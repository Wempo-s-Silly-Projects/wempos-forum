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

// What runs the versions: real workerd through wrangler, or plain functions.
import { type IncomingMessage, request as httpRequest, type ServerResponse } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { type LocalRules, runtimeVars } from "./builds.ts";
import { call, type CallAnswer, type CallInit } from "./http.ts";
import { CRON_HEADER, EXCEPTION_HEADER, type Stack, type StackVersion, startStack, VERSION_HEADER } from "./stack.ts";

export interface Outcome { readonly status: number; readonly exception: boolean }

export interface Backend {
  // Would Cloudflare accept this upload? Throws when it doesn't start.
  check(version: StackVersion): Promise<void>;
  // Makes sure exactly the listed versions can answer.
  run(versions: readonly StackVersion[]): Promise<void>;
  // `seen` runs before the first byte goes back.
  forward(version: StackVersion, incoming: IncomingMessage, outgoing: ServerResponse, seen: (outcome: Outcome) => void): Promise<void>;
  // Around the front: not counted, and never routed by percentage.
  direct(target: string, path: string, init: CallInit): Promise<CallAnswer>;
  cron(version: StackVersion, cron: string): Promise<Outcome>;
  // Runs `work` while nothing has the database open. Requests wait.
  offline<T>(work: () => Promise<T>): Promise<T>;
  withRules<T>(rules: Partial<LocalRules>, work: () => Promise<T>): Promise<T>;
  log(): string;
  stop(): Promise<void>;
}

const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "upgrade", EXCEPTION_HEADER]);
const DRAIN_MS = 10_000;
// Work a Worker left in waitUntil gets this long before a restart.
const SETTLE_MS = 250;
const NO_OUTCOME: Outcome = Object.freeze({ status: 502, exception: true });

const pause = (ms: number): Promise<void> => new Promise((wake) => setTimeout(wake, ms));

// Header pairs as they came, without internal and per-connection ones.
export function cleanHeaders(raw: readonly string[]): string[] {
  const kept: string[] = [];
  for (let at = 0; at + 1 < raw.length; at += 2) {
    const name = raw[at] ?? "";
    if (!HOP_BY_HOP.has(name.toLowerCase()) && !name.toLowerCase().startsWith("x-rehearsal-")) kept.push(name, raw[at + 1] ?? "");
  }
  return kept;
}

function pipeTo(port: number, versionId: string, incoming: IncomingMessage, outgoing: ServerResponse, seen: (outcome: Outcome) => void): Promise<void> {
  return new Promise((resolve) => {
    let told = false;
    const tell = (outcome: Outcome): void => {
      if (!told) seen(outcome);
      told = true;
    };
    const fail = (): void => {
      tell(NO_OUTCOME);
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
      resolve();
    };
    const headers = [...cleanHeaders(incoming.rawHeaders), VERSION_HEADER, versionId];
    const upstream = httpRequest({
      host: "127.0.0.1", port, path: incoming.url, method: incoming.method, headers, agent: false,
    }, (answer) => {
      const status = answer.statusCode ?? 502;
      tell({ status, exception: answer.headers[EXCEPTION_HEADER] !== undefined });
      outgoing.writeHead(status, cleanHeaders(answer.rawHeaders));
      answer.on("error", fail);
      answer.pipe(outgoing);
    });
    upstream.on("error", fail);
    outgoing.on("close", () => {
      if (!outgoing.writableFinished) upstream.destroy();
      resolve();
    });
    incoming.pipe(upstream);
  });
}

export class WranglerBackend implements Backend {
  #stack: Stack | null = null;
  #versions: readonly StackVersion[] = [];
  #rules: LocalRules;
  #active = 0;
  #closed: Promise<void> | null = null;
  readonly #workDir: string;
  readonly #persistDir: string;
  readonly #beside: readonly StackVersion[];

  constructor(workDir: string, rules: LocalRules, beside: readonly StackVersion[] = []) {
    this.#beside = beside;
    this.#workDir = workDir;
    this.#persistDir = join(workDir, "state");
    this.#rules = rules;
  }

  // Cloudflare runs a new version's start-up code before accepting it. Alone
  // and on an empty database, so a build that can't start hurts nobody.
  async check(version: StackVersion): Promise<void> {
    const workDir = await mkdtemp(join(this.#workDir, "check-"));
    try {
      const stack = await startStack([version], this.#rules, { workDir, persistDir: join(workDir, "state") });
      await stack.stop();
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  }

  async run(versions: readonly StackVersion[]): Promise<void> {
    if (this.#stack && versions.every(({ versionId }) => this.#stack?.versionIds.has(versionId))) return;
    const before = this.#versions;
    await this.offline(() => {
      this.#versions = versions;
      return Promise.resolve();
    }).catch(async (error: unknown) => {
      this.#versions = before;
      if (before.length > 0) await this.offline(() => Promise.resolve());
      throw error;
    });
  }

  async #restart(): Promise<void> {
    if (this.#versions.length === 0) return;
    this.#stack = await startStack([...this.#beside, ...this.#versions], this.#rules, { workDir: this.#workDir, persistDir: this.#persistDir });
  }

  async offline<T>(work: () => Promise<T>): Promise<T> {
    while (this.#closed) await this.#closed;
    let open = (): void => undefined;
    this.#closed = new Promise((done) => { open = done; });
    try {
      const deadline = Date.now() + DRAIN_MS;
      while (this.#active > 0 && Date.now() < deadline) await pause(5);
      if (this.#stack) await pause(SETTLE_MS);
      await this.#stack?.stop();
      this.#stack = null;
      try {
        return await work();
      } finally {
        await this.#restart();
      }
    } finally {
      this.#closed = null;
      open();
    }
  }

  async withRules<T>(rules: Partial<LocalRules>, work: () => Promise<T>): Promise<T> {
    const before = this.#rules;
    const use = (next: LocalRules): Promise<void> => this.offline(() => {
      this.#rules = next;
      return Promise.resolve();
    });
    await use({ ...before, ...rules });
    try {
      return await work();
    } finally {
      await use(before);
    }
  }

  async #enter<T>(work: (port: number) => Promise<T>): Promise<T> {
    while (this.#closed) await this.#closed;
    if (!this.#stack) throw new Error("no version is running");
    this.#active += 1;
    try {
      return await work(this.#stack.port);
    } finally {
      this.#active -= 1;
    }
  }

  forward(version: StackVersion, incoming: IncomingMessage, outgoing: ServerResponse, seen: (outcome: Outcome) => void): Promise<void> {
    return this.#enter((port) => pipeTo(port, version.versionId, incoming, outgoing, seen));
  }

  direct(target: string, path: string, init: CallInit): Promise<CallAnswer> {
    return this.#enter((port) => call(port, path, { ...init, headers: { ...init.headers, [VERSION_HEADER]: target } }));
  }

  async cron(version: StackVersion, cron: string): Promise<Outcome> {
    const answer = await this.direct(version.versionId, "/", { headers: { [CRON_HEADER]: cron } });
    const ok = answer.status === 200 && (JSON.parse(answer.text) as { outcome?: string }).outcome === "ok";
    return { status: ok ? 200 : 500, exception: !ok };
  }

  log(): string {
    return this.#stack?.log() ?? "";
  }

  async stop(): Promise<void> {
    while (this.#closed) await this.#closed;
    this.#versions = [];
    await this.#stack?.stop();
    this.#stack = null;
  }
}

export class FunctionBackend implements Backend {
  readonly #rules: LocalRules;

  constructor(rules: LocalRules) {
    this.#rules = rules;
  }

  check(): Promise<void> {
    return Promise.resolve();
  }

  run(): Promise<void> {
    return Promise.resolve();
  }

  async #answer({ build, vars, secrets }: StackVersion, request: Request): Promise<{ response: Response; exception: boolean }> {
    if (build.kind !== "function") throw new Error("a directory needs wrangler");
    try {
      return { response: await build.source.handler(request, { vars: runtimeVars(vars, this.#rules), secrets }), exception: false };
    } catch {
      return { response: new Response("error code: 1101", { status: 500 }), exception: true };
    }
  }

  async forward(version: StackVersion, incoming: IncomingMessage, outgoing: ServerResponse, seen: (outcome: Outcome) => void): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers();
    const raw = cleanHeaders(incoming.rawHeaders);
    for (let at = 0; at < raw.length; at += 2) headers.append(raw[at] ?? "", raw[at + 1] ?? "");
    const url = `http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`;
    const body = chunks.length > 0 ? Buffer.concat(chunks) : null;
    const { response, exception } = await this.#answer(version, new Request(url, { method: incoming.method ?? "GET", headers, body }));
    seen({ status: response.status, exception });
    outgoing.writeHead(response.status, [...response.headers].flat());
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  }

  direct(): Promise<CallAnswer> {
    return Promise.reject(new Error("cheap mode has no database and no real forum"));
  }

  cron(): Promise<Outcome> {
    return Promise.reject(new Error("cheap mode runs no crons"));
  }

  offline<T>(work: () => Promise<T>): Promise<T> {
    return work();
  }

  withRules<T>(_rules: Partial<LocalRules>, work: () => Promise<T>): Promise<T> {
    return work();
  }

  log(): string {
    return "";
  }

  stop(): Promise<void> {
    return Promise.resolve();
  }
}
