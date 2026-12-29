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

// Features go, and what they saved stays in the database. No page may trip
// over that: beta and the live site both have such rows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { ANN, NOW, forum } from "./helpers/forum.js";

const EVERYBODY = ["session", "site", "posts", "posts/1", "users/Ann", "version"];
const ANNS = ["me/export", "me/notifications", "me/notification-prefs", "me/facts"];
const OWNERS = ["admin/settings", "admin/modules", "admin/filter", "admin/client-errors"];

async function answers(place) {
  const ask = async (who, paths) => Promise.all(paths.map(async (path) => [path, (await place[who](path)).status]));
  return { guest: await ask("guest", EVERYBODY), ann: await ask("ann", [...EVERYBODY, ...ANNS]), owner: await ask("owner", OWNERS) };
}

test("rows of features that are gone change no answer", async () => {
  const place = await forum();
  place.post(1, ANN);
  const before = await answers(place);
  assert.ok(Object.values(before).flat().every(([, status]) => status === 200), JSON.stringify(before));

  const { run } = place;
  // The first is on both sites; the second stands for whatever goes next.
  for (const [key, value] of [["setting.get_a_room_threshold", "20"], ["setting.nobody_knows_this", "\"x\""], ["setting.", "1"]]) {
    run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1)", key, value);
  }
  for (const id of ["chat", "wempogpt", "nobody-knows-this"]) run("INSERT INTO instance_modules (id, enabled, updated_at) VALUES (?, 1, 1)", id);
  run("INSERT INTO notification_prefs (user_id, muted, updated_at) VALUES (?, 'chat_mention,reply', 1)", ANN);
  run("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) VALUES (?, NULL, NULL, ?, 'mentioned you in chat')", ANN, NOW);
  forgetOwnerConfig();

  assert.deepEqual(await answers(place), before);
  assert.deepEqual((await place.ann("me/notification-prefs")).body.muted, ["reply"]);
  const settings = (await place.owner("admin/settings")).body;
  assert.ok(!JSON.stringify(settings).includes("get_a_room"));
});
