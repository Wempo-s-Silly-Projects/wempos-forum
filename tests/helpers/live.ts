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

// A stand-in for the Durable Object runtime under the live hub (api/live/hub.ts):
// storage, one alarm and hibernatable sockets, so its rules can be tested in
// Node. `restart()` builds the hub again over the same storage and sockets,
// which is what waking from hibernation does. The real runtime is covered by
// tests/e2e/live.e2e.ts and scripts/live-soak.ts.
import { LiveHub } from "../../api/live/hub.ts";
import type { LiveVisitor } from "../../api/live/hub.ts";
import type { TestEnv } from "./d1.ts";

export interface LiveMessage { t: string; [key: string]: unknown }

export class FakeSocket {
  sent: LiveMessage[] = [];
  closed: number | null = null;
  attachment: unknown = null;
  readyState = 1;
  send(text: string): void {
    if (this.closed !== null) throw new Error("socket closed");
    this.sent.push(JSON.parse(text) as LiveMessage);
  }
  close(code = 1000): void {
    this.closed = code;
    this.readyState = 3;
  }
  serializeAttachment(value: unknown): void { this.attachment = structuredClone(value); }
  deserializeAttachment(): unknown { return structuredClone(this.attachment); }
  of(type: string): LiveMessage[] { return this.sent.filter((message) => message.t === type); }
}

export class FakeHubRuntime {
  readonly env: TestEnv;
  readonly store = new Map<string, unknown>();
  readonly sockets: { ws: FakeSocket; tags: string[] }[] = [];
  alarmAt: number | null = null;
  writes = 0;
  hub: LiveHub;

  constructor(env: TestEnv) {
    this.env = env;
    this.hub = this.restart();
  }

  restart(): LiveHub {
    const ctx = {
      storage: {
        get: async (key: string) => structuredClone(this.store.get(key)),
        put: async (key: string, value: unknown) => { this.writes += 1; this.store.set(key, structuredClone(value)); },
        deleteAll: async () => { this.store.clear(); },
        getAlarm: async () => this.alarmAt,
        setAlarm: async (at: number) => { this.alarmAt = at; },
        deleteAlarm: async () => { this.alarmAt = null; },
      },
      getWebSockets: (tag?: string) => this.sockets
        .filter((entry) => entry.ws.closed === null && (tag === undefined || entry.tags.includes(tag)))
        .map((entry) => entry.ws),
      acceptWebSocket: (ws: FakeSocket, tags: string[] = []) => { this.sockets.push({ ws, tags }); },
    };
    this.hub = new LiveHub(ctx as unknown as DurableObjectState, this.env);
    return this.hub;
  }

  async join(visitor: Partial<LiveVisitor> = {}): Promise<FakeSocket> {
    const ws = new FakeSocket();
    await this.hub.join(ws as unknown as WebSocket, { userId: 0, staff: false, key: "guest", blocked: [], unread: null, ...visitor });
    return ws;
  }

  async say(ws: FakeSocket, message: unknown): Promise<void> {
    await this.hub.webSocketMessage(ws as unknown as WebSocket, typeof message === "string" ? message : JSON.stringify(message));
  }

  async leave(ws: FakeSocket): Promise<void> {
    ws.close(1000);
    await this.hub.webSocketClose(ws as unknown as WebSocket);
  }

  async poke(query = ""): Promise<void> {
    await this.hub.fetch(new Request("https://live.internal/poke" + query, { method: "POST" }));
  }
}

// env.LIVE_HUB over a fake runtime: the Worker's side (api/live/live.ts) gets
// the real hub code. Node can't build a 101 answer, so /connect hands back a
// stand-in and keeps what the Worker told the hub about the visitor.
export function liveBinding(runtime: FakeHubRuntime) {
  const calls: string[] = [];
  const visitors: LiveVisitor[] = [];
  const connectHeaders: Headers[] = [];
  const control = { broken: false, connectStatus: 101 };
  const stub = {
    fetch: async (url: string, init: RequestInit = {}): Promise<Response> => {
      const request = new Request(url, init);
      const { pathname, search } = new URL(url);
      calls.push(pathname + search);
      if (control.broken) throw new Error("over the daily allowance");
      if (pathname !== "/connect") return runtime.hub.fetch(request);
      connectHeaders.push(new Headers(init.headers));
      visitors.push(JSON.parse(new Headers(init.headers).get("X-Live-Visitor") ?? "null") as LiveVisitor);
      return { status: control.connectStatus, headers: new Headers(), body: null } as unknown as Response;
    },
  };
  return { binding: { getByName: () => stub }, calls, visitors, connectHeaders, control };
}
