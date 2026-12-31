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

// Writing: the composer, replies, edits, polls and drafts.
import { on } from "../core/bus.js";
import { moduleOn } from "../core/site.js";
import { state } from "../core/state.js";
import { device } from "../core/storage.js";

// A post with a lone link in it; link-preview.js looks closer.
const LONE_LINK = '.post-card p.post-body > a[href^="https:"]:only-child';

async function offerPreviews(root) {
  if (!state.user || !moduleOn("link-previews") || !root.querySelector(LONE_LINK)) return;
  const { addPreviewButtons } = await import("./link-preview.js");
  addPreviewButtons(root);
}

// What other areas ask for, with something to put it in.
const PLACES = { "shared-drafts": async (box) => (await import("./shared-drafts.js")).fillSharedDrafts(box) };

const sending = () => import("./send.js");
const editing = () => import("./edit.js");

export default {
  modules: [
    [sending, { forms: ["post-create", "reply"] }],
    [editing, { actions: ["edit-post", "cancel-edit"], forms: ["post-edit"] }],
    [() => import("./quotes.js"), { actions: ["quote"] }],
    [() => import("./pictures.js"), { actions: ["composer-attach", "remove-composer-file", "attach-pending-files", "dismiss-pending-files", "remove-gif"] }],
    [() => import("./gallery.js"), { actions: ["open-gif-picker", "confirm-gif-picker", "cancel-gif-picker", "choose-gif-upload"] }],
    [() => import("./poll.js"), { actions: ["open-poll-dialog", "cancel-poll-dialog"], forms: ["poll-dialog"] }],
  ],
  onStart() {
    // The line may be gone by the time they press Send or change something.
    on("post-opened", () => { if (state.user) for (const part of [sending, editing]) part().catch(() => {}); });
    on("cards-drawn", offerPreviews);
    on("mentions", async (field) => (await import("./mentions.js")).attachMentions(field));
    on("place", (name, box) => (Object.hasOwn(PLACES, name) ? PLACES[name](box) : null));
  },
  afterPage: offerPreviews,
  async onSignOut() {
    for (const name of ["emoji-picker.recent", "emoji-picker.tone"]) device.remove(name);
    device.removeAll("forum-gallery-recents:");
    await (await import("./draft-store.js")).forgetAllDrafts();
  },
};
