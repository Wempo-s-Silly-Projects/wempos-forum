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
import { relativeTime } from "./show.js";
import { makeWords } from "./words.js";

/** What forums call the session cookie: 4.5.0 and up, everything before that, and Classic. */
const COOKIES = ["__Host-wempo_session", "wempo_session", "wempos_forum_classic_session"];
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
  + "you can read without signing in: feed, board and post work. to sign in, try just: signin (that goes through the website, "
  + "where the forum has that). if it has API keys, make one there (settings, security) and come in with: signin --key";

const OLD_CAPTCHA = "this forum has a captcha there that needs a browser, and this app can't do that one. reading works without it: feed, board and post.";

/** "wempos-forum.com" or a whole address, as an origin. Plain http only on this computer. */
export function siteOrigin(text) {
  const address = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !["https:", "http:"].includes(url.protocol)) throw new Oops(`"${text}" isn't a website.`);
  if (url.protocol === "http:" && !LOCAL.has(url.hostname)) throw new Oops("that address has no https, so your password would travel in the open. use https.");
  return url.origin;
}

/** An older forum's captcha, that goes along with a sign-in or a post: 2.0 to 5.97.1, and Classic. */
const wantsHuman = ({ status, body }) => status === 403 && (body?.code === "human_check_required" || /^human verification/i.test(body?.error ?? ""));
/** Before 5.97 the token had no code when it ran out, only words. */
const isStale = ({ status, body }) => status === 403 && (body?.code === "csrf_stale" || /^your security token is out of date/i.test(body?.error ?? ""));
/** What a forum up to 5.97 says about an address it doesn't have. */
export const NO_ADDRESS = "That API endpoint does not exist.";

/** What a reply says went wrong, in words. */
function troubleIn({ status, body, retryAfter }, { say }) {
  if (wantsHuman({ status, body })) return OLD_CAPTCHA;
  if (status === 401 && body?.error === "captcha required") return NEEDS_BROWSER;
  const plain = typeof body?.error === "string" ? body.error : `the forum answered ${status} and didn't say why.`;
  // The reader's own words for it, by its code.
  const code = typeof body?.code === "string" && /^[a-z][a-z0-9_]*$/.test(body.code) ? body.code : null;
  const words = code ? say(`errors.${code.replace(/_([a-z0-9])/g, (_, next) => next.toUpperCase())}`, plain) : plain;
  const details = [
    body?.reason && `reason: ${body.reason}`, body?.caseId && `case: ${body.caseId}`,
    body?.banned && (typeof body.expiresAt === "number" ? `you're back ${relativeTime(body.expiresAt, Math.floor(Date.now() / 1000))}` : "no end date is set"),
    body?.banned && "ask them to lift it: appeal <your name>",
    status === 429 && retryAfter && `try again in ${retryAfter} seconds`,
  ].filter(Boolean);
  return [words, ...details].join("\n");
}

export class Forum {
  #kept;
  #keep;

  /** `kept` is { cookie, name (of the cookie), csrf, altcha } or { key } from last time; `keep({ cookie, changes })` saves it. */
  constructor(site, { kept = {}, keep = () => {}, version = "0", silenceMs = SILENCE_MS } = {}) {
    this.site = site;
    this.silenceMs = silenceMs;
    this.#kept = { ...kept };
    this.#keep = keep;
    this.client = `cli-node/${version}`;
    this.words = makeWords();
  }

