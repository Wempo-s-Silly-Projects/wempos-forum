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

// The shared database: migrations by name, and something to look at.
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Backend } from "./backends.ts";
import { type D1Entry, readConfig, ROOT } from "./builds.ts";
import type { CallAnswer } from "./http.ts";
import { runWrangler } from "./processes.ts";
import { SQL_TARGET } from "./stack.ts";

export interface MigrateOptions {
  // Binding names; every database in the source when left out.
  readonly databases?: readonly string[];
  // Only these files, or all but these. A name matches with or without .sql.
  readonly only?: readonly string[];
  readonly except?: readonly string[];
}

export interface SeededWorld {
  readonly owner: string;
  readonly threads: readonly number[];
  readonly replies: readonly number[];
}

const sameName = (left: string, right: string): boolean => left.replace(/\.sql$/, "") === right.replace(/\.sql$/, "");

function chosen(files: readonly string[], { only, except }: MigrateOptions): string[] {
  const listed = (names: readonly string[], file: string): boolean => names.some((name) => sameName(name, file));
  for (const name of [...(only ?? []), ...(except ?? [])]) {
    if (!files.some((file) => sameName(name, file))) throw new Error(`the source has no migration ${name}`);
  }
  return files.filter((file) => (!only || listed(only, file)) && !(except && listed(except, file)));
}

async function migrateOne(source: string, entry: D1Entry, files: readonly string[], workDir: string): Promise<void> {
  const from = join(source, entry.migrations_dir ?? "migrations");
  const dir = await mkdtemp(join(workDir, "migrate-"));
  await mkdir(join(dir, "migrations"));
  await Promise.all(files.map((file) => copyFile(join(from, file), join(dir, "migrations", file))));
  const config = join(dir, "wrangler.json");
  const { binding, database_name, database_id } = entry;
  await writeFile(config, JSON.stringify({
    name: "rehearsal-migrate", compatibility_date: "2026-12-08",
    d1_databases: [{ binding, database_name, database_id, migrations_dir: "migrations" }],
  }));
  await runWrangler([
    "d1", "migrations", "apply", database_name, "--local", "--config", config, "--persist-to", join(workDir, "state"),
  ], dir, join(workDir, "registry"));
}

// Runs `wrangler d1 migrations apply --local` with the source's files. The
// caller makes sure nothing else has the database open.
export async function migrate(source: string, workDir: string, options: MigrateOptions = {}): Promise<void> {
  const databases = (await readConfig(source)).d1_databases ?? [];
  const wanted = databases.filter(({ binding }) => !options.databases || options.databases.includes(binding));
  const listings = await Promise.all(wanted.map(async (entry) => {
    const names = await readdir(join(source, entry.migrations_dir ?? "migrations"));
    return { entry, files: names.filter((name) => name.endsWith(".sql")).sort() };
  }));
  const all = listings.flatMap(({ files }) => files);
  const keep = new Set(chosen(all, options));
  for (const { entry, files } of listings) {
    const picked = files.filter((file) => keep.has(file));
    if (picked.length > 0) await migrateOne(source, entry, picked, workDir);
  }
}

const CACHE = join(ROOT, "node_modules", ".cache", "release-rehearsal");

async function migrationsKey(source: string): Promise<string> {
  const hash = createHash("sha256").update(await readFile(join(ROOT, "node_modules", "wrangler", "package.json")));
  for (const { database_id, migrations_dir = "migrations" } of (await readConfig(source)).d1_databases ?? []) {
    const names = (await readdir(join(source, migrations_dir))).filter((name) => name.endsWith(".sql")).sort();
    hash.update(`\n${database_id}`);
    for (const name of names) hash.update(`\n${name}\n`).update(await readFile(join(source, migrations_dir, name)));
  }
  return hash.digest("hex").slice(0, 32);
}

// A new database with all of the source's migrations. They take most of a
// minute, so the empty result is kept for the next start; any change to any
// migration file makes a new one.
export async function migrateFresh(source: string, workDir: string): Promise<void> {
  const cached = join(CACHE, await migrationsKey(source));
  const state = join(workDir, "state");
  if (existsSync(cached)) return cp(cached, state, { recursive: true });
  await migrate(source, workDir);
  const half = `${cached}.${randomUUID()}`;
  await cp(state, half, { recursive: true });
  // Two runs may finish together; the first one's copy is as good as ours.
  await rename(half, cached).catch(() => rm(half, { recursive: true, force: true }));
}

