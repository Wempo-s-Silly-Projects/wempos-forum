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

// Talks to one forum: the same API the website uses, with the same session
// cookie and the same checks.
import { randomUUID } from "node:crypto";
import { solve } from "./altcha.js";
import { Oops } from "./oops.js";

const COOKIE = "__Host-wempo_session";
const TIMEOUT_MS = 30_000;
// The forum says something at least every 50 seconds.
const SILENCE_MS = 130_000;
const FIRST_RETRY_MS = 5_000;
const MOST_FAILURES = 5;
const STEADY_MS = 60_000;
const SPREAD_PER_READER_MS = 20;
const SPREAD_MOST_MS = 5_000;
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
const NEEDS_BROWSER = "the forum has its browser captcha on, and this app can't do that one. "
  + "until the forum lets apps in, you can read without signing in: feed, board and post work.";

/** "wempos-forum.com" or a whole address, as an origin. Plain http only on this computer. */
export function siteOrigin(text) {
  const address = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !["https:", "http:"].includes(url.protocol)) throw new Oops(`"${text}" isn't a website.`);
  if (url.protocol === "http:" && !LOCAL.has(url.hostname)) throw new Oops("that address has no https, so your password would travel in the open. use https.");
  return url.origin;
}

/** What a reply says went wrong, in words. */
function troubleIn({ status, body, retryAfter }) {
  if (status === 401 && body?.error === "captcha required") return NEEDS_BROWSER;
  const words = typeof body?.error === "string" ? body.error : `the forum answered ${status} and didn't say why.`;
  const details = [
    body?.reason && `reason: ${body.reason}`, body?.expiresAt && `until: ${body.expiresAt}`, body?.caseId && `case: ${body.caseId}`,
    status === 429 && retryAfter && `try again in ${retryAfter} seconds`,
  ].filter(Boolean);
  return [words, ...details].join("\n");
}

export class Forum {
  #kept;
  #keep;

  /** `kept` is { cookie, csrf, altcha } from last time; `keep({ cookie, changes })` saves it. */
  constructor(site, { kept = {}, keep = () => {}, version = "0", silenceMs = SILENCE_MS } = {}) {
    this.site = site;
    this.silenceMs = silenceMs;
    this.#kept = { ...kept };
    this.#keep = keep;
    this.client = `cli-node/${version}`;
  }

