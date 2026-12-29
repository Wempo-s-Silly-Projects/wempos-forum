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

// Bringing in the topics of a scanned NodeBB forum, a page at a time, oldest
// post first. The cursor only moves past a page that was handed over.
//
// A topic starts with its first post that can come. NodeBB may show the very
// first one again on top of later pages; there it is left out.
import { emptyBatch, listOf, readPages } from "../source.js";
import { convertPost } from "./convert.js";
import { apiPath } from "./scan.js";

/** These lose one topic, not the import. */
const GONE = ["not_found", "not_allowed", "too_big"];

export const newImportCursor = () => ({ started: false, unitIndex: 0, page: 1, mainPid: null, topicStart: null, done: false });

const byAge = (one, other) => (Number(one.timestamp) || 0) - (Number(other.timestamp) || 0) || Number(one.pid) - Number(other.pid);

async function topicPage(client, unit, page) {
  try {
    return { body: await client.get(apiPath("topic", unit.tid, unit.slug), { page, sort: "oldest_to_newest" }) };
  } catch (error) {
    if (!GONE.includes(error.code)) throw error;
    return { reason: error.code === "not_allowed" ? "private_place" : "unsupported" };
  }
}

function convertTopicPage(body, { baseUrl, unit, place, before }) {
  const all = body.posts.filter((post) => ["number", "string"].includes(typeof post?.pid));
  const first = before.mainPid ?? body.mainPid ?? all[0]?.pid;
  const mainPid = first === undefined ? null : String(first);
  const posts = before.page > 1 ? all.filter(({ pid }) => String(pid) !== mainPid) : all;
  const title = typeof body.title === "string" && body.title ? body.title : unit.title;
  const batch = emptyBatch();
  const members = new Map();
  let { topicStart } = before;
  for (const raw of posts.toSorted(byAge)) {
    const { post, member, missing } = convertPost(raw, { baseUrl, unit, place, title, topicStart });
    batch.missing.push(...missing);
    if (!post) continue;
    members.set(member.sourceId, member);
    batch.posts.push(post);
    topicStart ??= post.sourceId;
  }
  return { batch: { ...batch, members: [...members.values()] }, mainPid, topicStart, count: posts.length };
}

/** Reads the topics of `plan`, and gives each page to `over`. Answers { cursor, error, read }. */
export async function readTopics(client, plan, start, over) {
  let read = 0;
  const result = await readPages(start, async (before) => {
    if (!before.started) {
      await over({ ...emptyBatch(), places: plan.places, missing: plan.placeMissing });
      return { ...before, started: true, done: !plan.units.length };
    }
    const unit = plan.units[before.unitIndex];
    const unitIndex = before.unitIndex + 1;
    const nextUnit = { ...newImportCursor(), started: true, unitIndex, done: unitIndex >= plan.units.length };
    const place = plan.places.find(({ sourceId }) => sourceId === unit.placeId)?.name ?? unit.placeId;
    const { body, reason = "unsupported" } = await topicPage(client, unit, before.page);
    // No posts, or just a text ("that moved"): the scan counted them, so say they didn't come.
    if (!listOf(body?.posts).length) {
      await over({ ...emptyBatch(), missing: [{ kind: "post", reason, sourceId: `topic:${unit.tid}`, place, detail: "topic gone during import" }] });
      return nextUnit;
    }
    const { batch, mainPid, topicStart, count } = convertTopicPage(body, { baseUrl: plan.baseUrl, unit, place, before });
    read += count;
    await over(batch);
    const isLast = before.page >= (Number(body.pagination?.pageCount) || 1);
    return isLast ? nextUnit : { ...before, page: before.page + 1, mainPid, topicStart };
  });
  return { ...result, read };
}
