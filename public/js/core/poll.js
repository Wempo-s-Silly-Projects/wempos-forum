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

// Asking the forum the same thing every so often. Every ask counts against a
// daily limit for the whole forum (docs/request-budget.md), so:
//  - a tab in the background doesn't ask, and catches up when it's back;
//  - the open tabs of one browser share one answer. Only its time is stored;
//    the answer itself goes from tab to tab and never leaves the device.
import { device } from "./storage.js";
import { openPeers } from "./tabs.js";

const PREFIX = "wf-poll:";
const PEER_WAIT_MS = 400;

/** When somebody signs out: the names hold member ids. */
export const forgetPolls = () => device.removeAll(PREFIX);

/**
 * key: one name per question and viewer. every: ms between asks.
 * load(): asks. apply({ ok, value }): shows an answer, ours or another tab's.
 * first: an answer the caller already has. paused(): true skips a turn.
 */
export function startPoll({ key, every, load, apply, first, paused = () => false }) {
  const name = PREFIX + key;
  // Sharing needs the browser's locks; without them every tab asks for itself.
  const peers = navigator.locks ? openPeers(name) : null;
  let answeredAt = -Infinity;
  let answer = null;
  let timer = null;
  let asking = false;
  let stopped = false;

  const readTime = () => { answeredAt = Math.max(answeredAt, Number(device.get(name)) || -Infinity); };
  const isDue = () => Date.now() - answeredAt >= every;
  const wait = (ms = answeredAt + every - Date.now()) => {
    clearTimeout(timer);
    if (!stopped && !document.hidden) timer = setTimeout(ask, Math.max(0, ms));
  };
  const share = (at, result) => {
    answeredAt = Math.max(answeredAt, at);
    answer = result;
    device.set(name, String(answeredAt));
    peers?.postMessage({ at, result });
  };
  const askNow = async () => {
    const at = Date.now();
    const result = await load().then((value) => ({ ok: true, value }), () => ({ ok: false }));
    if (stopped) return;
    share(at, result);
    apply(result);
  };

  async function ask() {
    if (asking || stopped || document.hidden) return;
    if (paused()) {
      wait(every);
      return;
    }
    asking = true;
    try {
      if (!peers) await askNow();
      else {
        // The tabs take turns; the second one finds a fresh time and skips.
        // A tab nobody answered yet asks for itself.
        await navigator.locks.request(name, async () => {
          readTime();
          if (isDue() || !answer) await askNow();
        });
      }
    } catch (error) {
      console.warn(`Poll ${key}:`, error);
    } finally {
      asking = false;
      wait();
    }
  }

  if (peers) {
    peers.onmessage = ({ data }) => {
      if (data === "answer?") {
        if (answer) peers.postMessage({ at: answeredAt, result: answer });
        return;
      }
      if (typeof data?.at !== "number" || !data.result || data.at < answeredAt) return;
      answeredAt = data.at;
      answer = data.result;
      apply(answer);
      wait();
    };
  }
  const onVisibility = () => wait();
  document.addEventListener("visibilitychange", onVisibility);

  readTime();
  if (first !== undefined) {
    share(Date.now(), { ok: true, value: first });
    wait();
  } else if (peers && !isDue()) {
    // Another tab asked a moment ago. It gets a moment to pass the answer on.
    peers.postMessage("answer?");
    wait(PEER_WAIT_MS);
  } else ask();

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      peers?.close();
    },
  };
}
