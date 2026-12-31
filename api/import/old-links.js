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

// Links to the old forum that still work. An address that is no page here may
// be one of the old forum's, and then it leads to the topic or reply it became.
// The rules in shared/old-paths.js read the old id out of the address, and one query looks it up
// in what the import kept anyway. (A row for every old address would cost a big
// forum weeks of the free plan's writes.)
//
// For this the old address has to lead here: the owner adds the old domain to
// the forum's Worker in Cloudflare, under Settings, Domains & Routes. A forum
// that lived in a folder needs nothing more, the first few folders are tried off
// too. Links to discord.com can't be caught, only the ones in imported posts.
//
// Somebody who can't see the post gets the plain 404.
import { isXenforoPostPath, parseOldPath, wholePaths } from "../../public/js/shared/old-paths.js";
import { db } from "../core/db.js";
import { viewableBySql } from "../core/visibility.js";
import { packedLinkTarget } from "../packed/links.js";

// Best guess first, newest import first. Every step goes by a primary key.
// CROSS JOIN keeps SQLite in that order. Left alone it reads every post, for
// every page that isn't found. Who may see the post is asked in the same go, so
// one they can't see takes no more work than an address that leads nowhere.
const LOOKUP = `WITH guess AS (
  SELECT CAST(key AS INTEGER) AS n, json_extract(value, '$.source') AS source, json_extract(value, '$.kind') AS kind, json_extract(value, '$.id') AS id FROM json_each(?)
), hit AS (
  SELECT g.n, j.id AS job, ip.post_id, ip.root_post_id FROM guess g CROSS JOIN import_jobs j ON j.source = g.source AND j.status = 'done'
    CROSS JOIN import_posts ip ON ip.job_id = j.id AND ip.source_id = g.id WHERE g.kind = 'post'
  UNION ALL
  SELECT g.n, j.id AS job, it.root_post_id, it.root_post_id FROM guess g CROSS JOIN import_jobs j ON j.source = g.source AND j.status = 'done'
    CROSS JOIN import_topics it ON it.job_id = j.id AND it.source_topic_id = g.id WHERE g.kind = 'topic'
) SELECT p.id, hit.root_post_id FROM hit CROSS JOIN posts p ON p.id = hit.post_id WHERE`;

const whereIs = (rootId, id) => (rootId === id ? `/posts/${rootId}` : `/posts/${rootId}#reply-${id}`);

/** Where an old address leads this viewer now: "/posts/<topic>", with "#reply-<id>" for a reply. Or null. */
export async function oldLinkLocation(env, url, viewer) {
  const guesses = [...parseOldPath(url.pathname, url.search), ...(isXenforoPostPath(url.pathname) ? [] : wholePaths(url.pathname, url.search))];
  if (!guesses.length) return null;
  const viewable = viewableBySql("p", viewer);
  const post = await db(env).prepare(`${LOOKUP} ${viewable.sql} ORDER BY hit.n, hit.job DESC LIMIT 1`).bind(JSON.stringify(guesses), ...viewable.binds).first();
  if (post) return whereIs(Number(post.root_post_id), Number(post.id));
  const packed = await packedLinkTarget(env, guesses, viewer);
  return packed && whereIs(packed.root, packed.id);
}
