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

// For the tests of pictures in R2 (docs/r2-migration.md): a pretend bucket
// with the calls the code uses, tiny pictures, and members with sessions.
import { createHash, randomBytes } from "node:crypto";
import worker from "../../worker.js";
import { testEnv } from "./d1.js";

export const ORIGIN = "https://wempos-forum.com";
export const ZERO_TICK = Object.freeze({ copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 });

export const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const ascii = (text) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const u32be = (n) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const pngChunk = (type, data) => concat(u32be(data.length), ascii(type), data, new Uint8Array(4));
export const png = (seed = 0) => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk("IHDR", concat(u32be(4), u32be(4), Uint8Array.from([8, 6, 0, 0, 0]))),
  pngChunk("IDAT", Uint8Array.from([seed])),
  pngChunk("IEND", new Uint8Array(0)),
);
/** A PNG with a second frame. */
export const movingPng = (seed = 0) => {
  const frame = (order) => pngChunk("fcTL", concat(u32be(order), u32be(4), u32be(4), u32be(0), u32be(0), Uint8Array.from([0, 100, 3, 232, 0, 0])));
  const [head, data, end] = [png(seed).subarray(0, 33), pngChunk("IDAT", Uint8Array.from([seed])), pngChunk("IEND", new Uint8Array(0))];
  return concat(head, pngChunk("acTL", concat(u32be(2), u32be(0))), frame(0), data, frame(1), pngChunk("fdAT", concat(u32be(2), Uint8Array.from([seed + 1]))), end);
};
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** An in-memory bucket. Its put checks the sha256 option like R2 does; `options` make it misbehave, also later on. */
export function fakeBucket(options = {}) {
  const objects = new Map();
  const ops = { get: 0, put: 0, head: 0, delete: 0 };
  return {
    objects, ops,
    async get(key) {
      ops.get += 1;
      if (options.down) throw new Error("R2 is away");
      const bytes = objects.get(key);
      return bytes ? { arrayBuffer: async () => bytes.slice().buffer } : null;
    },
    async head(key) {
      ops.head += 1;
      const bytes = objects.get(key);
      if (!bytes) return null;
      const digest = createHash("sha256").update(bytes).digest();
      return {
        size: options.corruptHead ? bytes.length + 1 : bytes.length,
        checksums: { sha256: digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.length) },
      };
    },
    async put(key, value, putOptions) {
      ops.put += 1;
      const bytes = new Uint8Array(value);
      if (putOptions?.sha256 && putOptions.sha256 !== sha(bytes)) {
        throw new Error("put: The SHA-256 checksum you specified did not match what we received.");
      }
      objects.set(key, bytes);
      return { key, size: bytes.length };
    },
    async delete(keys) {
      ops.delete += 1;
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };
}

/** A migrated database, with node's own handle as `__sqlite`. */
export function makeEnv() {
  const env = testEnv();
  env.FORUM_DB.migrate();
  return Object.assign(env, { __sqlite: env.FORUM_DB.database });
}

const now = () => Math.floor(Date.now() / 1000);

export function seedUser(sqlite, { username, role = "member" }) {
  const { lastInsertRowid } = sqlite.prepare(
    "INSERT INTO users (username, username_key, password_salt, password_hash, role, created_at, totp_enabled) VALUES (?, ?, 's', 'h', ?, ?, ?)",
  ).run(username, username.toLowerCase(), role, now(), role === "member" ? 0 : 1);
  sqlite.prepare("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)").run(lastInsertRowid, now());
  return Number(lastInsertRowid);
}

/** A session made the way api/core/auth.js reads one. */
export function forgeSession(sqlite, userId) {
  const token = randomBytes(33).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(sha(token), userId, csrf, now(), now() + 86400);
  return { cookie: "__Host-wempo_session=" + token, csrf };
}

export function call(env, path, { method = "GET", body, session } = {}) {
  const headers = new Headers(body === undefined ? {} : { "Content-Type": "application/json" });
  if (session) headers.set("Cookie", session.cookie);
  if (session && method !== "GET") {
    headers.set("Origin", ORIGIN);
    headers.set("X-CSRF-Token", session.csrf);
  }
  return worker.fetch(new Request(ORIGIN + path, { method, headers, body: body === undefined ? null : JSON.stringify(body) }), env, { waitUntil() {} });
}
