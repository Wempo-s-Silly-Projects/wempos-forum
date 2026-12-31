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

// Signing in to one of the forum's apps through the browser: what the app asks
// for in the address of /app-signin, and where the answer goes. The page and
// the server read both here, so they can't disagree (docs/native-clients.md).

/** The apps, and the address each one's answer goes to. No answer ever goes anywhere else. */
const LOOPBACK = null;
const RETURNS = Object.freeze({
  cli: LOOPBACK, desktop: LOOPBACK, mobile: "wempos-forum://app-signin", admin: "wempos-forum-admin://app-signin",
});
export const APP_NAMES = Object.freeze({
  cli: "Wempo's Forum CLI", desktop: "Wempo's Forum desktop app", mobile: "Wempo's Forum app", admin: "Wempo's Forum admin app",
});

export const DEVICE_CHARS = 40;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{22,64}$/;
const PORT = /^[1-9][0-9]{3,4}$/;
const isPort = (text) => PORT.test(text) && Number(text) >= 1024 && Number(text) <= 65535;

/** What an app calls the device it's on, without anything that could hide or turn text around. */
const deviceName = (text) => [...text.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim()].slice(0, DEVICE_CHARS).join("").trim();

/**
 * What an app asks for, or null when any of it is off. `read(name)` gives one
 * part as text, or null. isTyped: there's nowhere to send the answer, so the
 * person types a code into the app.
 * @returns {{ app: string, challenge: string, state: string, port: string, device: string, wantsDesk: boolean, isTyped: boolean } | null}
 */
export function readAppRequest(read) {
  const text = (name) => read(name) ?? "";
  const [app, challenge, state, port, desk] = ["app", "challenge", "state", "port", "desk"].map(text);
  if (!Object.hasOwn(RETURNS, app) || !CHALLENGE.test(challenge) || !STATE.test(state) || !["", "1"].includes(desk)) return null;
  const isLocal = RETURNS[app] === LOOPBACK;
  if (port && !(isLocal && isPort(port))) return null;
  const isTyped = isLocal && !port;
  const wantsDesk = desk === "1" || app === "admin";
  // Admin tools never go through a code that's shown to be typed over.
  if (isTyped && wantsDesk) return null;
  return { app, challenge, state, port, device: deviceName(text("device")), wantsDesk, isTyped };
}

/** Where the answer goes: { code } or { error }, with the app's own state. */
export function appReturnAddress({ app, port, state }, answer) {
  return `${RETURNS[app] ?? `http://127.0.0.1:${port}/`}?${new URLSearchParams({ ...answer, state })}`;
}
