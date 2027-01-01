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

// The live hub: one Durable Object that holds the WebSocket of every open tab
// and tells a tab when something it shows has changed, so tabs don't have to
// poll (docs/request-budget.md). Without it they poll like before.
//
// Privacy: a signal never carries text. A reply signal is three ids, only for
// replies the public may see, and never to a member in a block pair with
// someone who wrote on that thread. The page then asks the normal routes,
// which apply every rule again.
//
// Cost: the sockets hibernate, so a quiet hub costs only its heartbeat. That's
// why nothing here may use setTimeout or setInterval (they'd keep it awake),
// and why everything that has to outlive a nap is in storage.

/* global WebSocketPair */
import { db } from "../core/db.js";
import { runLookoutTick } from "../lookout/lookout.js";
import { LOOKOUT_PATH } from "../lookout/own-run.js";
import { unreadCount } from "../notifications.js";
import { blocksAround, readNews, readOnline, readOnlineMember, startingPoint } from "./news.js";

export const HEARTBEAT_MS = 50_000;
export const SOCKET_MAX_AGE_MS = 3 * 3_600_000;
export const MAX_SOCKETS_PER_KEY = 30;
const HOUR_MS = 3_600_000;
const MAX_SOCKETS = 5_000;
// A tab says what it watches once per page; this is far above any person.
const MAX_MESSAGES_PER_MINUTE = 60;
const MAX_MESSAGE_CHARS = 100;
// Each unread number is one query, and a run on the free plan gets 50.
const BELLS_PER_LOOK = 20;
const BELL_RETRY_MS = 1_000;
const HELD_LIMIT = 200;
const REPLAY_MS = 15_000;
const REPLAY_LIMIT = 50;
const JUST_STARTED_MS = 30_000;
const PRESENCE_WINDOW_SECONDS = 300;
const ROSTER_MIN_MS = 60_000;
const ROSTER_MS_PER_MEMBER = 600;
const ROSTER_MAX_MS = 10 * 60_000;
// Close codes the page knows: come back now, and slow down.
const CLOSE_RENEW = 4000;
const CLOSE_TOO_CHATTY = 1008;

const watches = (info, reply) => info.watch > 0 && (info.watch === reply.parent || info.watch === reply.root);

const mayHear = (info, authors, apart) =>
  info.staff || info.userId === 0 || !authors.some((author) => apart.get(author)?.has(info.userId));

function send(ws, message) {
  try {
    ws.send(typeof message === "string" ? message : JSON.stringify(message));
  } catch {
    // It closed under us; webSocketClose tidies up.
  }
}

// The post a tab says it shows (0: none), or null for anything else.
function watchedPost(message) {
  if (typeof message !== "string" || message.length > MAX_MESSAGE_CHARS) return null;
  try {
    const watch = JSON.parse(message)?.watch;
    return Number.isSafeInteger(watch) && watch >= 0 ? watch : null;
  } catch {
    return null;
  }
}

// Who mustn't see whom, as the plain list the roster is stored with, and back.
const pairList = (apart) => [...apart].flatMap(([from, others]) => [...others].map((to) => [from, to]));
const fromPairs = (pairs) => new Map([...Map.groupBy(pairs, ([from]) => from)].map(([from, found]) => [from, new Set(found.map(([, to]) => to))]));

// Bigger rosters change more often and cost more to read, so they rest longer.
const rosterRest = (roster) => Math.min(ROSTER_MAX_MS, Math.max(ROSTER_MIN_MS, roster.online.length * ROSTER_MS_PER_MEMBER));

function report(what, error) {
  console.error(`live hub: ${what} failed:`, error instanceof Error ? error.message : "unknown");
}

