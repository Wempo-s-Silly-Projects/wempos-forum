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

// The browser half of the Worker's Anubis port (api/core/anubis-gate.mjs).
// The gate serves public/anubis.html in place of the page that was asked
// for, with a signed challenge in its <meta> tags. This finds a nonce such
// that SHA-256(challenge + nonce) starts with `difficulty` zero hex digits
// (upstream Anubis's "fast" algorithm, Web Crypto only, no third-party code)
// and then visits the pass endpoint, which checks the work, sets the pass
// cookie and sends the visitor back to the page they wanted.
import { i18nReady, t } from "./i18n.js";

const BATCH = 512;
const FAIL_KEY = "wempo:anubis-fails";
const FAIL_WINDOW_MS = 5 * 60_000;
const MAX_FAILS = 3;
const encoder = new TextEncoder();

const meta = (name) => globalThis.document?.querySelector(`meta[name="${name}"]`)?.content ?? "";

function toHex(buffer) {
  let result = "";
  for (const byte of new Uint8Array(buffer)) result += byte.toString(16).padStart(2, "0");
  return result;
}

// solve(challenge, difficulty[, subtle]) -> { nonce, response } for the first
// nonce whose hash has the required zero prefix. Hashes BATCH at a time.
export async function solve(challenge, difficulty, subtle = globalThis.crypto.subtle) {
  const prefix = "0".repeat(difficulty);
  for (let start = 0; ; start += BATCH) {
    const hashes = await Promise.all(Array.from({ length: BATCH }, (_, offset) =>
      subtle.digest("SHA-256", encoder.encode(challenge + String(start + offset)))));
    for (let offset = 0; offset < BATCH; offset += 1) {
      const response = toHex(hashes[offset]);
      if (response.startsWith(prefix)) return { nonce: start + offset, response };
    }
  }
}

// Where to go after the pass: the page that was asked for, or (when this is a
// retry served at the pass endpoint) the redir it already carried.
export function redirectTarget(location, passPath) {
  if (location.pathname === passPath) {
    const redir = new URLSearchParams(location.search).get("redir") || "/";
    return redir.startsWith("/") && !redir.startsWith("//") ? redir : "/";
  }
  return location.pathname + location.search + location.hash;
}

export function passUrl(passPath, { token, nonce, response, redir, elapsedMs }) {
  const query = new URLSearchParams({
    challenge: token, nonce: String(nonce), response, redir, elapsedTime: String(Math.round(elapsedMs)),
  });
  return passPath + "?" + query.toString();
}

// countFailure(storage, now) -> true when the page should stop retrying.
export function countFailure(storage, now = Date.now()) {
  let fails;
  try {
    fails = JSON.parse(storage.getItem(FAIL_KEY) || "[]").filter((at) => now - Number(at) < FAIL_WINDOW_MS);
  } catch {
    fails = [];
  }
  fails.push(now);
  try {
    storage.setItem(FAIL_KEY, JSON.stringify(fails));
  } catch {
    // Storage blocked: one retry per page load is still bounded by the user.
  }
  return fails.length >= MAX_FAILS;
}

function showFailure(status, target) {
  status.textContent = t("anubis.failed");
  const retry = document.createElement("a");
  retry.href = target;
  retry.textContent = t("common.retry");
  status.append(" ", retry);
}

async function run() {
  await i18nReady();
  const status = document.getElementById("anubis-status");
  const token = meta("anubis-token");
  const challenge = meta("anubis-challenge");
  const difficulty = Number(meta("anubis-difficulty"));
  const passPath = meta("anubis-pass-path");
  if (!status || !token || !challenge || !passPath || !Number.isInteger(difficulty)) return;
  const target = redirectTarget(location, passPath);
  if (meta("anubis-failed") && countFailure(sessionStorage)) {
    showFailure(status, target);
    return;
  }
  if (!globalThis.crypto?.subtle) {
    showFailure(status, target);
    return;
  }
  const started = performance.now();
  try {
    const { nonce, response } = await solve(challenge, difficulty);
    location.replace(passUrl(passPath, { token, nonce, response, redir: target, elapsedMs: performance.now() - started }));
  } catch {
    showFailure(status, target);
  }
}

if (globalThis.document?.getElementById("anubis-status")) run();
