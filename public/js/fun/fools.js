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

// Saturday Fools: one silly thing, only to look at, on the visitor's own
// Saturday. It never touches forms, moderation or signing in, and it's gone
// at midnight. docs/saturday-fools.md says how to add one to GAGS.
import { el, reducedMotion } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { device } from "../core/storage.js";
import gag20270102 from "./gags/2027-01-02-upside-down.js"; // saturday-fools:2027-01-02

const GAGS = Object.freeze([
  gag20270102, // saturday-fools:2027-01-02
]);
const CLOSED = "forum-saturday-fools-banner-closed";
const SATURDAY = 6;

const two = (number) => String(number).padStart(2, "0");
/** The day where the visitor is, like "2026-12-05". */
export const localDay = (now) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const isSaturday = (now) => now.getDay() === SATURDAY;
export const gagFor = (now, gags = GAGS) => (isSaturday(now) && gags.find(({ date }) => date === localDay(now))) || null;
/** What to run. A gag that moves and has no still version (null) doesn't run for people who asked for less motion. */
export const runnerOf = ({ apply, stillApply = apply }, still) => (still ? stillApply : apply);

let current = null;

// Closing it hides the note, not the gag.
function note({ name }, day) {
  if (device.get(CLOSED) === day) return null;
  const close = () => {
    device.set(CLOSED, day);
    box.remove();
  };
  const box = el("aside", { class: "fools-banner", role: "note" }, el("span", { class: "fools-banner-text", text: t("fools.banner", { name: t(name) }) }),
    el("button", { type: "button", class: "button button-secondary fools-banner-close", icon: "x", text: t("common.close"), on: { click: close } }));
  document.body.prepend(box);
  return box;
}

function start(gag, now) {
  const run = runnerOf(gag, reducedMotion());
  const undo = run?.();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { gag, runs: Boolean(run), undo, banner: note(gag, localDay(now)), timer: setTimeout(checkFools, midnight - now) };
}

/** Starts today's gag, or ends yesterday's. */
export function checkFools() {
  const now = new Date();
  const gag = gagFor(now);
  if (gag === (current?.gag ?? null)) return;
  const before = current;
  current = null;
  clearTimeout(before?.timer);
  before?.banner?.remove();
  before?.undo?.();
  if (gag) current = start(gag, now);
}

export const afterPage = (page) => { if (current?.runs) current.gag.afterPage?.(page); };
