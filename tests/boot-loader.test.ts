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

// The boot loader's wait for the service worker (src/client/boot-loader.ts):
// the page's modules start once the worker holds this build's archive, and
// start straight from the network whenever that can't work.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../public/js/boot-loader.js", import.meta.url), "utf8");
const BUILD = "6.0 Alpha 3@aaa1111";

type Listener = () => void;
interface FakeWorker { scriptURL: string; state: string; ready: boolean | "silent"; listeners: Listener[] }

function fakeWorker(build: string, state: string, ready: FakeWorker["ready"]) {
  const worker = {
    scriptURL: "https://f.test/sw.js?build=" + encodeURIComponent(build), state, ready, listeners: [] as Listener[],
    addEventListener: (_type: string, fn: Listener) => { worker.listeners.push(fn); },
    become: (next: string) => { worker.state = next; for (const fn of worker.listeners) fn(); },
    postMessage: (message: { build: string }, ports: { postMessage: (value: unknown) => void }[]) => {
      if (worker.ready !== "silent") ports[0]?.postMessage(worker.ready === true && message.build === build);
    },
  };
  return worker;
}
type Fake = ReturnType<typeof fakeWorker>;

function boot({ build = BUILD, controller = null, register }: { build?: string; controller?: Fake | null; register?: (() => Promise<unknown>) | null }) {
  const started: string[] = [];
  const registered: string[] = [];
  const timers: { fn: Listener; ms: number }[] = [];
  const entry = { tagName: "SCRIPT", getAttribute: (name: string) => (name === "src" ? "/js/app.js" : null), hasAttribute: () => false };
  const document = {
    readyState: "complete",
    documentElement: { dataset: {} as { heldBuild?: string } },
    getElementById: () => ({ content: { children: [entry] } }),
    querySelector: () => ({ content: build }),
    createElement: () => ({}),
    head: { append: (node: { src: string }) => { started.push(node.src); } },
  };
  class MessageChannel {
    port1: { onmessage: ((event: { data: unknown }) => void) | null } = { onmessage: null };
    port2 = { postMessage: (data: unknown) => { queueMicrotask(() => this.port1.onmessage?.({ data })); } };
  }
  const navigator = register === null ? {} : {
    serviceWorker: { controller, register: async (url: string) => { registered.push(url); return await register?.(); } },
  };
  vm.runInNewContext(SOURCE, {
    document, navigator, MessageChannel, window: { addEventListener: () => {} }, Promise, Array, encodeURIComponent,
    setTimeout: (fn: Listener, ms: number) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {},
  });
  return { started, registered, held: () => document.documentElement.dataset.heldBuild, expire: () => { for (const timer of timers.splice(0)) timer.fn(); } };
}
const settle = () => new Promise((done) => { setTimeout(done, 5); });

test("no worker support, or a build with no commit: modules start right away", () => {
  assert.deepEqual(boot({ register: null }).started, ["/js/app.js"]);
  const local = boot({ build: "6.0 Alpha 3" });
  assert.deepEqual(local.started, ["/js/app.js"]);
  assert.deepEqual(local.registered, []);
});

test("a worker that already holds this build starts the page without registering again", async () => {
  const page = boot({ controller: fakeWorker(BUILD, "activated", true) });
  await settle();
  assert.deepEqual(page.started, ["/js/app.js"]);
  assert.deepEqual(page.registered, []);
  assert.equal(page.held(), BUILD);
});

test("a first visit registers this build's worker and starts once it is active", async () => {
  const worker = fakeWorker(BUILD, "installing", true);
  const page = boot({ register: async () => ({ installing: worker }) });
  await settle();
  assert.deepEqual(page.registered, ["/sw.js?build=" + encodeURIComponent(BUILD)]);
  assert.deepEqual(page.started, [], "still installing");
  worker.become("activated");
  await settle();
  assert.deepEqual(page.started, ["/js/app.js"]);
});

test("after a deploy the old worker says no and the new one takes over", async () => {
  const next = fakeWorker(BUILD, "installing", true);
  const page = boot({ controller: fakeWorker("5@old1234", "activated", true), register: async () => ({ installing: next, active: null }) });
  await settle();
  assert.deepEqual(page.started, []);
  next.become("activated");
  await settle();
  assert.deepEqual(page.started, ["/js/app.js"]);
});

test("a refused registration, a failed install or a silent worker still starts the page, once", async () => {
  const refused = boot({ register: async () => { throw new Error("private window"); } });
  await settle();
  assert.deepEqual(refused.started, ["/js/app.js"]);
  const worker = fakeWorker(BUILD, "installing", true);
  const failed = boot({ register: async () => ({ installing: worker }) });
  await settle();
  worker.become("redundant");
  await settle();
  assert.deepEqual(failed.started, ["/js/app.js"]);
  assert.equal(failed.held(), undefined, "from the network: the version check stays on");
  const silent = boot({ register: () => new Promise(() => {}) });
  await settle();
  assert.deepEqual(silent.started, []);
  silent.expire();
  await settle();
  assert.deepEqual(silent.started, ["/js/app.js"]);
});
