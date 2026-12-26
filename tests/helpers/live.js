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

// A stand-in for the Durable Object runtime under the live hub: storage, one
// alarm and sockets that hibernate. `restart()` builds the hub again over the
// same storage and sockets, which is what waking from a nap does.
import { LiveHub } from "../../api/live/hub.js";

class FakeSocket {
  sent = [];
  closed = null;
  attachment = null;

  send(text) {
    if (this.closed !== null) throw new Error("socket closed");
    this.sent.push(JSON.parse(text));
  }

  close(code = 1000) {
    this.closed = code;
  }

  serializeAttachment(value) {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment() {
    return structuredClone(this.attachment);
  }

  /** The messages of one kind this tab got. */
  of(kind) {
    return this.sent.filter(({ t }) => t === kind);
  }
}

/** Pass beta's LiveHub as Hub to compare the two. */
export function hubRuntime(env, Hub = LiveHub) {
  const store = new Map();
  const sockets = [];
  const runtime = { store, sockets, alarmAt: null, writes: 0, hub: null };
  const ctx = {
    storage: {
      get: async (key) => structuredClone(store.get(key)),
      put: async (key, value) => { runtime.writes += 1; store.set(key, structuredClone(value)); },
      deleteAll: async () => store.clear(),
      getAlarm: async () => runtime.alarmAt,
      setAlarm: async (at) => { runtime.alarmAt = at; },
      deleteAlarm: async () => { runtime.alarmAt = null; },
    },
    getWebSockets: (key) => sockets.filter(({ ws, keys }) => ws.closed === null && (!key || keys.includes(key))).map(({ ws }) => ws),
    acceptWebSocket: (ws, keys) => { sockets.push({ ws, keys }); },
  };
  runtime.restart = () => { runtime.hub = new Hub(ctx, env); };
  runtime.join = async (visitor = {}) => {
    const ws = new FakeSocket();
    await runtime.hub.join(ws, { userId: 0, staff: false, key: "guest", blocked: [], unread: null, ...visitor });
    return ws;
  };
  runtime.member = (userId, more = {}) => runtime.join({ userId, key: "member:" + userId, ...more });
  runtime.say = (ws, message) => runtime.hub.webSocketMessage(ws, typeof message === "string" ? message : JSON.stringify(message));
  runtime.poke = (query = "") => runtime.hub.fetch(new Request("https://live.internal/poke" + query, { method: "POST" }));
  runtime.leave = async (ws) => { ws.close(); await runtime.hub.webSocketClose(ws); };
  runtime.restart();
  return runtime;
}

/**
 * env.LIVE_HUB over a fake runtime. Node can't build a 101 answer, so /connect
 * hands back a stand-in and keeps what the Worker told the hub.
 */
export function liveBinding(runtime) {
  const seen = { calls: [], visitors: [], headers: [], broken: false, status: 101 };
  const fetch = async (address, init = {}) => {
    const { pathname, search } = new URL(address);
    seen.calls.push(pathname + search);
    if (seen.broken) throw new Error("over the daily allowance");
    if (pathname !== "/connect") return runtime.hub.fetch(new Request(address, init));
    const headers = new Headers(init.headers);
    seen.headers.push(headers);
    seen.visitors.push(JSON.parse(headers.get("X-Live-Visitor")));
    return { status: seen.status, headers: new Headers(), body: null, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  return { seen, LIVE_HUB: { getByName: () => ({ fetch }) } };
}