export class LiveHub {
  // The look that's running, and whether someone asked for one more after it.
  #looking = null;
  #lookAgain = false;
  // Lookout's object only: a read is going on.
  #reading = false;

  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  // Only the Worker can reach this (live.js), never a visitor.
  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/connect") return this.#connect(request);
    if (pathname === "/members") return Response.json({ ids: this.#memberIds() });
    if (pathname === LOOKOUT_PATH) return this.#read();
    if (pathname !== "/poke") return new Response(null, { status: 404 });
    if (this.ctx.getWebSockets().length > 0) {
      if (searchParams.has("roster")) await this.#change({ rosterDirty: true });
      const member = Number(searchParams.get("member"));
      if (member > 0) await this.#updateMember(member).catch((error) => report("roster", error));
      await this.#look();
    }
    return new Response(null, { status: 204 });
  }

  // The minute's reading for Lookout (api/lookout/own-run.js), in an object of
  // its own. A slow one can still be going when the next minute asks.
  async #read() {
    if (this.#reading) return new Response(null, { status: 204 });
    this.#reading = true;
    try {
      await runLookoutTick(this.env);
      return new Response(null, { status: 204 });
    } catch (error) {
      report("lookout", error);
      return new Response(null, { status: 500 });
    } finally {
      this.#reading = false;
    }
  }

  async #connect(request) {
    const visitor = JSON.parse(request.headers.get("X-Live-Visitor") ?? "null");
    if (!visitor) return new Response(null, { status: 400 });
    if (this.ctx.getWebSockets(visitor.key).length >= MAX_SOCKETS_PER_KEY) return new Response(null, { status: 429 });
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response(null, { status: 503 });
    const { 0: page, 1: ours } = new WebSocketPair();
    await this.join(ours, visitor);
    return new Response(null, { status: 101, webSocket: page });
  }

