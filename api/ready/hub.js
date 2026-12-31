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

// The Durable Object that keeps the ready-made files in step with the forum
// (docs/ready-pages.md). The one named "publisher" does the work, one look at
// a time. The ones named "maker-…" only make a page: every page then has the
// free plan's 50 database questions to itself.
//
// Looks run in alarms: there is never more than one alarm running, and one set
// while it runs starts right after it.
import { withRequestDb } from "../core/db.js";
import { buildFurther, buildPicture, buildReady, buildWhole } from "./build.js";
import { wordMention } from "./mentions.js";
import { Publisher } from "./publisher.js";
import { forumSource } from "./source.js";

const MAKERS = 6;
const PAGES_PER_LOOK = 60;
const RETRY_MS = 3_000;
const MOST_RETRY_MS = 60_000;
// A free Durable Object may read 5 million rows a day and write 100,000. The
// list of files is read at every start and written a little at a time, so it's
// in this many parts.
const PARTS = 256;
const SEARCH_PARTS = 64;
const STATE = -1;
const ROW_CHARS = 1_000_000; // a row takes 2 MB
const ROW_BYTES = 1_000_000;
const ORIGIN = "https://ready.internal";

// Many small search files share a row, or making search for a whole forum would
// write a good part of a day's rows. First how long the list is, then the list
// ([key, size]), then the bytes.
const COUNT_BYTES = 4;
function packFiles(files) {
  const list = new TextEncoder().encode(JSON.stringify([...files].map(([key, bytes]) => [key, bytes.length])));
  const packed = new Uint8Array(COUNT_BYTES + list.length + [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0));
  new DataView(packed.buffer).setUint32(0, list.length);
  packed.set(list, COUNT_BYTES);
  let at = COUNT_BYTES + list.length;
  for (const bytes of files.values()) {
    packed.set(bytes, at);
    at += bytes.length;
  }
  return packed;
}

function unpackFiles(packed) {
  if (!packed.length) return new Map();
  let at = COUNT_BYTES + new DataView(packed.buffer).getUint32(0);
  return new Map(JSON.parse(new TextDecoder().decode(packed.subarray(COUNT_BYTES, at))).map(([key, size]) => [key, packed.subarray(at, at += size)]));
}

/** The publisher's memory, in the Durable Object's own database. */
export function objectStore(storage) {
  const { sql } = storage;
  sql.exec("CREATE TABLE IF NOT EXISTS kept (part INTEGER NOT NULL, row INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (part, row)) WITHOUT ROWID");
  sql.exec("CREATE TABLE IF NOT EXISTS searched (part INTEGER NOT NULL, row INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (part, row)) WITHOUT ROWID");
  const partOf = (path) => wordMention(path) % PARTS;
  const searchPartOf = (key) => wordMention(key) % SEARCH_PARTS;
  function searchFiles(part) {
    const rows = [...sql.exec("SELECT bytes FROM searched WHERE part = ? ORDER BY row", part)].map(({ bytes }) => new Uint8Array(bytes));
    const packed = new Uint8Array(rows.reduce((sum, bytes) => sum + bytes.length, 0));
    let at = 0;
    for (const bytes of rows) {
      packed.set(bytes, at);
      at += bytes.length;
    }
    return unpackFiles(packed);
  }
  function writeSearch(part, changes) {
    const files = searchFiles(part);
    for (const [key, bytes] of changes) {
      if (bytes) files.set(key, bytes);
      else files.delete(key);
    }
    const packed = files.size ? packFiles(files) : new Uint8Array();
    const rows = Math.ceil(packed.length / ROW_BYTES);
    for (let row = 0; row < rows; row += 1) sql.exec("INSERT OR REPLACE INTO searched (part, row, bytes) VALUES (?, ?, ?)", part, row, packed.slice(row * ROW_BYTES, (row + 1) * ROW_BYTES).buffer);
    sql.exec("DELETE FROM searched WHERE part = ? AND row >= ?", part, rows);
  }
  function write(part, text) {
    const rows = Math.ceil(text.length / ROW_CHARS);
    for (let row = 0; row < rows; row += 1) sql.exec("INSERT OR REPLACE INTO kept (part, row, text) VALUES (?, ?, ?)", part, row, text.slice(row * ROW_CHARS, (row + 1) * ROW_CHARS));
    sql.exec("DELETE FROM kept WHERE part = ? AND row >= ?", part, rows);
  }
  return {
    async load() {
      const texts = new Map();
      for (const { part, text } of sql.exec("SELECT part, text FROM kept ORDER BY part, row")) texts.set(part, (texts.get(part) ?? "") + text);
      if (!texts.has(STATE)) return null;
      const files = new Map([...texts].filter(([part]) => part !== STATE).flatMap(([, text]) => JSON.parse(text)));
      return { state: JSON.parse(texts.get(STATE)), files };
    },
    /** One search file, or null. */
    async readSearch(key) {
      return searchFiles(searchPartOf(key)).get(key)?.slice() ?? null;
    },
    async save(state, files, changed, { clear, changes }) {
      const parts = new Map([...changed].map((path) => [partOf(path), []]));
      if (parts.size) for (const entry of files) parts.get(partOf(entry[0]))?.push(entry);
      storage.transactionSync(() => {
        for (const [part, entries] of parts) write(part, JSON.stringify(entries));
        write(STATE, JSON.stringify(state));
        if (clear) sql.exec("DELETE FROM searched");
        for (const [part, some] of Map.groupBy(changes, ([key]) => searchPartOf(key))) writeSearch(part, some);
      });
    },
  };
}

