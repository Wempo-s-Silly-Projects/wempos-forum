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

// Two anonymous reports: a script that broke, and how fast the page felt.
// Neither carries an address, a name or a cookie, and nothing is sent when
// the browser asks not to be tracked. The server only keeps daily totals.
import { pageAt } from "../shared/routes.js";
import { moduleOn, servedBuild } from "./site.js";
import { state } from "./state.js";
import { vendorScript } from "./vendor.js";

const MAX_BYTES = 4000;
const MAX_MESSAGE = 500;
const MAX_STACK = 2000;
const CUT = 50;

const mayReport = () => navigator.globalPrivacyControl !== true && navigator.doNotTrack !== "1";

function send(path, body, beaconBody = body) {
  try {
    if (navigator.sendBeacon?.(path, beaconBody)) return;
  } catch {
    // Then the other way.
  }
  fetch(path, { method: "POST", body, keepalive: true, credentials: "omit", headers: { "Content-Type": "application/json" } }).catch(() => {});
}

/** The report as text, its stack cut until it fits what the server takes. */
export function errorReport({ page, kind, error, build }) {
  const message = typeof error === "string" ? error : error?.message;
  const stack = typeof error?.stack === "string" ? error.stack.slice(0, MAX_STACK) : "";
  const fields = {
    route: page && page !== "not-found" ? page : "home",
    kind,
    message: (typeof message === "string" ? message : "Unknown client exception").slice(0, MAX_MESSAGE), // i18n-ignore: only in the report
    stack,
    build,
  };
  for (let length = stack.length; ; length -= CUT) {
    const text = JSON.stringify({ ...fields, stack: stack.slice(0, Math.max(0, length)) });
    if (length <= 0 || new TextEncoder().encode(text).byteLength <= MAX_BYTES) return text;
  }
}

/** kind: "route-render", "window-error" or "unhandled-rejection". */
export function reportError(kind, error, page = state.page.name) {
  if (!mayReport()) return;
  const text = errorReport({ page, kind, error, build: servedBuild() });
  send("/api/client-errors", text, new Blob([text], { type: "application/json" }));
}

export function watchErrors() {
  addEventListener("error", (event) => reportError("window-error", event.error || event.message));
  addEventListener("unhandledrejection", (event) => reportError("unhandled-rejection", event.reason));
}

const METRICS = ["LCP", "INP", "CLS", "FCP", "TTFB"];
const IDLE_BY_MS = 5000;
const IDLE_GUESS_MS = 2000;

const whenIdle = () => new Promise((done) => {
  const wait = () => (typeof requestIdleCallback === "function" ? requestIdleCallback(done, { timeout: IDLE_BY_MS }) : setTimeout(done, IDLE_GUESS_MS));
  if (document.readyState === "complete") wait();
  else addEventListener("load", wait, { once: true });
});

/** Measures the page you came in on and reports it once, when you leave. */
export async function startVitals() {
  const { name: route } = pageAt(location.pathname, location.search);
  if (!mayReport() || !moduleOn("web-vitals") || route === "not-found") return;
  await whenIdle();
  const library = await vendorScript("webVitals", "web-vitals.iife.js");
  const metrics = {};
  let sent = false;
  for (const name of METRICS) library[`on${name}`](({ value }) => { if (Number.isFinite(value) && value >= 0) metrics[name] = value; });
  // After the library's own listeners, so the last numbers are in.
  const report = () => {
    if (sent || !Object.keys(metrics).length) return;
    sent = true;
    send("/api/vitals", JSON.stringify({ route, metrics }));
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden) report(); });
  addEventListener("pagehide", report);
}

/** What became of things that waited for a signal: only how many. */
export function reportWaited(name, count) {
  if (count > 0 && mayReport() && moduleOn("web-vitals")) send("/api/vitals", JSON.stringify({ route: "home", metrics: { [name]: count } }));
}
