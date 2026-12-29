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

// Who's online: a card everybody gets on every page.
import { onLive } from "../core/live.js";
import { device } from "../core/storage.js";

// The forum had a chat once. What it kept in this browser per member goes too.
const OLD_CHAT = ["forum-chat-pins", "forum-chat-mutes"];

// The greeting of the live connection brings the roster, maybe before the card is here.
let roster = null;
let card = null;

export default {
  modules: [],
  onStart() {
    onLive("roster", ({ online }) => {
      roster = online;
      card?.showRoster(online);
    });
  },
  async onSession(user) {
    card ??= await import("./who-online.js");
    await card.watchRoster(user, () => roster);
  },
  onSignOut() {
    for (const kept of OLD_CHAT) device.removeAll(kept);
  },
};
