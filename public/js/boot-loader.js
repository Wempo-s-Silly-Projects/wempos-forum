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

// Boot loader (page speed, 2026-12-26). A classic script, the last thing in
// index.html's <body>: a classic script waits for the stylesheets above it,
// so by the time this runs the CSS is in and the server-painted first screen
// can show. Only then does it start the scripts and module hints kept inert in
// <template id="boot-modules">, in their order, so they never share a slow
// line with the CSS. Ones marked data-boot="later" (who's online, WebMCP)
// wait for the page's load event so they don't compete with the app's own
// modules either. No imports or exports: it must stay a plain script.
//
// Before that it gets the service worker to hold this build (public/sw.js):
// the app's ~200 start-up files then come out of one archive instead of ~200
// requests. The page is already readable meanwhile. No worker support, a
// private window, a failed install or a slow one: the modules load from the
// network one by one, like before.

                                                                                          
                                                

function bootCopy(doc         , node         )                     {
  const tag = node.tagName.toLowerCase();
  if (tag === "script") {
    const script = doc.createElement("script");
    script.type = "module";
    script.src = node.getAttribute("src") ?? "";
    // Dynamic scripts default to async; app.js and friends keep their order.
    script.async = node.hasAttribute("async");
    return script.src ? script : null;
  }
  if (tag === "link") {
    const link = doc.createElement("link");
    link.rel = node.getAttribute("rel") ?? "";
    link.href = node.getAttribute("href") ?? "";
    const integrity = node.getAttribute("integrity");
    if (integrity) link.integrity = integrity;
    const crossOrigin = node.getAttribute("crossorigin");
    if (crossOrigin !== null) link.crossOrigin = crossOrigin;
    return link.href ? link : null;
  }
  return null;
}

const BOOT_ANSWER_MS = 1500;
const BOOT_WAIT_MS = 12000;

function askBuildReady(worker               , build        )                   {
  return new Promise((done) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => { done(event.data === true); };
    setTimeout(() => { done(false); }, BOOT_ANSWER_MS);
    worker.postMessage({ type: "build-ready", build }, [channel.port2]);
  });
}

function whenActive(worker               )                   {
  return new Promise((done) => {
    const check = () => {
      if (worker.state === "activated") done(true);
      else if (worker.state === "redundant") done(false);
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

async function prepareBuild(container                        , build        )                   {
  if (container.controller && await askBuildReady(container.controller, build)) return true;
  const path = "/sw.js?build=" + encodeURIComponent(build);
  const registration = await container.register(path, { scope: "/" });
  const worker = [registration.installing, registration.waiting, registration.active]
    .find((candidate) => candidate?.scriptURL.endsWith(path));
  return Boolean(worker && await whenActive(worker) && await askBuildReady(worker, build));
}

// A deploy can land between this page's HTML and its scripts. Then the worker
// can't hold this build any more and one page would be made of two: start over
// on the new one instead. Once per live build, so a stale copy of the page
// can't reload forever.
const RESTART_KEY = "forum-boot-restart";
async function restartIfStale(build        )                   {
  try {
    const response = await fetch("/api/version", { cache: "no-store" });
    if (!response.ok) return false;
    const info                                          = await response.json();
    const live = [info.version, info.commit].filter(Boolean).join("@");
    if (!live || live === build || sessionStorage.getItem(RESTART_KEY) === live) return false;
    sessionStorage.setItem(RESTART_KEY, live);
    location.reload();
    return true;
  } catch {
    return false;
  }
}

function bootWhenReady(doc          , win         , nav           )       {
  // Only a deploy has a commit in its stamp; local dev runs without a worker.
  const build = doc.querySelector                 ('meta[name="app-build"]')?.content ?? "";
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    startBootModules(doc, win, build.includes("@") ? () => { void restartIfStale(build); } : null);
  };
  const container = nav.serviceWorker                                      ;
  if (!container || !build.includes("@") || typeof MessageChannel !== "function") {
    start();
    return;
  }
  setTimeout(start, BOOT_WAIT_MS);
  void prepareBuild(container, build).catch(() => false).then(async (held) => {
    // This page's scripts can only come from its own build now, so the app's
    // start-up version check would tell it nothing (build-guard.ts).
    if (held && !started) doc.documentElement.dataset.heldBuild = build;
    if (held || started || !(await restartIfStale(build))) start();
  });
}

// The app can't start without its libraries from jsDelivr. The service worker
// gets them another way when that's blocked (public/sw.js); without one, or if
// that fails too, #boot-notice says so. A slow start shows it as well, until
// the app is there after all.
const APP_SCRIPT = "/js/app.js";
const BOOT_NOTICE_MS = 30000;
function watchAppStart(doc         , script             )       {
  const show = (visible         ) => {
    const notice = doc.getElementById("boot-notice");
    if (notice) notice.hidden = !visible;
  };
  const late = setTimeout(() => { show(true); }, BOOT_NOTICE_MS);
  script.addEventListener("error", () => { clearTimeout(late); show(true); });
  script.addEventListener("load", () => { clearTimeout(late); show(false); });
}

function startBootModules(doc         , win         , failed                     )       {
  const template = doc.getElementById("boot-modules")                              ;
  if (!template || !template.content) return;
  const later                = [];
  for (const node of Array.from(template.content.children)) {
    const copy = bootCopy(doc, node);
    if (!copy) continue;
    if (node.getAttribute("src")?.startsWith(APP_SCRIPT)) watchAppStart(doc, copy);
    if (failed && copy.tagName === "SCRIPT") copy.addEventListener("error", failed);
    if (node.getAttribute("data-boot") === "later") later.push(copy);
    else doc.head.append(copy);
  }
  if (!later.length) return;
  const startLater = () => { for (const copy of later) doc.head.append(copy); };
  if (doc.readyState === "complete") startLater();
  else win.addEventListener("load", startLater, { once: true });
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  // The browser offers installing once, maybe before the app is there: kept
  // for the button in Settings (install-app.ts). Its own offer still shows.
  window.addEventListener("beforeinstallprompt", (event) => { Object.assign(window, { forumInstallPrompt: event }); });
  bootWhenReady(document, window, navigator);
}
