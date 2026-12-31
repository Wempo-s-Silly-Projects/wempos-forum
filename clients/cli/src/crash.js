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

// A report for when this program itself breaks, to the address the website
// sends its own to. It says which kind of mistake it was and which lines of
// this program it went through. No name, no folder, no address you typed, no
// cookie. The forum only counts them. DO_NOT_TRACK=1 turns it off.
const MOST_FRAMES = 12;
/** Mistakes whose words are only about the code. Others can hold what you typed. */
const PLAIN = new Set(["TypeError", "ReferenceError"]);

export function crashReport(error, build) {
  const name = /^\w{1,40}$/.test(error?.name) ? error.name : "Error";
  const frames = String(error?.stack ?? "").split("\n").map((line) => /^\s*at (?:async )?(?:([\w.#<>]+) \(.*?|[^(]*?)([\w-]+\.js:\d+:\d+)\)?$/.exec(line)).filter(Boolean);
  return {
    build, kind: "window-error", route: "home",
    message: (PLAIN.has(name) ? `${name}: ${error.message}` : name).slice(0, 500),
    stack: frames.slice(0, MOST_FRAMES).map(([, where, place]) => `at ${where ?? "?"} (${place})`).join("\n"),
  };
}

export const mayReport = (env = process.env) => !env.DO_NOT_TRACK || env.DO_NOT_TRACK === "0";

/** Sent without anything that says who you are. Trouble with it is nobody's problem. */
export async function sendCrash(site, error, build) {
  if (!mayReport()) return;
  await fetch(`${site}/api/client-errors`, {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(3000), body: JSON.stringify(crashReport(error, build)),
    headers: { "Content-Type": "application/json", Origin: site, "User-Agent": "wempos-forum-cli" },
  }).catch(() => {});
}