const say = (what, error) => console.error(`ready pages: ${what}:`, error instanceof Error ? error.message : "unknown");
const NOTHING = 204;

/**
 * `answerRequest(request, env, ctx)` is this Worker; `targetOf(env)` where the
 * files go. A page made here is made by the same code a visitor gets.
 */
export function readyPublisher(answerRequest, targetOf) {
  return class ReadyPublisher {
    #publisher = null;
    #failures = 0;

    constructor(ctx, env) {
      this.ctx = ctx;
      this.env = env;
    }

    #answer = (request) => {
      const env = withRequestDb(this.env);
      return answerRequest(request, env, this.ctx);
    };

    // Taking turns between a few makers, so pages can be made side by side.
    #maker = 0;

    async #ask(kind, address) {
      this.#maker = (this.#maker + 1) % MAKERS;
      const reply = await this.env.READY.getByName(`maker-${this.#maker}`).fetch(`${ORIGIN}/${kind}`, { method: "POST", body: address });
      if (reply.status === NOTHING) return null;
      if (!reply.ok) throw new Error(`the maker answered ${reply.status}`);
      return reply;
    }

    #askJson = async (kind, body) => (await this.#ask(kind, body))?.json() ?? null;

    #open() {
      this.#publisher ??= new Publisher({
        store: objectStore(this.ctx.storage),
        target: targetOf(this.env),
        source: forumSource(this.env, String(this.env.COMMIT_SHA || this.env.VERSION || "")),
        pagesPerLook: PAGES_PER_LOOK,
        atOnce: MAKERS,
        report: say,
        build: {
          page: (address) => buildWhole(address, {
            page: (one) => this.#askJson("page", one),
            further: (addresses) => this.#askJson("further", addresses.join("\n")),
          }),
          picture: async (address) => {
            const reply = await this.#ask("picture", address);
            return reply && { path: address.split("?")[0], type: reply.headers.get("Content-Type"), body: new Uint8Array(await reply.arrayBuffer()) };
          },
        },
      });
      return this.#publisher;
    }

    async #make(kind, address) {
      if (kind !== "picture") {
        const made = kind === "page" ? await buildReady(address, this.env, this.#answer) : await buildFurther(address.split("\n"), this.env, this.#answer);
        return made ? Response.json(made) : new Response(null, { status: NOTHING });
      }
      const made = await buildPicture(address, this.env, this.#answer);
      return made ? new Response(made.body, { headers: { "Content-Type": made.type } }) : new Response(null, { status: NOTHING });
    }

    async #lookBy(at) {
      const set = await this.ctx.storage.getAlarm();
      if (set === null || set > at) await this.ctx.storage.setAlarm(at);
    }

    /** Only this Worker's own code can call these; no address on the web leads here. */
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (["/page", "/further", "/picture"].includes(pathname)) {
        try {
          return await this.#make(pathname.slice(1), await request.text());
        } catch (error) {
          say("making a page failed", error);
          return new Response(null, { status: 500 });
        }
      }
      if (pathname !== "/look") return new Response(null, { status: 404 });
      await this.#lookBy(Date.now());
      return Response.json((await this.ctx.storage.get("done")) ?? { seen: 0, at: 0 });
    }

    async alarm() {
      let wait;
      try {
        const publisher = this.#open();
        const { again } = await publisher.look(); 
        await this.ctx.storage.put("done", { seen: publisher.seen, at: Date.now() });
        this.#failures = 0;
        wait = again;
      } catch (error) {
        say("a look failed", error);
        // Start again from what was saved.
        this.#publisher = null;
        wait = Math.min(MOST_RETRY_MS, RETRY_MS * 2 ** this.#failures);
        this.#failures += 1;
      }
      if (wait !== null) await this.#lookBy(Date.now() + wait);
    }
  };
}
