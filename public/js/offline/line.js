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
// The buttons on what waits to go out: the same in the forum (sync.js) and on
// the offline page (reader.js).
import { t } from "../core/i18n.js";
import { reword, throwAway, tryAgain, writeDown } from "../core/outbox.js";

/** redraw() after each change; dropped(count) when a member threw some away. */
export function lineActions({ redraw, dropped = () => {}, failed }) {
  const doing = (work) => async (...details) => {
    try {
      await work(...details);
    } catch {
      failed(t("offline.notKept"));
    }
    await redraw();
  };
  return {
    discard: doing(async (item) => { if (globalThis.confirm(t("offline.discardConfirm"))) dropped(await throwAway(item.key)); }),
    retry: doing(({ key }) => tryAgain(key)),
    force: doing(({ key }) => tryAgain(key, { isOver: true })),
    reword: doing(({ key }, words) => reword(key, words)),
    reply: doing(({ key, threadId }, words) => writeDown({ kind: "reply", target: key, threadId: threadId ?? null, body: words, gifs: [] })),
  };
}