  #remember(changes) {
    const { cookie } = this.#kept;
    this.#kept = { ...this.#kept, ...changes };
    this.#keep({ cookie, changes });
  }

  /** Signed in with an API key instead of a password. It never travels together with a cookie. */
  get hasKey() { return Boolean(this.#kept.key); }

  /** Signs in with a key made on the website. Gives { id, username, role, scopes }. */
  async useKey(key) {
    if (!/^wk_[\w-]{16,200}$/.test(key)) throw new Oops("that doesn't look like an API key. they start with wk_.");
    const before = this.#kept;
    this.#kept = { key };
    try {
      const { body } = await this.#answered({ method: "GET", path: "/api/key/whoami" });
      if (!Number.isSafeInteger(body?.id)) throw new Oops("the forum didn't say whose key that is.");
      this.#kept = before;
      this.#remember({ cookie: undefined, name: undefined, csrf: undefined, key, me: String(body.id) });
      return body;
    } catch (error) {
      this.#kept = before;
      throw error;
    }
  }

  /** Can people sign in to apps on this forum's website? */
  async hasAppSignIn() {
    // Asked without the API key: a key may not ask this, and it may be gone.
    const before = this.#kept;
    if (this.hasKey) this.#kept = {};
    try {
      const { status, body } = await this.#once({ method: "GET", path: "/api/app-signin" }, "");
      return status === 200 && body?.version === 1;
    } finally {
      this.#kept = before;
    }
  }

  /** Trades the website's code for a session of this program's own. Gives who that is. */
  async redeem(verifier, code) {
    // A key never travels together with a cookie. An old cookie just gets replaced.
    if (this.hasKey) this.forget();
    const { body } = await this.#answered({ method: "POST", path: "/api/app-signin/redeem", json: { verifier, code } });
    if (!this.#kept.cookie || !Number.isSafeInteger(body?.user?.id) || typeof body.csrfToken !== "string") throw new Oops("that didn't sign you in. try again.");
    this.#remember({ csrf: body.csrfToken, me: String(body.user.id) });
    return body.user;
  }

  async #keySession() {
    const { body: user } = await this.#answered({ method: "GET", path: "/api/key/whoami" });
    const unread = user.scopes?.includes("unread") ? (await this.#answered({ method: "GET", path: "/api/key/unread" })).body?.unread : 0;
    return { user, unreadNotifications: unread };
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
    const program = { "X-Wempo-Client": this.client, "User-Agent": `wempos-forum-cli (${this.client})` };
    if (this.#kept.key) return { ...program, Authorization: `Bearer ${this.#kept.key}` };
    return {
      ...program,
      ...(this.#kept.cookie && { Cookie: `${this.#kept.name ?? COOKIES[0]}=${this.#kept.cookie}` }),
      ...(this.#kept.altcha && { "X-Altcha-Solution": this.#kept.altcha }),
    };
  }

  /**
   * The live connection: `hear(message)` gets what public/js/core/live.js gets.
   * A forum without one only gives silence, so look now and then too, while
   * isOn() is false. watch(id) asks for a post's replies.
   */
  listen(hear) {
    // It doesn't take keys.
    if (this.hasKey) return { isOn: () => false, watch: () => {}, stop: () => {} };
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
      throw new Oops(`couldn't reach ${this.site} (${why}).${isWrite ? " check if it went through before you try again." : ""}`, { isOffline: true });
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
    if (this.hasKey) return;
    for (const line of cookies) {
      const name = COOKIES.find((one) => line.startsWith(`${one}=`));
      if (!name) continue;
      const value = line.slice(name.length + 1).split(";")[0];
      const isGone = !value || /;\s*max-age=0\b/i.test(line);
      this.#remember(isGone ? { cookie: undefined, name: undefined, csrf: undefined, me: undefined } : { cookie: value, name: name === COOKIES[0] ? undefined : name });
      return;
    }
  }

  /** Who's signed in here: { user, unreadNotifications }. Also gets the token that writes need. */
  async session() {
    if (this.hasKey) return this.#keySession();
    const { body } = await this.#answered({ method: "GET", path: "/api/session" });
    const { csrfToken, ...session } = body ?? {};
    if (csrfToken) this.#remember({ csrf: csrfToken, me: session.user ? String(session.user.id) : undefined });
    return session;
  }

  /** Asks, does the app captcha when the forum wants it, and gets a fresh token when the old one ran out. */
  async #answered(request) {
    const key = request.key ?? randomUUID();
    let reply = await this.#once(request, key);
    if (reply.status === 403 && reply.body?.code === "captcha_required" && reply.body.challenge) {
      this.#remember({ altcha: solve(reply.body) });
      reply = await this.#once(request, key);
    }
    if (wantsHuman(reply)) {
      // Some of them have a captcha an app can do. The answer goes in with the rest.
      const asked = await this.#once({ method: "GET", path: "/api/altcha/challenge" }, key);
      if (asked.status === 200 && asked.body?.challenge) {
        const altcha = solve(asked.body);
        reply = await this.#once({ ...request, ...(request.files ? { fields: { ...request.fields, altcha } } : { json: { ...request.json, altcha } }) }, key);
      }
    }
    if (isStale(reply)) {
      await this.session();
      reply = await this.#once(request, key);
    }
    if (reply.status >= 200 && reply.status < 300) return reply;
    if (reply.status >= 300 && reply.status < 400) throw new Oops("the forum sent this somewhere else, so it stopped here.", reply);
    throw new Oops(troubleIn(reply, this.words), reply);
  }

  /** request: { method, path, json | files + fields | bytes, accept, key }. The forum does two with the same `key` once. Gives { status, headers, bytes, body }. */
  async ask(request) {
    if (request.method !== "GET" && !this.#kept.csrf && !this.hasKey) await this.session();
    return this.#answered(request);
  }

  /** Its version, like "5.97.14" or "3.1.0classic". "" when it won't say. */
  async version() {
    const path = (at) => this.#once({ method: "GET", path: at }, "");
    const { status, body } = await path("/api/version");
    if (status === 200 && typeof body?.version === "string") return body.version.slice(0, 40);
    if (status !== 404 || body?.error !== NO_ADDRESS) return "";
    // Older than 2.2.0. Notifications came with 2.0.0.
    return (await path("/api/me/notifications")).status === 404 ? "1.0.0" : "2.0.0";
  }

  /** Its name, or a trouble when it isn't a Wempo's Forum. */
  async name(hasBranding) {
    const { status, body } = await this.#once({ method: "GET", path: "/api/session" }, "");
    const isClosed = (status === 401 && body?.error === "captcha required") || (status === 503 && typeof body?.error === "string");
    if (!isClosed && !(status === 200 && typeof body?.csrfToken === "string")) throw new Oops(`${this.site} doesn't look like a Wempo's Forum.`);
    const branding = hasBranding && !isClosed ? (await this.#once({ method: "GET", path: "/api/branding" }, "")).body : null;
    return typeof branding?.name === "string" ? branding.name.slice(0, 60) : "";
  }

  /** The website's texts in one language, or null. */
  async texts(code) {
    const { status, body } = await this.#once({ method: "GET", path: `/locales/${code}.json` }, "");
    return status === 200 && body && typeof body === "object" ? body : null;
  }

  /** Signs out here, whatever the forum says. */
  forget() {
    this.#remember({ key: undefined, cookie: undefined, name: undefined, csrf: undefined, me: undefined });
  }
}
