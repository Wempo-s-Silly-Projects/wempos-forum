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

/* global TextEncoder, URL, atob, crypto, fetch, setTimeout */
// What every call to the forum goes through: the key, the errors, waiting when
// the forum says to, and never posting twice. forum.js has the calls themselves.
// Nothing here needs a package: Node 22.18 or newer, Deno, Bun or a Worker.

const RETRY_WAITS_MS = [1000, 5000];
/** Longer than this isn't "slow down", it's "come back tomorrow". */
const LONGEST_WAIT_MS = 90_000;
const MESSAGE_AGE_SECONDS = 5 * 60;
const encoder = new TextEncoder();

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** The forum said no. `code` is short and stays the same, the message is for people. */
export class ForumError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code?: string | null, retryAfter?: number | null }} [facts]
   */
  constructor(message, { status = 0, code = null, retryAfter = null } = {}) {
    super(message);
    this.name = "ForumError";
    this.status = status;
    this.code = code;
    /** Seconds to wait, or null when the forum didn't say. */
    this.retryAfter = retryAfter;
  }
}

async function errorFrom(reply) {
  const body = await reply.json().catch(() => ({}));
  const wait = Number(reply.headers.get("Retry-After"));
  return new ForumError(body.error ?? `the forum answered ${reply.status}`, { status: reply.status, code: body.code ?? null, retryAfter: wait > 0 ? wait : null });
}

/** How long to wait before trying again, or null when another try is no use. */
function waitFor(error, tries) {
  if (tries >= RETRY_WAITS_MS.length) return null;
  if (error.status !== 0 && error.status !== 429 && error.status < 500) return null;
  const wait = error.retryAfter === null ? RETRY_WAITS_MS[tries] : error.retryAfter * 1000;
  return wait <= LONGEST_WAIT_MS ? wait : null;
}

export class ForumCaller {
  #key;

  /**
   * @param {{ url: string, key?: string, fetch?: typeof fetch, wait?: (ms: number) => Promise<unknown> }} options
   *   url: the forum's address. key: "wk_..." from its settings; without one you read as a guest.
   */
  constructor({ url, key = "", fetch: fetcher = (...sent) => fetch(...sent), wait = pause }) {
    this.url = new URL(url).origin;
    this.#key = key;
    this.fetch = fetcher;
    this.wait = wait;
  }

  async #once(method, address, headers, body) {
    let reply;
    try {
      reply = await this.fetch(address, { method, headers, body, redirect: "error" });
    } catch (error) {
      throw new ForumError(`couldn't reach the forum: ${error.message}`);
    }
    if (!reply.ok) throw await errorFrom(reply);
    const isJson = reply.headers.get("Content-Type")?.includes("json");
    return isJson ? reply.json() : reply.arrayBuffer();
  }

  /**
   * One request. Reads, and posts and replies (they carry a mark, so they can't
   * land twice), are tried again when the network or the forum trips.
   * @param {string} method
   * @param {string} path
   * @param {{ query?: Record<string, unknown>, body?: unknown, neverTwice?: boolean }} [parts]
   */
  async ask(method, path, { query = {}, body, neverTwice = false } = {}) {
    const address = new URL(this.url + path);
    for (const [name, value] of Object.entries(query)) if (value !== undefined && value !== null) address.searchParams.set(name, String(value));
    const headers = {
      Accept: "application/json",
      ...(this.#key ? { Authorization: `Bearer ${this.#key}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(neverTwice ? { "Idempotency-Key": crypto.randomUUID() } : {}),
    };
    const sent = body === undefined ? undefined : JSON.stringify(body);
    for (let tries = 0; ; tries += 1) {
      try {
        return await this.#once(method, address.href, headers, sent);
      } catch (error) {
        // "Slow down" means nothing happened yet, so that one is always safe to send again.
        const isSafe = method === "GET" || neverTwice || error.status === 429;
        const wait = error instanceof ForumError && isSafe ? waitFor(error, tries) : null;
        if (wait === null) throw error;
        await this.wait(wait);
      }
    }
  }
}

/**
 * Checks that a webhook call is really from the forum, and gives what it says:
 * { id, type, timestamp, data }. Throws when it isn't, or when it's an old one
 * sent again. Pass the body as the text that came in, not parsed. The same `id`
 * can come more than once, so remember which ones you've had.
 * @param {string} secret "whsec_..."
 * @param {(name: string) => string | null | undefined} header reads one header, lowercase
 * @param {string} body
 */
export async function readWebhook(secret, header, body) {
  const [id, sentAt, signatures] = ["webhook-id", "webhook-timestamp", "webhook-signature"].map((name) => header(name) ?? "");
  const age = Math.abs(Date.now() / 1000 - Number(sentAt));
  if (!id || !sentAt || !(age <= MESSAGE_AGE_SECONDS)) throw new ForumError("that webhook call is too old, or its headers are missing");
  const bytes = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", bytes(secret.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = encoder.encode(`${id}.${sentAt}.${body}`);
  for (const signature of signatures.split(" ")) {
    const [version, value = ""] = signature.split(",");
    if (version !== "v1" || !/^[A-Za-z0-9+/]+=*$/.test(value)) continue;
    if (await crypto.subtle.verify("HMAC", key, bytes(value), signed)) return { id, ...JSON.parse(body) };
  }
  throw new ForumError("that webhook call isn't from the forum: the signature doesn't fit");
}