export async function queryDatabase(backend: Backend, database: string, query: string): Promise<ReadonlyArray<Record<string, unknown>>> {
  const answer = await backend.direct(SQL_TARGET, "/", {
    method: "POST", headers: { host: "sql.internal", "content-type": "application/json" }, body: JSON.stringify({ database, query }),
  });
  if (answer.status !== 200) throw new Error(`${database}: ${answer.text.slice(0, 500)}`);
  return (JSON.parse(answer.text) as { results: Array<Record<string, unknown>> }).results;
}

// A signed-in browser, as far as the forum can tell.
class Member {
  readonly #send: (path: string, method: string, headers: Record<string, string>, body?: string) => Promise<CallAnswer>;
  #cookies = new Map<string, string>();
  #csrf = "";

  constructor(backend: Backend, versionId: string, host: string) {
    this.#send = (path, method, headers, body) =>
      backend.direct(versionId, path, { method, headers: { host, origin: `http://${host}`, ...headers }, ...(body === undefined ? {} : { body }) });
  }

  async ask(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const answer = await this.#send(path, method, {
      accept: "application/json", cookie: [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; "),
      ...(body === undefined ? {} : { "content-type": "application/json", "x-csrf-token": this.#csrf }),
    }, body === undefined ? undefined : JSON.stringify(body));
    for (const line of [answer.headers["set-cookie"] ?? []].flat()) {
      const [, name, value] = /^([^=;]+)=([^;]*)/.exec(line) ?? [];
      if (name) this.#cookies.set(name, value ?? "");
    }
    if (answer.status >= 300) throw new Error(`seeding: ${method} ${path} answered ${answer.status}: ${answer.text.slice(0, 300)}`);
    const data = JSON.parse(answer.text) as Record<string, unknown>;
    if (typeof data.csrfToken === "string") this.#csrf = data.csrfToken;
    return data;
  }
}

function idOf(data: Record<string, unknown>): number {
  const nested = Object.values(data).find((value) => typeof value === "object" && value !== null && "id" in value) as { id?: unknown } | undefined;
  const id = Number(data.id ?? nested?.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error(`seeding: no id in the answer (${Object.keys(data).join(", ")})`);
  return id;
}

export interface SeedInput {
  readonly versionId: string;
  readonly host: string;
  readonly setupSecret: string;
  readonly password: string;
  readonly threads: number;
  readonly repliesPerThread: number;
  // One thread of each kind in KINDS on top.
  readonly kinds?: boolean;
}

// What real threads look like, for faults that only one kind of thread has.
const KINDS: ReadonlyArray<{ readonly board: string; readonly body: string; readonly replies: number }> = [
  { board: "suggestions", body: "a suggestion with a [link](https://example.com/page) and `some code`", replies: 0 },
  { board: "general", body: "# a heading\n\n- one\n- two\n\n> a quote\n\n||a spoiler|| :smile:", replies: 1 },
  { board: "general", body: "| a | table |\n| - | - |\n| 1 | 2 |\n\n```js\nlet x = 1;\n```", replies: 0 },
  { board: "general", body: "Привет, 你好, مرحبا \u{1F44B}\u{1F3FD}", replies: 2 },
  { board: "general", body: `a long one. ${"word ".repeat(700)}`, replies: 0 },
  { board: "updates", body: "news from the owner for @wempo_owner", replies: 0 },
];

// First-time setup and posting through the forum's own routes, so the rows
// are what this version really writes.
export async function seedForum(backend: Backend, input: SeedInput): Promise<SeededWorld> {
  const owner = "wempo_owner";
  const member = new Member(backend, input.versionId, input.host);
  await member.ask("GET", "/api/session");
  await member.ask("POST", "/api/setup", { username: owner, password: input.password, setupKey: input.setupSecret });
  await member.ask("POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 1 } });
  const threads: number[] = [];
  const replies: number[] = [];
  const plain = Array.from({ length: input.threads }, (_, at) => ({ board: "general", body: `rehearsal thread ${at + 1}`, replies: input.repliesPerThread }));
  for (const [at, thread] of [...plain, ...(input.kinds ? KINDS : [])].entries()) {
    const id = idOf(await member.ask("POST", "/api/posts", { body: thread.body, board: thread.board }));
    threads.push(id);
    for (let reply = 1; reply <= thread.replies; reply += 1) {
      replies.push(idOf(await member.ask("POST", `/api/posts/${id}/replies`, { body: `reply ${reply} in thread ${at + 1}` })));
    }
  }
  return { owner, threads, replies };
}
