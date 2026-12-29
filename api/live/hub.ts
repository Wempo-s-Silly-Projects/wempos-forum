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

// The live connection's hub: one Durable Object that holds every open tab's
// WebSocket and tells a tab when something it shows has changed. It replaces
// the tabs' polling (docs/request-budget.md); polling stays as the fallback.
//
// Privacy: a signal never carries text. A reply signal is three ids, sent
// only for replies the public may see (publicChainSql), and never to a member
// who is in a block pair with an author on that thread. The page then asks
// the normal routes, which apply the visibility law again.
//
// Cost: the sockets use the hibernation API, so an idle hub costs nothing but
// its heartbeat alarm. Nothing here may use setTimeout or setInterval, which
// would keep it awake. Whatever must outlive a nap is in storage.
import { forumDb } from "../core/forum-db.ts";
import { unreadCount } from "../notifications.ts";
import { blockPairs, readJoiner, readNews, readOnline, startingPoint } from "./scan.ts";
import type { BlockPairs, Cursors, NewReply, News, OnlineMember } from "./scan.ts";

export const HEARTBEAT_MS = 50_000;
export const SOCKET_MAX_AGE_MS = 3 * 3_600_000;
export const MAX_SOCKETS_PER_KEY = 30;
const MAX_SOCKETS = 5_000;
// A tab says what it watches once per page; this is far above any person.
const MAX_MESSAGES_PER_MINUTE = 60;
const MAX_MESSAGE_CHARS = 100;
// Each unread number is one query; a Worker run on the free plan gets 50.
const BELLS_PER_RUN = 20;
const BELL_RETRY_MS = 1_000;
const HELD_LIMIT = 200;
const REPLAY_MS = 15_000;
const REPLAY_LIMIT = 50;
const JUST_STARTED_MS = 30_000;
const PRESENCE_WINDOW_SECONDS = 300; // api/chat.ts PRESENCE_WINDOW
const ROSTER_MIN_MS = 60_000;
const ROSTER_MS_PER_MEMBER = 600;
const ROSTER_MAX_MS = 10 * 60_000;

const CLOSE_RENEW = 4000;
const CLOSE_TOO_CHATTY = 1008;

// What the Worker knows about a new connection (live.ts).
export interface LiveVisitor {
  readonly userId: number; // 0 = guest
  readonly staff: boolean;
  readonly key: string; // for the per-place socket limit
  readonly blocked: readonly number[];
  readonly unread: number | null;
}

// What a socket remembers through hibernation.
interface Attachment {
  readonly userId: number;
  readonly staff: boolean;
  readonly watch: number;
  readonly at: number;
  readonly minute: number;
  readonly messages: number;
}

interface HubState {
  readonly since: number;
  readonly cursors: Cursors;
  readonly held: readonly number[];
  readonly bells: readonly number[];
  readonly recent: readonly { readonly at: number; readonly reply: NewReply }[];
  readonly rosterDirty: boolean;
}

interface Roster {
  readonly at: number;
  readonly connected: string;
  readonly online: readonly OnlineMember[];
  readonly pairs: readonly (readonly [number, number])[];
}

interface Client { readonly ws: WebSocket; readonly info: Attachment }

// Block pairs as a plain list, the way the roster is stored, and back.
const pairList = (pairs: BlockPairs): Roster["pairs"] =>
  [...pairs].flatMap(([from, to]) => [...to].map((id) => [from, id] as const));
function pairMap(list: Roster["pairs"]): Map<number, Set<number>> {
  const pairs = new Map<number, Set<number>>();
  for (const [from, to] of list) pairs.set(from, new Set([...(pairs.get(from) ?? []), to]));
  return pairs;
}

const watches = (info: Attachment, reply: NewReply): boolean =>
  info.watch > 0 && (info.watch === reply.parent || info.watch === reply.root);

const mayHear = (info: Attachment, authors: readonly number[], pairs: BlockPairs): boolean =>
  info.staff || info.userId === 0 || !authors.some((author) => pairs.get(author)?.has(info.userId));

function send(ws: WebSocket, message: string): void {
  try {
    ws.send(message);
  } catch {
    // It closed under us; webSocketClose tidies up.
  }
}

function watchedPost(message: unknown): number | null {
  if (typeof message !== "string" || message.length > MAX_MESSAGE_CHARS) return null;
  try {
    const watch: unknown = (JSON.parse(message) as { watch?: unknown } | null)?.watch;
    return typeof watch === "number" && Number.isSafeInteger(watch) && watch >= 0 ? watch : null;
  } catch {
    return null;
  }
}