  // visitor: { userId (0 = guest), staff, key (for the limit per place), blocked, unread }
  async join(ws, visitor) {
    const alone = this.ctx.getWebSockets().length === 0;
    // Accepted first: a reply that lands while the rest loads is either found
    // by the next look or covered by "gap".
    this.ctx.acceptWebSocket(ws, [visitor.key]);
    ws.serializeAttachment({ userId: visitor.userId, staff: visitor.staff, watch: 0, at: Date.now(), minute: 0, messages: 0 });
    try {
      if (alone) await this.ctx.storage.deleteAll();
      const { since } = await this.#state();
      const online = await this.#rosterFor(visitor);
      send(ws, {
        t: "hello",
        // The hub only just started looking, so the page may have missed something.
        gap: Date.now() - since < JUST_STARTED_MS,
        ...(online ? { online } : {}),
        ...(visitor.unread === null ? {} : { unread: visitor.unread }),
        build: this.#build(),
      });
    } catch (error) {
      // No hello: the tab keeps polling until the next heartbeat greets it.
      report("join", error);
    }
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_MS);
  }

  async webSocketMessage(ws, message) {
    const info = ws.deserializeAttachment();
    if (!info) return;
    const minute = Math.floor(Date.now() / 60_000);
    const messages = minute === info.minute ? info.messages + 1 : 1;
    if (messages > MAX_MESSAGES_PER_MINUTE) {
      ws.close(CLOSE_TOO_CHATTY, "slow down");
      return;
    }
    const watch = watchedPost(message);
    const next = { ...info, minute, messages, watch: watch ?? info.watch };
    ws.serializeAttachment(next);
    if (!watch) return;
    await this.#replay({ ws, info: next }).catch((error) => report("replay", error));
  }

  // The last one out: an empty hub keeps no alarm and no storage.
  async webSocketClose(ws) {
    if (this.ctx.getWebSockets().some((other) => other !== ws)) return;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  // The heartbeat: says the line is alive, looks for whatever a lost poke
  // missed (cron jobs write too), and retires old sockets, so signing out
  // somewhere else can't leave one open for good.
  async alarm() {
    const clients = this.#clients();
    if (clients.length === 0) {
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_MS);
    const beat = JSON.stringify({ t: "hb", build: this.#build() });
    for (const { ws, info } of clients) {
      // Spread over an hour, so a deploy's wave of reconnects doesn't come back.
      const expired = Date.now() - info.at > SOCKET_MAX_AGE_MS + (info.at % HOUR_MS);
      if (expired) ws.close(CLOSE_RENEW, "renew");
      else send(ws, beat);
    }
    await this.#look();
    await this.#refreshRoster().catch((error) => report("roster", error));
  }

  // --- what's new -----------------------------------------------------------

  // One look at a time; a poke during a look asks for one more after it.
  #look() {
    if (this.#looking) {
      this.#lookAgain = true;
      return this.#looking;
    }
    const run = async () => {
      try {
        do {
          this.#lookAgain = false;
          await this.#lookOnce();
        } while (this.#lookAgain);
      } catch (error) {
        // The cursors haven't moved: the next heartbeat looks again.
        report("look", error);
      } finally {
        this.#looking = null;
      }
    };
    this.#looking = run();
    return this.#looking;
  }

  async #lookOnce() {
    const state = await this.#state();
    const news = await readNews(db(this.env), state.cursors, state.held);
    const visible = news.replies.filter((reply) => reply.visible);
    const before = this.#clients();
    const here = new Set(before.map(({ info }) => info.userId));
    const bells = [...new Set([...state.bells, ...news.bells])].filter((id) => here.has(id));
    const now = Date.now();
    // Read everything before sending anything: if a query fails, nobody was
    // told and the next look starts from the same place.
    const apart = await this.#blocksFor(visible);
    const counts = await this.#unreadCounts(before, bells.slice(0, BELLS_PER_LOOK));
    const later = bells.slice(BELLS_PER_LOOK);
    await this.#change({
      cursors: news.cursors,
      held: news.replies.filter((reply) => !reply.visible).map(({ id }) => id).slice(-HELD_LIMIT),
      bells: later,
      recent: [...state.recent.filter((entry) => now - entry.at < REPLAY_MS), ...visible.map((reply) => ({ at: now, reply }))].slice(-REPLAY_LIMIT),
    });
    // Asked again: a tab that said what it watches while we were reading was
    // too early for "recent" and must not be missed.
    const clients = this.#clients();
    this.#tellReplies(clients, visible, apart);
    for (const { ws, info } of clients) {
      const count = counts.get(`${info.userId} ${info.staff}`);
      if (count !== undefined) send(ws, { t: "unread", count });
    }
    if (later.length > 0) await this.ctx.storage.setAlarm(now + BELL_RETRY_MS);
  }

  #blocksFor(replies) {
    const authors = replies.flatMap((reply) => reply.authors);
    return authors.length > 0 ? blocksAround(db(this.env), authors) : new Map();
  }

  async #unreadCounts(clients, members) {
    // Twice for staff who also have an app without the admin tools open: that one counts like a member's.
    const kinds = new Map(clients.filter(({ info }) => members.includes(info.userId)).map(({ info }) => [`${info.userId} ${info.staff}`, info]));
    return new Map(await Promise.all([...kinds].map(async ([kind, { userId, staff }]) => [kind, await unreadCount(this.env, userId, staff ? "admin" : "member")])));
  }

  #tellReplies(clients, replies, apart) {
    for (const reply of replies) {
      const watching = clients.filter(({ info }) => watches(info, reply));
      // n lets tabs spread out their reads when a lot of them watch.
      const message = JSON.stringify({ t: "reply", id: reply.id, parent: reply.parent, root: reply.root, n: watching.length });
      for (const { ws, info } of watching) if (mayHear(info, reply.authors, apart)) send(ws, message);
    }
  }

  // Replies from the last few seconds, for a tab that said what it watches
  // just after they landed. The tab skips the ones it already shows.
  async #replay({ ws, info }) {
    const { recent, cursors } = await this.#state();
    const missed = new Set(recent.filter(({ at, reply }) => Date.now() - at < REPLAY_MS && watches(info, reply)).map(({ reply }) => reply.id));
    if (missed.size === 0) return;
    // Read again: it may have been hidden or deleted since.
    const { replies } = await readNews(db(this.env), cursors, [...missed]);
    const still = replies.filter((reply) => reply.visible && missed.has(reply.id));
    if (still.length === 0) return;
    this.#tellReplies([{ ws, info }], still, await blocksAround(db(this.env), still.flatMap((reply) => reply.authors)));
  }

  // --- who's online ---------------------------------------------------------

  async #rosterFor(visitor) {
    const known = await this.ctx.storage.get("roster");
    const roster = known && Date.now() - known.at < rosterRest(known) ? known : await this.#readRoster(known);
    const hidden = new Set(visitor.staff ? [] : visitor.blocked);
    const online = roster.online.filter((member) => !hidden.has(member.id));
    if (visitor.userId === 0 || online.some((member) => member.id === visitor.userId)) return online;
    // The roster was read before they came: they'd miss themselves on it.
    const joiner = await readOnlineMember(db(this.env), visitor.userId);
    return joiner ? [...online, joiner].toSorted((a, b) => a.id - b.id) : online;
  }

  async #refreshRoster() {
    const known = await this.ctx.storage.get("roster");
    if (known) {
      const age = Date.now() - known.at;
      const { rosterDirty } = await this.#state();
      const changed = rosterDirty || known.connected !== this.#memberIds().join(",");
      if (age < rosterRest(known) || (!changed && age < ROSTER_MAX_MS)) return;
    }
    await this.#readRoster(known);
  }

  // Reads the roster and tells every tab, if anything on it changed.
  async #readRoster(known) {
    const members = this.#memberIds();
    // Clean from here on: a change while we read makes it dirty again.
    await this.#change({ rosterDirty: false });
    const { online, apart } = await this.#queryRoster(members).catch(async (error) => {
      await this.#change({ rosterDirty: true });
      throw error;
    });
    const pairs = pairList(apart);
    const roster = { at: Date.now(), connected: members.join(","), online, pairs };
    await this.ctx.storage.put("roster", roster);
    const same = known && JSON.stringify([known.online, known.pairs]) === JSON.stringify([online, pairs]);
    if (!same) this.#tellRoster(online, apart);
    return roster;
  }

  // Somebody chose to be seen or not. The rest of the list may rest for
  // minutes, but that choice counts at once: re-read just this one member.
  async #updateMember(userId) {
    const known = await this.ctx.storage.get("roster");
    if (!known) return;
    const member = await readOnlineMember(db(this.env), userId);
    if (known.online.some(({ id }) => id === userId) === Boolean(member)) return;
    const others = known.online.filter(({ id }) => id !== userId);
    const online = [...others, ...(member ? [member] : [])].toSorted((a, b) => a.id - b.id);
    // Every tab is about to hear the whole list, so who mustn't see whom has to
    // be from now too: somebody may have blocked somebody since it was made.
    const pairs = pairList(online.length > 0 ? await blocksAround(db(this.env), online.map(({ id }) => id)) : new Map());
    await this.ctx.storage.put("roster", { ...known, online, pairs });
    this.#tellRoster(online, fromPairs(pairs));
  }

  async #queryRoster(members) {
    const online = await readOnline(db(this.env), members, Math.floor(Date.now() / 1000) - PRESENCE_WINDOW_SECONDS);
    return { online, apart: online.length > 0 ? await blocksAround(db(this.env), online.map(({ id }) => id)) : new Map() };
  }

  #tellRoster(online, apart) {
    const everyone = JSON.stringify({ t: "roster", online });
    for (const { ws, info } of this.#clients()) {
      const hidden = info.staff ? null : apart.get(info.userId);
      send(ws, hidden ? { t: "roster", online: online.filter((member) => !hidden.has(member.id)) } : everyone);
    }
  }

  // --- state ----------------------------------------------------------------

  // { since, cursors, held, bells, recent, rosterDirty }
  async #state() {
    const known = await this.ctx.storage.get("state");
    if (known) return known;
    const start = await startingPoint(db(this.env), HELD_LIMIT);
    // Two tabs can get here together; the first one's starting point stands.
    const raced = await this.ctx.storage.get("state");
    if (raced) return raced;
    const state = { since: Date.now(), ...start, bells: [], recent: [], rosterDirty: false };
    await this.ctx.storage.put("state", state);
    return state;
  }

  // Changes only the named fields, on top of what's stored now: a poke can
  // mark the roster dirty while a look is running. Stored rows count on the
  // free plan, so an unchanged state isn't written.
  async #change(fields) {
    const before = await this.#state();
    const after = { ...before, ...fields };
    if (JSON.stringify(before) !== JSON.stringify(after)) await this.ctx.storage.put("state", after);
  }

  #clients() {
    return this.ctx.getWebSockets().map((ws) => ({ ws, info: ws.deserializeAttachment() })).filter(({ info }) => info);
  }

  #memberIds() {
    return [...new Set(this.#clients().map(({ info }) => info.userId))].filter((id) => id > 0).toSorted((a, b) => a - b);
  }

  // The same stamp the page carries. A deploy closes every socket, so tabs
  // hear about the new build as they come back.
  #build() {
    return this.env.VERSION ? [this.env.VERSION, this.env.COMMIT_SHA].filter(Boolean).join("@") : "";
  }
}
