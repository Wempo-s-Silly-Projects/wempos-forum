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

// The flash check on the staff's side (docs/flash-check.md). This browser
// measures the pictures, one after the other: the waiting ones on the media
// page, and on this page the approved ones nobody checked yet. A picture is
// never played to check it.
import { api } from "../core/api.js";
import { el, setMessage } from "../core/dom.js";
import { measurePicture } from "../core/flash-notes.js";
import { t } from "../core/i18n.js";
import { RULE_VERSION } from "../shared/flash-rule.js";
import { actions, button, count, dateTime, empty, muted, refreshed, statusLine, whileBusy } from "./parts.js";

const CHECKS = "/api/admin/flash-checks";

const numbers = ({ general, red, share }) => t("flash.desk.numbers", { general: count(general), red: count(red), share: count(Math.round(share * 100)) });

/** Fetches the untouched bytes, measures them and tells the server. */
async function check(picture, url, signal) {
  const file = await api(`${url}${url.includes("?") ? "&" : "?"}raw=1`, { as: "blob", signal });
  const found = await measurePicture(new Uint8Array(await file.arrayBuffer()));
  await api(CHECKS, { method: "POST", body: { picture, rule: RULE_VERSION, ...found }, signal });
  return found;
}

// ---- a waiting picture ---------------------------------------------------------------

let turn = Promise.resolve();
/** One at a time: a queue can hold a hundred. */
const inTurn = (run) => {
  turn = turn.then(run, run);
  return turn;
};

/**
 * The line under a waiting picture. Until it's checked, and when it's held,
 * the server only sends its first frame; once it's fine, `images` start to move.
 */
export function flashLine(picture, url, known, images) {
  const line = el("p", { class: "flash-check-line muted", role: "status" });
  const say = (verdict) => {
    line.dataset.verdict = verdict;
    line.textContent = t(`flash.desk.${verdict}`);
  };
  if (known) {
    say(known);
    return line;
  }
  say("checking");
  inTurn(async () => {
    if (!line.isConnected) return;
    try {
      const found = await check(picture, url);
      say(found.verdict);
      if (found.verdict === "held") line.append(` ${numbers(found)}`);
      // Another address, so the browser asks again.
      if (found.verdict === "clear") for (const image of images) image.src = `${url}${url.includes("?") ? "&" : "?"}checked=1`;
    } catch {
      say("failed");
    }
  });
  return line;
}

// ---- the page ----------------------------------------------------------------------------

function checker({ left, pictures }) {
  const status = statusLine("flash-check-status");
  let stop = null;
  async function run() {
    stop = new AbortController();
    const { signal } = stop;
    toggle.textContent = t("flash.desk.stop");
    const tried = new Set();
    let [todo, done, failed] = [pictures, 0, 0];
    try {
      while (todo.length && !signal.aborted && toggle.isConnected) {
        for (const { picture, url } of todo) {
          if (signal.aborted || !toggle.isConnected) return;
          tried.add(picture);
          status.textContent = t("flash.desk.progress", { done: count(done + failed), total: count(left) });
          try {
            await check(picture, url, signal);
            done += 1;
          } catch {
            failed += 1;
          }
        }
        // The list comes in pages. One that failed is still on it.
        ({ pictures: todo } = await api(CHECKS, { signal }));
        todo = todo.filter(({ picture }) => !tried.has(picture));
      }
      await refreshed(failed ? t("flash.desk.someFailed", { n: count(failed) }) : t("flash.desk.done"));
    } catch (error) {
      if (!signal.aborted) setMessage(error.message, true);
    } finally {
      stop = null;
      toggle.textContent = t("flash.desk.start");
    }
  }
  const toggle = button(t("flash.desk.start"), "play", () => (stop ? stop.abort() : run()), "button button-primary");
  return [el("p", { text: t("flash.desk.left", { n: count(left) }) }), left > 0 && actions(toggle), status];
}

const heldCard = (row) => {
  const { picture, url, checkedAt, wrong } = row;
  const mistake = button(t("flash.desk.wrong"), "flag", () => whileBusy(mistake, async () => {
    await api(`${CHECKS}/wrong`, { method: "POST", body: { picture } });
    await refreshed(t("flash.desk.wrongSaid"));
  }));
  return el("article", { class: "attachment-card" },
    el("img", { class: "attachment-preview", src: `${url}?still=1`, alt: t("flash.desk.stillAlt"), loading: "lazy" }),
    el("p", { text: numbers(row) }), muted(dateTime(checkedAt)),
    wrong ? muted(t("flash.desk.wrongSaid")) : actions(mistake));
};

const section = (title, ...body) => el("section", { class: "desk-part" }, el("h2", { text: t(title) }), ...body);

export const flashing = {
  load: (ask) => ask(CHECKS),
  build: ({ ready, left, pictures, held, week }) => (ready ? [
    section("flash.desk.checkTitle", ...checker({ left, pictures })),
    section("flash.desk.heldTitle",
      el("p", { text: t("flash.desk.week", { held: count(week.held), wrong: count(week.wrong) }) }),
      el("div", { class: "attachment-queue" }, held.length ? held.map(heldCard) : empty("flash.desk.noneHeld"))),
  ] : [empty("flash.desk.notReady")]),
};
