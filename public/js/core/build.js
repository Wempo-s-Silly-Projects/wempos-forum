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

// Which build of the forum this page is, and which one is live now.
import { api } from "./api.js";
import { el } from "./dom.js";
import { currentLocale, t } from "./i18n.js";
import { liveConnected, onLive } from "./live.js";
import { startPoll } from "./poll.js";
import { isQuiet } from "./ready.js";
import { servedBuild } from "./site.js";

const FRESH_MS = 60_000;
const CHECK_EVERY_MS = 5 * 60_000;
const KEEP_AFTER_MS = 4000;

let asked = null;

/** { version, commit }; one answer is good for a minute. */
function liveVersion() {
  if (asked && Date.now() - asked.at < FRESH_MS) return asked.reply;
  const entry = { at: Date.now(), reply: api("/api/version") };
  entry.reply.catch(() => { if (asked === entry) asked = null; });
  asked = entry;
  return entry.reply;
}

export const buildName = (info) => [info?.version, info?.commit].filter((part) => typeof part === "string" && part).join("@");
const isOld = (live) => servedBuild() !== "" && live !== "" && live !== servedBuild();

/**
 * True when the forum moved on since this page loaded; the page then reloads.
 * Old and new scripts don't mix, so this comes before loading another one.
 */
export async function reloadIfOld() {
  const live = await liveVersion().then(buildName, () => "");
  if (!isOld(live)) return false;
  location.reload();
  return true;
}

const warned = () => document.querySelector(".stale-build-banner") !== null;

function offerIfOld(live) {
  if (!isOld(live) || warned()) return;
  document.body.prepend(el("div", { class: "stale-build-banner" }, el("span", { text: t("app.staleBanner") }),
    el("button", { type: "button", class: "button button-secondary", icon: "refresh-cw", text: t("app.reload"), on: { click: () => location.reload() } })));
}

/** Writes "v6.0 · 1a2b3c4" in the footer and watches for a newer build. */
export async function watchBuild() {
  onLive("build", ({ build }) => offerIfOld(build));
  const info = await liveVersion();
  const [major, minor] = typeof info?.version === "string" ? info.version.split(".") : [];
  document.querySelector("#version-tag").textContent = [minor && `v${major}.${minor}`, info?.commit].filter(Boolean).join(" · ");
  offerIfOld(buildName(info));
  if (!buildName(info) || warned()) return;
  startPoll({
    key: "version", every: CHECK_EVERY_MS, load: liveVersion, first: info,
    paused: () => warned() || liveConnected(),
    apply: ({ ok, value }) => { if (ok) offerIfOld(buildName(value)); },
  });
}

/** Has the service worker (js/boot-loader.js started it) keep the rest of this build, for offline. */
export async function keepBuild() {
  if (!servedBuild().includes("@") || !navigator.serviceWorker) return;
  const { active } = await navigator.serviceWorker.ready;
  // Not while the reader still waits for something on a slow line.
  await new Promise((done) => { setTimeout(done, KEEP_AFTER_MS); });
  // It asks the Worker a few things, and a guest on ready pages never does.
  if (isQuiet()) return;
  active.postMessage({ type: "finish-build", language: currentLocale() });
}