  #remember(changes) {
    const { cookie } = this.#kept;
    this.#kept = { ...this.#kept, ...changes };
    this.#keep({ cookie, changes });
  }

  get altcha() { return this.#kept.altcha; }

  /** The id of who's signed in, from the last time the forum said so. */
  get me() { return this.#kept.me && Number(this.#kept.me); }

  #body({ json, files, fields, bytes }) {
    if (bytes) return { body: bytes };
    if (!files) return json === undefined ? {} : { body: JSON.stringify(json), headers: { "Content-Type": "application/json" } };
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) for (const one of [value].flat()) form.append(name, String(one));
    for (const { field, files: list } of files) for (const file of list) form.append(field, new Blob([file.bytes]), file.name);
    return { body: form };
  }

  /** Which program this is, and for whom. */
  #who() {
    return {
      "X-Wempo-Client": this.client, "User-Agent": `wempos-forum-cli (${this.client})`,
      ...(this.#kept.cookie && { Cookie: `${COOKIE}=${this.#kept.cookie}` }),
      ...(this.#kept.altcha && { "X-Altcha-Solution": this.#kept.altcha }),
    };
  }

  /**
   * The live connection: `hear(message)` gets what public/js/core/live.js gets.
   * A forum without one only gives silence, so look now and then too, while
   * isOn() is false. watch(id) asks for a post's replies.
   */
  listen(hear) {
    let socket = null;
    let timer;
    let greetedAt = 0;
    let watched = 0;
    let failures = 0;
    this.hasListened = true;
    const say = () => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ watch: watched })); };
    // Lets go right away: a connection that died never says goodbye.
    const drop = () => {
      const old = socket;
      socket = null;
      clearTimeout(timer);
      old?.close();
    };
    const lost = () => {
      if (greetedAt && Date.now() - greetedAt >= STEADY_MS) failures = 0;
      drop();
      greetedAt = 0;
      failures += 1;
      // Spread out, so a release doesn't bring everybody back in one second.
      if (failures < MOST_FAILURES) timer = setTimeout(connect, FIRST_RETRY_MS * 4 ** failures * (0.5 + Math.random() / 2));
    };
    const quiet = () => { clearTimeout(timer); timer = setTimeout(lost, this.silenceMs); };
    const connect = () => {
      const mine = new WebSocket(`${this.site.replace(/^http/, "ws")}/api/live`, { headers: { ...this.#who(), Origin: this.site } });
      const isMine = (work) => (event) => { if (socket === mine) work(event); };
      socket = mine;
      quiet();
      mine.onopen = isMine(say);
      mine.onerror = () => {};
      mine.onclose = isMine(lost);
      mine.onmessage = isMine(({ data }) => {
        quiet();
        let message;
        try { message = JSON.parse(data); } catch { return; }
        if (message?.t === "hello") greetedAt = Date.now();
        if (message?.t !== "reply") { if (message?.t) hear(message); return; }
        // With many readers they don't all ask in the same moment.
        setTimeout(isMine(() => hear(message)), Math.random() * Math.min(SPREAD_MOST_MS, (Number(message.n) || 1) * SPREAD_PER_READER_MS));
      });
    };
    connect();
    return {
      isOn: () => greetedAt > 0,
      watch: (id) => { watched = id; say(); },
      stop: drop,
    };
  }

  async #once(request, key) {
    const isWrite = request.method !== "GET";
    const { body, headers } = this.#body(request);
    const url = this.site + request.path;
    if (new URL(url).origin !== this.site) throw new Oops("that address isn't on this forum.");
    let reply;
    try {
      reply = await fetch(url, {
        method: request.method, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          Accept: request.accept ?? "application/json", ...this.#who(), ...headers,
          ...(isWrite && { Origin: this.site, "X-CSRF-Token": this.#kept.csrf ?? "", "Idempotency-Key": key }),
        },
      });
      const read = Buffer.from(await reply.arrayBuffer());
      this.#takeCookie(reply.headers.getSetCookie());
      return {
        status: reply.status, headers: reply.headers, bytes: read, retryAfter: reply.headers.get("Retry-After"),
        body: this.#parse(read, reply.headers.get("Content-Type"), isWrite),
      };
    } catch (error) {
      if (error instanceof Oops) throw error;
      const why = error.name === "TimeoutError" ? "it took too long" : error.cause?.code ?? error.message;
      throw new Oops(`couldn't reach ${this.site} (${why}).${isWrite ? " check if it went through before you try again." : ""}`);
    }
  }

  #parse(bytes, type, isWrite) {
    if (!type?.includes("json")) return null;
    try {
      return JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Oops(`the forum's answer got cut off.${isWrite ? " check if it went through before you try again." : " try again."}`);
    }
  }

  #takeCookie(cookies) {
    const line = cookies.find((cookie) => cookie.startsWith(`${COOKIE}=`));
    if (!line) return;
    const value = line.slice(COOKIE.length + 1).split(";")[0];
    this.#remember(value && !/;\s*max-age=0\b/i.test(line) ? { cookie: value } : { cookie: undefined, csrf: undefined, me: undefined });
  }

  /** Who's signed in here: { user, unreadNotifications }. Also gets the token that writes need. */
  async session() {
    const { body } = await this.#answered({ method: "GET", path: "/api/session" });
    const { csrfToken, ...session } = body ?? {};
    if (csrfToken) this.#remember({ csrf: csrfToken, me: session.user ? String(session.user.id) : undefined });
    return session;
  }

  /** Asks, does the app captcha when the forum wants it, and gets a fresh token when the old one ran out. */
  async #answered(request) {
    const key = randomUUID();
    let reply = await this.#once(request, key);
    if (reply.status === 403 && reply.body?.code === "captcha_required" && reply.body.challenge) {
      this.#remember({ altcha: solve(reply.body) });
      reply = await this.#once(request, key);
    }
    if (reply.status === 403 && reply.body?.code === "csrf_stale") {
      await this.session();
      reply = await this.#once(request, key);
    }
    if (reply.status >= 200 && reply.status < 300) return reply;
    if (reply.status >= 300 && reply.status < 400) throw new Oops("the forum sent this somewhere else, so it stopped here.", reply);
    throw new Oops(troubleIn(reply), reply);
  }

  /** request: { method, path, json | files + fields | bytes, accept }. Gives { status, headers, bytes, body }. */
  async ask(request) {
    if (request.method !== "GET" && !this.#kept.csrf) await this.session();
    return this.#answered(request);
  }

  /** Signs out here, whatever the forum says. */
  forget() {
    this.#remember({ cookie: undefined, csrf: undefined, me: undefined });
  }
}
