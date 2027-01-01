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

// Saved pages, all the way into the forum: read them, ask the owner what the
// pages can't say, pack what may come, send it and open it. The packing and
// sending are the same as for a backup (../upload-run.js).
import { readForum } from "../pack-forum.js";
import { sendForum } from "../upload-run.js";
import { coverage, decide, rescuedBatches, surveyPages } from "./assemble.js";
import { openSaved, openSavedMedia, savedMediaIn } from "./sources.js";

/** Nothing in there looked like a forum. */
export class NoForumError extends Error {
  code = "no_forum_pages";
}

/** The files a person picked, as `open`. */
export const pagesOf = (files) => () => openSaved(files);

/** The pictures among those files, as `request.media`. */
export const mediaOf = (files) => ({ look: () => savedMediaIn(files), open: (wanted) => openSavedMedia(files, wanted) });

/** The saved pictures the way a backup's files come. */
async function* pictureFiles(media, wanted) {
  for await (const { url, bytes } of media.open(wanted)) yield { name: url, size: bytes.length, body: [bytes] };
}

/** Several files are one import: their sizes together tell it from another. */
export const sizeOf = (files) => [...files].reduce((sum, { size }) => sum + size, 0);

/**
 * `open()` gives the pages, from the first one each time: { url, html, at }.
 * `request` is { communityName, oldSiteUrl, consent, fileBytes, packedId?,
 * answers?, media?, choose(found), approve(summary) }. `media` is mediaOf() of
 * the same files; without it every picture is fetched from its old address.
 *
 * choose() gets coverage() after the first look: what comes, what doesn't,
 * `ask` (boards no page shows were open to visitors) and `datesNoZone`. It
 * answers { openBoards, closedBoards, leaveOut: { members, names, posts },
 * keepTakenDown, zone }, or null to stop. Nothing has been sent by then.
 * Answers what sendForum answers with `found` next to it, or null.
 */
export async function runRescue(open, request, io, onProgress = () => {}) {
  const all = await surveyPages(open, { ...request.answers, onProgress });
  const first = coverage(all);
  if (first.topicPages === 0) throw new NoForumError("no forum pages in there");
  const answers = await request.choose(first);
  if (!answers) return null;
  const found = decide(all, answers);
  const { media } = request;
  const wanted = new Set();
  const hasFile = media ? await media.look() : null;
  const takeFile = (url) => Boolean(hasFile?.(url) && wanted.add(url));
  const forum = await readForum(rescuedBatches(open, all, { ...answers, onProgress, takeFile }));
  const entries = wanted.size > 0 ? () => pictureFiles(media, wanted) : undefined;
  const sent = await sendForum(forum, { ...request, source: "pages", engine: all.engine }, io, onProgress, entries);
  return { ...sent, found };
}