export class LiveHub {
  readonly ctx: DurableObjectState;
  readonly env: Env;
  private running: Promise<void> | null = null;
  private again = false;

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }

  // Only the Worker can reach this (live.ts), never a visitor.
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/poke") {
      if (this.ctx.getWebSockets().length > 0) {
        if (url.searchParams.has("roster")) await this.markRosterDirty();
        const member = Number(url.searchParams.get("member"));
        if (member > 0) await this.updateRosterMember(member);
        await this.scan();
      }
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/members") return Response.json({ ids: this.memberIds() });
    if (url.pathname === "/connect") return this.connect(request);
    return new Response(null, { status: 404 });
  }

  private async connect(request: Request): Promise<Response> {
    const visitor = JSON.parse(request.headers.get("X-Live-Visitor") ?? "null") as LiveVisitor | null;
    if (!visitor) return new Response(null, { status: 400 });
    if (this.ctx.getWebSockets(visitor.key).length >= MAX_SOCKETS_PER_KEY) return new Response(null, { status: 429 });
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response(null, { status: 503 });
    const pair = new WebSocketPair();
    await this.join(pair[1], visitor);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async join(ws: WebSocket, visitor: LiveVisitor): Promise<void> {
    const alone = this.ctx.getWebSockets().length === 0;
    // Accepted first: a reply that lands while the rest loads is either seen
    // by the next scan or covered by "gap" below.
    this.ctx.acceptWebSocket(ws, [visitor.key]);
    this.setInfo(ws, { userId: visitor.userId, staff: visitor.staff, watch: 0, at: Date.now(), minute: 0, messages: 0 });
    try {
      if (alone) await this.ctx.storage.deleteAll();
      const state = await this.ensureState();
      const online = await this.rosterForJoin(visitor);
      send(ws, JSON.stringify({
        t: "hello",
        // The hub only just started looking, so the page may have missed something.
        gap: Date.now() - state.since < JUST_STARTED_MS,
        ...(online ? { online } : {}),
        ...(visitor.unread === null ? {} : { unread: visitor.unread }),
        build: this.build(),
      }));
    } catch (error) {
      this.report("join", error);
      // No hello: the tab keeps polling until the next heartbeat greets it.
    }
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_MS);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const info = this.info(ws);
    if (!info) return;
    const minute = Math.floor(Date.now() / 60_000);
    const messages = minute === info.minute ? info.messages + 1 : 1;
    if (messages > MAX_MESSAGES_PER_MINUTE) {
      ws.close(CLOSE_TOO_CHATTY, "slow down");
      return;
    }
    const watch = watchedPost(message);
    const next = { ...info, minute, messages, watch: watch ?? info.watch };
    this.setInfo(ws, next);
    if (!watch) return;
    try {
      await this.replay({ ws, info: next });
    } catch (error) {
      this.report("replay", error);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    if (this.ctx.getWebSockets().some((other) => other !== ws)) return;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  // The heartbeat. It tells tabs the line is alive, looks for anything a lost
  // poke missed (cron jobs write too), refreshes the roster and retires old
  // sockets so a sign-out elsewhere can't leave one open for good.
  async alarm(): Promise<void> {
    const clients = this.clients();
    if (clients.length === 0) {
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_MS);
    const beat = JSON.stringify({ t: "hb", build: this.build() });
    for (const { ws, info } of clients) {
      // Spread by up to an hour, so a deploy's reconnect wave doesn't repeat.
      const age = Date.now() - info.at;
      if (age > SOCKET_MAX_AGE_MS + (info.at % 3_600_000)) ws.close(CLOSE_RENEW, "renew");
      else send(ws, beat);
    }
    await this.scan();
    try {
      await this.refreshRoster(false);
    } catch (error) {
      this.report("roster", error);
    }
  }

  // --- looking for news ---------------------------------------------------

  // One look at a time; a poke during a look asks for one more after it.
  private scan(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.look();
        } while (this.again);
      } catch (error) {
        // The cursors haven't moved: the next heartbeat looks again.
        this.report("scan", error);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async look(): Promise<void> {
    const state = await this.ensureState();
    const news = await readNews(forumDb(this.env), state.cursors, state.held);
    const visible = news.replies.filter((reply) => reply.visible);
    const clients = this.clients();
    const owners = new Set(clients.map(({ info }) => info.userId));
    const bells = [...new Set([...state.bells, ...news.bells])].filter((id) => owners.has(id));
    const now = Date.now();
    const next: HubState = {
      ...state,
      cursors: news.cursors,
      held: news.replies.filter((reply) => !reply.visible).map((reply) => reply.id).slice(-HELD_LIMIT),
      bells: bells.slice(BELLS_PER_RUN),
      recent: [...state.recent.filter((entry) => now - entry.at < REPLAY_MS), ...visible.map((reply) => ({ at: now, reply }))]
        .slice(-REPLAY_LIMIT),
    };
    // Read everything first: if a query fails, nothing was sent and the next
    // look starts from the same place.
    const pairs = await this.pairsFor(clients, visible, news);
    const counts = await this.unreadCounts(clients, bells.slice(0, BELLS_PER_RUN));
    await this.saveState(state, next);
    this.tellReplies(clients, visible, pairs);
    this.tellChats(clients, news, pairs);
    for (const { ws, info } of clients) {
      const count = counts.get(info.userId);
      if (count !== undefined) send(ws, JSON.stringify({ t: "unread", count }));
    }
    if (next.bells.length > 0) await this.ctx.storage.setAlarm(Date.now() + BELL_RETRY_MS);
  }

  private async pairsFor(clients: readonly Client[], visible: readonly NewReply[], news: News): Promise<BlockPairs> {
    const authors = [
      ...visible.filter((reply) => clients.some(({ info }) => watches(info, reply))).flatMap((reply) => reply.authors),
      ...news.chats.map((chat) => chat.author),
    ];
    return authors.length > 0 ? blockPairs(forumDb(this.env), authors) : new Map();
  }

  private tellReplies(clients: readonly Client[], replies: readonly NewReply[], pairs: BlockPairs): void {
    for (const reply of replies) {
      const watching = clients.filter(({ info }) => watches(info, reply));
      // n lets the tabs spread out their reads when a lot of them watch.
      const message = JSON.stringify({ t: "reply", id: reply.id, parent: reply.parent, root: reply.root, n: watching.length });
      for (const { ws, info } of watching) {
        if (mayHear(info, reply.authors, pairs)) send(ws, message);
      }
    }
  }

  private tellChats(clients: readonly Client[], news: News, pairs: BlockPairs): void {
    for (const { ws, info } of clients) {
      if (info.userId === 0) continue;
      const kinds = new Set(news.chats
        .filter((chat) => (chat.to === null || chat.to.includes(info.userId)) && mayHear(info, [chat.author], pairs))
        .map((chat) => chat.kind));
      for (const kind of kinds) send(ws, JSON.stringify({ t: kind }));
    }
  }

  private async unreadCounts(clients: readonly Client[], owners: readonly number[]): Promise<Map<number, number>> {
    const staff = new Set(clients.filter(({ info }) => info.staff).map(({ info }) => info.userId));
    const counted = await Promise.all(owners.map(async (id): Promise<[number, number]> =>
      [id, await unreadCount(this.env, id, staff.has(id) ? "admin" : "member")]));
    return new Map(counted);
  }

  // Replies from the last few seconds, for a tab that said what it watches a
  // moment after they landed. The tab skips the ones it already shows.
  private async replay({ ws, info }: Client): Promise<void> {
    const state = await this.ctx.storage.get<HubState>("state");
    const missed = (state?.recent ?? []).filter((entry) => Date.now() - entry.at < REPLAY_MS && watches(info, entry.reply));
    if (missed.length === 0) return;
    // Read again: it may have been hidden or deleted since.
    const db = forumDb(this.env);
    const news = await readNews(db, (await this.ensureState()).cursors, missed.map((entry) => entry.reply.id));
    const ids = new Set(missed.map((entry) => entry.reply.id));
    const still = news.replies.filter((reply) => reply.visible && ids.has(reply.id));
    if (still.length === 0) return;
    this.tellReplies([{ ws, info }], still, await blockPairs(db, still.flatMap((reply) => reply.authors)));
  }

  // --- who's online -------------------------------------------------------

  private async rosterForJoin(visitor: LiveVisitor): Promise<OnlineMember[]> {
    const known = await this.ctx.storage.get<Roster>("roster");
    const roster = known && Date.now() - known.at < this.rosterInterval(known) ? known : await this.refreshRoster(true);
    const hidden = new Set(visitor.staff ? [] : visitor.blocked);
    const online = (roster?.online ?? []).filter((member) => !hidden.has(member.id));
    if (visitor.userId === 0 || online.some((member) => member.id === visitor.userId)) return online;
    // The roster was read before they came: they'd miss themselves on it.
    const joiner = await readJoiner(forumDb(this.env), visitor.userId);
    return joiner ? [...online, joiner].sort((a, b) => a.id - b.id) : online;
  }

  // Bigger rosters change more often and cost more to read, so they rest longer.
  private rosterInterval(roster: Roster): number {
    return Math.min(ROSTER_MAX_MS, Math.max(ROSTER_MIN_MS, roster.online.length * ROSTER_MS_PER_MEMBER));
  }

  private async refreshRoster(force: boolean): Promise<Roster | undefined> {
    const known = await this.ctx.storage.get<Roster>("roster");
    const members = this.memberIds();
    const connected = members.join(",");
    const state = await this.ensureState();
    const age = known ? Date.now() - known.at : Infinity;
    const changed = known?.connected !== connected || state.rosterDirty;
    if (known && !force && (age < this.rosterInterval(known) || (!changed && age < ROSTER_MAX_MS))) return known;
    const db = forumDb(this.env);
    const online = await readOnline(db, members, PRESENCE_WINDOW_SECONDS);
    const pairs = online.length > 0 ? await blockPairs(db, online.map((member) => member.id)) : new Map<number, Set<number>>();
    const roster: Roster = {
      at: Date.now(), connected, online,
      pairs: pairList(pairs),
    };
    await this.ctx.storage.put("roster", roster);
    if (state.rosterDirty) await this.saveState(state, { ...state, rosterDirty: false });
    const same = known && JSON.stringify([known.online, known.pairs]) === JSON.stringify([online, roster.pairs]);
    if (!same) this.tellRoster(online, pairs);
    return roster;
  }

  // Somebody chose to be seen or not. The rest of the roster may rest for
  // minutes, but that choice counts at once: re-read just this one member.
  private async updateRosterMember(userId: number): Promise<void> {
    const known = await this.ctx.storage.get<Roster>("roster");
    if (!known) return;
    const db = forumDb(this.env);
    const member = await readJoiner(db, userId);
    if (known.online.some(({ id }) => id === userId) === Boolean(member)) return;
    const online = [...known.online.filter(({ id }) => id !== userId), ...(member ? [member] : [])].sort((a, b) => a.id - b.id);
    // Whoever comes back brings their blocks, so nobody they blocked sees them.
    const pairs = pairMap(known.pairs);
    for (const [from, to] of member ? await blockPairs(db, [userId]) : []) pairs.set(from, new Set([...(pairs.get(from) ?? []), ...to]));
    await this.ctx.storage.put("roster", { ...known, online, pairs: pairList(pairs) });
    this.tellRoster(online, pairs);
  }

  private tellRoster(online: readonly OnlineMember[], pairs: BlockPairs): void {
    const everyone = JSON.stringify({ t: "roster", online });
    for (const { ws, info } of this.clients()) {
      const hidden = info.staff ? undefined : pairs.get(info.userId);
      send(ws, hidden ? JSON.stringify({ t: "roster", online: online.filter((member) => !hidden.has(member.id)) }) : everyone);
    }
  }

  private async markRosterDirty(): Promise<void> {
    const state = await this.ensureState();
    if (!state.rosterDirty) await this.saveState(state, { ...state, rosterDirty: true });
  }

  // --- state --------------------------------------------------------------

  private async ensureState(): Promise<HubState> {
    const known = await this.ctx.storage.get<HubState>("state");
    if (known) return known;
    const start = await startingPoint(forumDb(this.env), HELD_LIMIT);
    // Two tabs can get here together; the first one's starting point stands.
    const raced = await this.ctx.storage.get<HubState>("state");
    if (raced) return raced;
    const state: HubState = { since: Date.now(), ...start, bells: [], recent: [], rosterDirty: false };
    await this.ctx.storage.put("state", state);
    return state;
  }

  // Stored rows are counted on the free plan, so an unchanged state isn't written.
  private async saveState(before: HubState, after: HubState): Promise<void> {
    if (JSON.stringify(before) !== JSON.stringify(after)) await this.ctx.storage.put("state", after);
  }

  private clients(): Client[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const info = this.info(ws);
      return info ? [{ ws, info }] : [];
    });
  }

  private memberIds(): number[] {
    return [...new Set(this.clients().map(({ info }) => info.userId))].filter((id) => id > 0).sort((a, b) => a - b);
  }

  private info(ws: WebSocket): Attachment | null {
    return ws.deserializeAttachment() as Attachment | null;
  }

  private setInfo(ws: WebSocket, info: Attachment): void {
    ws.serializeAttachment(info);
  }

  // The same stamp worker.ts puts in the page (app-build). A deploy closes
  // every socket, so tabs hear about the new one as they come back.
  private build(): string {
    return this.env.VERSION ? [this.env.VERSION, this.env.COMMIT_SHA].filter(Boolean).join("@") : "";
  }

  private report(where: string, error: unknown): void {
    console.error("live hub: " + where + " failed:", error instanceof Error ? error.message : "unknown");
  }
}
