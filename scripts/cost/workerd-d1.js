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
// exec), enough for the forum's code and countingDb below.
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

function encode(value) {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return { $b: Buffer.from(value).toString("base64") };
  if (ArrayBuffer.isView(value)) return { $b: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64") };
  if (typeof value === "bigint") return Number(value);
  return value;
}

// miniflare comes with wrangler rather than package.json.
async function loadMiniflare(root) {
  const wrangler = realpathSync(resolve(root, "node_modules/wrangler/package.json"));
  const path = createRequire(wrangler).resolve("miniflare");
  return await import(pathToFileURL(path).href);
}

const ONLY_READS = /^\s*(SELECT|WITH)\b/i;
const CHANGES_DATA = /\b(INSERT|UPDATE|DELETE|REPLACE\s+INTO)\b/i;
const NEVER_THE_SAME = /\b(random|randomblob|changes|total_changes|last_insert_rowid)\s*\(/i;

/**
 * Answers a question it was asked before from memory: the same SQL with the
 * same values gives the same rows and the same rows_read until something is
 * written. Most of what the budget test asks is such a repeat. SQL's own
 * "now" counts as one moment, so only use this for a run of a few seconds.
 * `sendText` takes a body and promises the reply's text.
 */
export function rememberReads(sendText) {
  let replies = new Map(); // a write starts a new one, so a late reply lands in the old
  let writes = 0;
  return async (body) => {
    const statements = body.statements ?? [body];
    const sql = statements.map((statement) => statement.sql);
    if (body.op === "run" || body.op === "exec" || !sql.every((text) => ONLY_READS.test(text) && !CHANGES_DATA.test(text))) {
      writes += 1;
      try {
        return await sendText(body);
      } finally {
        writes -= 1;
        replies = new Map();
      }
    }
    if (writes > 0 || sql.some((text) => NEVER_THE_SAME.test(text))) return sendText(body);
    const key = JSON.stringify(body);
    if (!replies.has(key)) replies.set(key, sendText(body));
    return replies.get(key);
  };
}

// Starts workerd with a D1 holding a copy of `sqliteFile` (the file itself is
// not changed). `root` is the checkout whose node_modules has wrangler.
export async function startLocalD1(root, sqliteFile, workDir, { reuseReplies = false } = {}) {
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
  const sendText = (body) => new Promise((done, fail) => {
    const text = JSON.stringify(body);
    const req = httpRequest(url.href, {
      method: "POST", agent, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
      res.on("error", fail);
    });
    req.on("error", fail);
    req.end(text);
  });
  const ask = reuseReplies ? rememberReads(sendText) : sendText;
  const send = async (body) => {
    const reply = JSON.parse(await ask(body)); // read anew each time, so nobody shares rows
    if (reply.error !== undefined) throw new Error(reply.error);
    return reply.ok;
  };
  const statement = (wire) => {
    const self = {
      __wire: wire,
      bind: (...values) => statement({ sql: wire.sql, params: values.map(encode) }),
      all: () => send({ op: "all", ...wire }),
      run: () => send({ op: "run", ...wire }),
      raw: (options) => send({ op: "raw", ...wire, options }),
      first: async (column) => {
        const result = await send({ op: "all", ...wire });
        const row = result.results[0] ?? null;
        if (row === null) return null;
        return column === undefined ? row : (row[column] ?? null);
      },
    };
    return self;
  };
  const db = {
    prepare: (sql) => statement({ sql, params: [] }),
    batch: (statements) =>
      send({ op: "batch", statements: statements.map((s) => s.__wire) }),
    exec: (sql) => send({ op: "exec", sql }),
    withSession: () => { throw new Error("withSession is not supported by the cost harness"); },
    dump: () => { throw new Error("dump is not supported by the cost harness"); },
  };
  return { db, dispose: async () => { agent.destroy(); await mf.dispose(); } };
}

/**
 * The same database, adding every statement's cost to `counter`:
 * { statements, queries, rowsRead, rowsWritten }. Cloudflare counts a batch()
 * as one query against the limit of 50 per request.
 */
export function countingDb(db, counter, log) {
  const count = (meta, sql) => {
    counter.statements += 1;
    counter.rowsRead += Number(meta?.rows_read ?? 0);
    counter.rowsWritten += Number(meta?.rows_written ?? 0);
    log?.(sql, Number(meta?.rows_read ?? 0));
  };
  const wrap = (real, sql) => {
    const read = async (how) => {
      const result = await real[how]();
      counter.queries += 1;
      count(result.meta, sql);
      return result;
    };
    return {
      real, sql,
      bind: (...values) => wrap(real.bind(...values), sql),
      all: () => read("all"),
      run: () => read("run"),
      // first() hides its cost, so it's all() and then the first row, as on D1.
      first: async (column) => {
        const [row = null] = (await read("all")).results;
        return row === null || column === undefined ? row : row[column] ?? null;
      },
      raw: async (options) => {
        await read("all");
        return real.raw(options);
      },
    };
  };
  return {
    prepare: (sql) => wrap(db.prepare(sql), sql),
    batch: async (statements) => {
      const results = await db.batch(statements.map(({ real }) => real));
      counter.queries += 1;
      results.forEach((result, index) => count(result.meta, "[batch] " + statements[index].sql));
      return results;
    },
    exec: (sql) => db.exec(sql),
  };
}

export const newCounter = () => ({ statements: 0, queries: 0, rowsRead: 0, rowsWritten: 0 });
