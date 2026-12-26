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

// A fast door to a LOCAL D1 for the cost harness: a tiny worker runs inside
// workerd (Miniflare, the engine `wrangler dev` uses) and executes each
// statement on a real D1 binding, so meta.rows_read is D1's own count. Node
// talks to it over one keep-alive HTTP connection pool: about 2-3 ms a
// statement, where wrangler's getPlatformProxy costs about 10 ms (most of it
// Node CPU), which matters when a test runs ~1,000 requests.
//
// The returned object is D1-shaped (prepare/bind/all/run/first/raw, batch,
// exec), enough for the forum's code and countingDb in measure.ts.
import { copyFileSync, mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { Agent, request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SCRIPT = `
const decode = (v) => (v && typeof v === "object" && typeof v.$b === "string")
  ? Uint8Array.from(atob(v.$b), (c) => c.charCodeAt(0)).buffer : v;
const prep = (db, s) => db.prepare(s.sql).bind(...(s.params || []).map(decode));
export default { async fetch(request, env) {
  const q = await request.json();
  try {
    if (q.op === "batch") return Response.json({ ok: await env.DB.batch(q.statements.map((s) => prep(env.DB, s))) });
    if (q.op === "exec") return Response.json({ ok: await env.DB.exec(q.sql) });
    const s = prep(env.DB, q);
    if (q.op === "raw") return Response.json({ ok: await s.raw(q.options) });
    return Response.json({ ok: q.op === "run" ? await s.run() : await s.all() });
  } catch (error) {
    return Response.json({ error: String(error && error.message || error) });
  }
} };`;

type Bind = null | number | string | { $b: string };
interface Wire { sql: string; params: Bind[] }

function encode(value: unknown): Bind {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return { $b: Buffer.from(value).toString("base64") };
  if (ArrayBuffer.isView(value)) return { $b: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64") };
  if (typeof value === "bigint") return Number(value);
  return value as Bind;
}

// miniflare comes with wrangler rather than package.json, so its types aren't
// resolvable from here: this is the part of it we use.
interface MiniflareInstance { ready: Promise<{ readonly href: string }>; getD1Database(name: string): Promise<D1Database>; dispose(): Promise<void> }
interface MiniflareModule {
  Miniflare: new (options: unknown) => MiniflareInstance;
  convertV4MiniflareOptions(options: unknown): unknown;
}

async function loadMiniflare(root: string): Promise<MiniflareModule> {
  const wrangler = realpathSync(resolve(root, "node_modules/wrangler/package.json"));
  const path = createRequire(wrangler).resolve("miniflare");
  return await import(pathToFileURL(path).href) as MiniflareModule;
}

export interface LocalD1 { db: D1Database; dispose: () => Promise<void> }

// Starts workerd with a D1 holding a copy of `sqliteFile` (the file itself is
// not changed). `root` is the checkout whose node_modules has wrangler.
export async function startLocalD1(root: string, sqliteFile: string, workDir: string): Promise<LocalD1> {
  const { Miniflare, convertV4MiniflareOptions } = await loadMiniflare(root);
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });
  const options = () => convertV4MiniflareOptions({
    resourcePersistencePath: workDir,
    workers: [{ name: "cost-d1", modules: true, script: SCRIPT, compatibilityDate: "2026-12-01", d1Databases: { DB: "cost" } }],
  });
  // First start creates the database file; then ours replaces it.
  const first = new Miniflare(options());
  const firstDb = await first.getD1Database("DB");
  await firstDb.prepare("SELECT 1").all();
  await first.dispose();
  const dir = join(workDir, "d1", "miniflare-D1DatabaseObject");
  const file = readdirSync(dir).find((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite");
  if (!file) throw new Error("local D1 file not found under " + dir);
  for (const suffix of ["-wal", "-shm"]) rmSync(join(dir, file + suffix), { force: true });
  copyFileSync(sqliteFile, join(dir, file));
  const mf = new Miniflare(options());
  const url = await mf.ready;
  const agent = new Agent({ keepAlive: true, maxSockets: 16 });
  const send = (body: unknown): Promise<unknown> => new Promise((done, fail) => {
    const text = JSON.stringify(body);
    const req = httpRequest(url.href, {
      method: "POST", agent, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        try {
          const reply = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { ok?: unknown; error?: string };
          if (reply.error !== undefined) fail(new Error(reply.error));
          else done(reply.ok);
        } catch (error) { fail(error); }
      });
    });
    req.on("error", fail);
    req.end(text);
  });
  const statement = (wire: Wire): D1PreparedStatement => {
    const self = {
      __wire: wire,
      bind: (...values: unknown[]) => statement({ sql: wire.sql, params: values.map(encode) }),
      all: () => send({ op: "all", ...wire }),
      run: () => send({ op: "run", ...wire }),
      raw: (options?: unknown) => send({ op: "raw", ...wire, options }),
      first: async (column?: string) => {
        const result = await send({ op: "all", ...wire }) as D1Result<Record<string, unknown>>;
        const row = result.results[0] ?? null;
        if (row === null) return null;
        return column === undefined ? row : (row[column] ?? null);
      },
    };
    return self as unknown as D1PreparedStatement;
  };
  const db = {
    prepare: (sql: string) => statement({ sql, params: [] }),
    batch: (statements: D1PreparedStatement[]) =>
      send({ op: "batch", statements: statements.map((s) => (s as unknown as { __wire: Wire }).__wire) }),
    exec: (sql: string) => send({ op: "exec", sql }),
    withSession: () => { throw new Error("withSession is not supported by the cost harness"); },
    dump: () => { throw new Error("dump is not supported by the cost harness"); },
  } as unknown as D1Database;
  return { db, dispose: async () => { agent.destroy(); await mf.dispose(); } };
}
