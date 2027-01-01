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

// Starts the forum's scripts. They wait in <template id="boot-modules">, so
// they don't share a slow line with the stylesheets: this is the last thing in
// the page, and a plain script runs once the stylesheets above it are in. By
// then the first posts (api/first-screen.js) can be read.
//
// First it asks the service worker (/sw.js) to hold this build: the start-up
// files then come out of one download. Without a worker, or when it can't,
// they come one by one.
{
  const ANSWER_MS = 1500;
  const PREPARE_MS = 12_000;
  const NOTICE_MS = 30_000;
  const APP = "/js/app.js";
  const RESTARTED = "forum-boot-restart";
  // Only a deploy has a commit in its name; a local copy runs without a worker.
  const build = document.querySelector('meta[name="app-build"]')?.content ?? "";
  const isDeploy = build.includes("@");
  // A guest on a ready page asks the Worker nothing (js/core/ready.js), and
  // both sw.js and the question which build is live go there.
  const ready = document.documentElement?.dataset.ready;
  const isGuest = ready === "guest";

  const holdsBuild = (worker) => new Promise((done) => {
    const { port1: mine, port2: theirs } = new MessageChannel();
    mine.onmessage = ({ data }) => done(data === true);
    setTimeout(() => done(false), ANSWER_MS);
    worker.postMessage({ type: "build-ready", build, isReady: Boolean(ready) }, [theirs]);
  });

  const isActive = (worker) => new Promise((done) => {
    const look = () => {
      if (worker.state === "activated") done(true);
      else if (worker.state === "redundant") done(false);
    };
    worker.addEventListener("statechange", look);
    look();
  });

  async function prepare({ serviceWorker }) {
    if (isGuest && !serviceWorker.controller) return false;
    if (serviceWorker.controller && await holdsBuild(serviceWorker.controller)) return true;
    const address = `/sw.js?build=${encodeURIComponent(build)}`;
    const { installing, waiting, active } = await serviceWorker.register(address, { scope: "/" });
    const worker = [installing, waiting, active].find((one) => one?.scriptURL.endsWith(address));
    return Boolean(worker) && await isActive(worker) && holdsBuild(worker);
  }

  // A deploy can land between this page and its scripts, and two builds don't
  // mix: load the page again. Once per build, so it can't go on forever.
  async function restartIfOld() {
    try {
      const reply = await fetch("/api/version", { cache: "no-store" });
      const { version, commit } = reply.ok ? await reply.json() : {};
      const live = [version, commit].filter(Boolean).join("@");
      if (!live || live === build || sessionStorage.getItem(RESTARTED) === live) return false;
      sessionStorage.setItem(RESTARTED, live);
      location.reload();
      return true;
    } catch {
      return false;
    }
  }

  // The browser's own "install this?" may come before the app is there to keep it
  // (js/members/install.js).
  const install = { question: null, isDone: false };
  globalThis.forumInstall = install;
  const changed = () => document.querySelector(".install-panel")?.dispatchEvent(new Event("install-change"));
  addEventListener("beforeinstallprompt", (event) => {
    install.question = event;
    changed();
  });
  addEventListener("appinstalled", () => {
    install.isDone = true;
    changed();
  });

  // The app needs libraries from jsDelivr. The service worker has another way
  // when that's blocked (public/sw.js); without one, or when that fails too,
  // #boot-notice says so. After a very slow start it goes away again.
  function watch(app) {
    const notice = document.getElementById("boot-notice");
    const show = (isShown) => { if (notice) notice.hidden = !isShown; };
    const late = setTimeout(show, NOTICE_MS, true);
    for (const [type, isShown] of [["load", false], ["error", true]]) {
      app.addEventListener(type, () => {
        clearTimeout(late);
        show(isShown);
      });
    }
  }

  let isStarted = false;
  function start() {
    if (isStarted) return;
    isStarted = true;
    for (const waiting of document.getElementById("boot-modules").content.children) {
      const node = document.createElement(waiting.localName);
      for (const { name, value } of waiting.attributes) node.setAttribute(name, value);
      if (node.localName === "script") {
        // Made by a script it would be async; the app's own order matters.
        node.async = waiting.hasAttribute("async");
        if (isDeploy) node.addEventListener("error", restartIfOld);
        if ([...waiting.attributes].some(({ name, value }) => name === "src" && value.startsWith(APP))) watch(node);
      }
      document.head.append(node);
    }
  }

  if (isDeploy && navigator.serviceWorker && globalThis.MessageChannel) {
    setTimeout(start, PREPARE_MS);
    prepare(navigator).catch(() => false).then(async (isHeld) => {
      if (isHeld || isStarted || isGuest || !await restartIfOld()) start();
    });
  } else start();
}
