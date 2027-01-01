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
// What the publisher reads from the forum's database.
import { BOARDS } from "../../public/js/shared/boards.js";
import { db, nowSeconds, rows } from "../core/db.js";
import { getSetting } from "../core/settings.js";
import { forgetOwnerConfig } from "../core/owner-config.js";
import { maintenanceScene } from "../maintenance.js";
import { listedRootIds } from "../public-posts.js";
import { MAINTENANCE_SETTING } from "../core/maintenance-state.js";
import { SITE_LOCK_SETTING, siteCanLock } from "../site-lock.js";

const MOST_CHANGES = 2_000;
const KEEP_CHANGES_SECONDS = 86_400;
const MOST_PROFILES = 2_000;
const PLAIN = Object.freeze(["/", "/feed.xml", "/sitemap.xml", "/robots.txt", "/llms.txt", "/tags", "/search", "/rules", "/about", "/terms", "/privacy", "/copyright"]);

/** Whether guests may read at all right now. Read fresh; unsure means no. */
async function isOpenForGuests(env) {
  if (env.READY_PAGES === "off") return false;
  forgetOwnerConfig();
  if (await maintenanceScene(env) || await getSetting(env, "login_required")) return false;
  const closed = await rows(db(env).prepare("SELECT key, value FROM site_settings WHERE key IN (?, ?)").bind(MAINTENANCE_SETTING, SITE_LOCK_SETTING));
  return !closed.some(({ key, value }) => (key === MAINTENANCE_SETTING ? String(value) === "1" : siteCanLock(env) && value));
}

export function forumSource(env, stamp) {
  const database = db(env);
  return {
    async news(seen) {
      const isOpen = await isOpenForGuests(env).catch(() => false);
      // One batch is one moment: the generation and the log belong together.
      const [heads, found] = await database.batch([
        database.prepare("SELECT gen, (SELECT COALESCE(MAX(id), 0) FROM page_changes) AS id FROM guest_cache_gen WHERE id = 1"),
        database.prepare(`SELECT id, kind, ref, root, word, bumps FROM page_changes WHERE id > ? ORDER BY id LIMIT ${MOST_CHANGES}`).bind(seen ?? Number.MAX_SAFE_INTEGER),
      ]);
      const head = heads.results[0];
      return { head: head ? { gen: Number(head.gen), id: Number(head.id) } : null, changes: found.results, isOpen, stamp };
    },

    /** Whether something waits that could take a file away. */
    async hasRemovals(seen) {
      return Boolean(await database.prepare("SELECT 1 FROM page_changes WHERE id > ? AND kind NOT IN ('fresh', 'presence') LIMIT 1").bind(seen ?? 0).first());
    },

    /** false once ready.js has begun to take everything away without us. */
    async isStillOurs(seen) {
      return !(await database.prepare("SELECT 1 FROM page_changes WHERE id > ? AND kind IN ('losing', 'lost') LIMIT 1").bind(seen ?? 0).first());
    },

    /** Turns a picture's hash into the pictures that have it. */
    async resolve(changes) {
      const hashes = [...new Set(changes.filter(({ kind }) => kind === "hash").map(({ word }) => word))];
      if (!hashes.length) return changes;
      const list = JSON.stringify(hashes);
      const pictures = await rows(database.prepare(
        "SELECT id AS word, post_id AS ref FROM attachments WHERE hash IN (SELECT value FROM json_each(?1)) " +
          "UNION ALL SELECT a.id, a.post_id FROM attachments a JOIN gifs g ON g.id = a.source_gif_id WHERE g.hash IN (SELECT value FROM json_each(?1)) " +
          "UNION ALL SELECT id, post_id FROM packed_pictures WHERE id IS NOT NULL AND hash IN (SELECT value FROM json_each(?1)) " +
          "UNION ALL SELECT id, NULL FROM gifs WHERE hash IN (SELECT value FROM json_each(?1)) " +
          "UNION ALL SELECT id, NULL FROM community_emoji WHERE hash IN (SELECT value FROM json_each(?1)) ",
      ).bind(list));
      const avatars = hashes.map((hash) => /^avatar:(\d+):/.exec(hash)?.[1]).filter(Boolean);
      return [
        ...changes.filter(({ kind }) => kind !== "hash"),
        ...pictures.map((row) => ({ kind: "picture", ...row })),
        ...avatars.map((id) => ({ kind: "user", ref: Number(id) })),
      ];
    },

    async addresses(most) {
      const boards = Object.keys(BOARDS);
      const [threads, members, tags] = await Promise.all([
        listedRootIds(env, most),
        rows(database.prepare("SELECT u.username FROM users u WHERE EXISTS (SELECT 1 FROM posts p WHERE p.author_id = u.id) ORDER BY u.id LIMIT ?").bind(MOST_PROFILES)),
        rows(database.prepare("SELECT slug FROM forum_tags ORDER BY id LIMIT 500")),
      ]);
      return [
        ...PLAIN, ...boards.flatMap((board) => [`/c/${board}`, `/c/${board}/feed.xml`]),
        ...threads.map((id) => `/posts/${id}`), ...tags.map(({ slug }) => `/tag/${slug}`),
        ...members.map(({ username }) => `/users/${encodeURIComponent(username)}`),
      ];
    },
  };
}

/**
 * Empties the log of what's older than a day, whether ready-made pages are on
 * or not. It can hold a deleted member's name. The newest row stays as an empty
 * one, so the publisher sees it missed nothing; one that did miss something
 * finds a gap and starts from nothing.
 */
export async function prunePageChanges(env) {
  const old = nowSeconds() - KEEP_CHANGES_SECONDS;
  await db(env).batch([
    db(env).prepare("DELETE FROM page_changes WHERE at < ? AND id < (SELECT MAX(id) FROM page_changes)").bind(old),
    db(env).prepare("UPDATE page_changes SET kind = 'all', ref = NULL, root = NULL, word = NULL WHERE at < ? AND kind <> 'lost'").bind(old),
  ]);
}
