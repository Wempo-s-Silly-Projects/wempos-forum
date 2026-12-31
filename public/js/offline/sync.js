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

// Keeps the saved posts in step with who's signed in. What waits to go out is
// in waiting.js, which comes after the first page is on screen.
import { setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { forgetAuthor, forgetOffline, hasWaiting, saveThread, setOwner } from "../core/offline-store.js";
import { tab } from "../core/storage.js";

const LEFT = "wempo:left-waiting";

let member; // undefined until the first answer about who's here
let isFollowed = Promise.resolve();

/** Settles once it's clear whose things these are. */
export const followed = () => isFollowed;

/** After every answer about who's signed in. */
export function follow(userId) {
  if (userId === member) return;
  member = userId;
  isFollowed = setOwner(userId);
  if (tab.get(LEFT) === null) return;
  tab.remove(LEFT);
  if (userId === null) setMessage(t("offline.staysLocked"));
}

/** Signing out. What still waits stays, locked; the next page says so. */
export async function forget() {
  if (await hasWaiting()) tab.set(LEFT, "1");
  member = undefined;
  isFollowed = forgetOffline();
  await isFollowed;
}

/** The post page keeps what it just drew. */
export async function keep(post) {
  await isFollowed;
  await saveThread(post);
}

export async function forgetTheirs(userId) {
  await isFollowed;
  await forgetAuthor(userId);
}
