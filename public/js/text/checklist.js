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

// Ticking the boxes of your own post. A tick saves the whole text, like an
// edit does, so the same checks and history apply.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { t } from "../core/i18n.js";
import { checklistMarks, tick } from "./markup.js";

/** boxes: [{ box, mark }] as they were drawn. Tells everyone "post-text" (id, new text) after a tick. */
export function letTick(boxes, { postId, body }) {
  // Something odd in the text: better no ticking than the wrong box.
  if (checklistMarks(body).length !== boxes.length) return;
  let text = body;
  const setBusy = (busy) => { for (const { box, mark } of boxes) box.disabled = busy || mark === "X"; };
  boxes.forEach(({ box, mark }, index) => {
    if (mark === "X") return;
    box.addEventListener("change", async () => {
      const done = box.checked;
      const next = tick(text, index, done);
      if (next === null) {
        box.checked = !done;
        return;
      }
      setBusy(true);
      try {
        await api(`/api/posts/${Number(postId)}`, { method: "PATCH", body: { body: next } });
        text = next;
        box.setAttribute("aria-label", t(done ? "markup.checkDone" : "markup.checkTodo"));
        emit("post-text", postId, text);
      } catch {
        box.checked = !done;
      } finally {
        setBusy(false);
        box.focus();
      }
    });
  });
  setBusy(false);
}
