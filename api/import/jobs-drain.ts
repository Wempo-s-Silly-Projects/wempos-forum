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

// One tick's write side: takes a reader batch and writes it in order
// (places, members, posts, missing) through the budgeted writer. When the
// day's row budget or the tick's request allowance runs out part way, what
// is left comes back as a Pending batch for the next tick.
import { MAX_ATTACHMENT_BYTES } from "../attachments.ts";
import { forumDb } from "../core/forum-db.ts";
import type { ImportPost, MissingItem } from "./bundle.ts";
import type { ImportBatch } from "./discord/import.ts";
import type { FetchImpl } from "./discord/client.ts";
import { lookup } from "./batch.ts";
import type { Pending, PendingStage } from "./jobs-store.ts";
import { recordMissing, writeMembers, writePlaces, writePosts, type FetchImage, type ImportEnv, type WriteResult } from "./writer.ts";

/** Free-plan Workers allow 50 subrequests per run; keep a margin. */
export const TICK_SUBREQUESTS = 45;
const IMAGE_HOSTS: ReadonlySet<string> = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

/** Shared by the Discord client and the image fetcher for one tick. */
export interface Subrequests {
  used: number;
  readonly cap: number;
}

export interface DrainContext {
  readonly env: ImportEnv;
  readonly jobId: number;
  readonly nowMs: number;
  readonly creatorId: number;
  readonly fetchImage: FetchImage;
  readonly subrequests: Subrequests;
  /** Discord user id -> forum handle; grows as members are written. */
  readonly userNames: Map<string, string>;
  /** Set when the day's row budget ran out. */
  budgetHit: boolean;
  /** Set when the tick's subrequests ran out. */
  requestsHit: boolean;
}

const NEXT: Readonly<Record<PendingStage, PendingStage | null>> = { places: "members", members: "posts", posts: "missing", missing: null };

/** Reads at most `cap` bytes (one more tells the writer it was too big). */
export async function readCapped(res: Response, cap: number): Promise<Uint8Array | null> {
  if (!res.body) return new Uint8Array(await res.arrayBuffer()).subarray(0, cap + 1);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    if (size > cap) { await reader.cancel(); break; }
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** Fetches a Discord attachment (Discord's own file hosts only). */
export function discordImageFetcher(fetchImpl: FetchImpl, subrequests: Subrequests): FetchImage {
  return async (url) => {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return null; }
    if (parsed.protocol !== "https:" || !IMAGE_HOSTS.has(parsed.hostname)) return null;
    subrequests.used += 1;
    const res = await fetchImpl(parsed.toString(), { method: "GET", redirect: "manual" });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_ATTACHMENT_BYTES) {
      await res.body?.cancel();
      return new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    }
    return readCapped(res, MAX_ATTACHMENT_BYTES);
  };
}

/** Most pictures one post can bring: it has to fit in a single tick. */
export const MAX_IMAGES_PER_POST = 40;

/** Lists the pictures past that instead of waiting for a tick with room,
 *  which would never come. */
function capImages(batch: ImportBatch): ImportBatch {
  if (!batch.posts.some((post) => (post.images?.length ?? 0) > MAX_IMAGES_PER_POST)) return batch;
  const over = batch.posts.flatMap((post) => (post.images ?? []).slice(MAX_IMAGES_PER_POST).map((image): MissingItem => ({
    kind: "image", reason: "unsupported", sourceId: image.sourceId, detail: "more than " + MAX_IMAGES_PER_POST + " pictures in one post",
  })));
  return {
    ...batch,
    posts: batch.posts.map((post) => ({ ...post, images: (post.images ?? []).slice(0, MAX_IMAGES_PER_POST) })),
    missing: [...batch.missing, ...over],
  };
}

/** How many posts from `index` fit in the subrequests left (images). */
function postsThatFit(posts: readonly ImportPost[], index: number, left: number): number {
  let end = index;
  let need = 0;
  while (end < posts.length) {
    need += (posts[end] as ImportPost).images?.length ?? 0;
    if (need > left) break;
    end += 1;
  }
  return end;
}

async function rememberNames(ctx: DrainContext, ids: readonly string[]): Promise<void> {
  const rows = await lookup<{ source_id: string; username: string }>(forumDb(ctx.env),
    "SELECT m.source_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.job_id = ? AND m.source_id IN (SELECT value FROM json_each(?))", ctx.jobId, ids);
  for (const row of rows) ctx.userNames.set(String(row.source_id), String(row.username));
}

/** Runs one stage from pending.index. Returns null when the stage finished. */
async function runStage(ctx: DrainContext, pending: Pending): Promise<Pending | null> {
  const { env, jobId, nowMs } = ctx;
  const options = { startIndex: pending.index, nowMs };
  const { batch } = pending;
  let result: WriteResult;
  let end: number | null = null;
  switch (pending.stage) {
    case "places":
      result = await writePlaces(env, jobId, batch.places, ctx.creatorId, options);
      break;
    case "members":
      result = await writeMembers(env, jobId, batch.members, options);
      if (result.done) await rememberNames(ctx, batch.members.map((member) => member.sourceId));
      break;
    case "posts": {
      end = postsThatFit(batch.posts, pending.index, ctx.subrequests.cap - ctx.subrequests.used);
      if (end === pending.index && end < batch.posts.length) { ctx.requestsHit = true; return pending; }
      result = await writePosts(env, jobId, batch.posts.slice(0, end), ctx.fetchImage, options);
      break;
    }
    case "missing":
      result = await recordMissing(env, jobId, batch.missing, options);
      break;
  }
  if (!result.done) {
    if (result.stoppedForBudget) ctx.budgetHit = true;
    return { ...pending, index: result.nextIndex };
  }
  if (end !== null && end < batch.posts.length) {
    ctx.requestsHit = true;
    return { ...pending, index: end };
  }
  return null;
}

/** Writes a pending batch as far as today allows. null = all written. */
export async function drain(ctx: DrainContext, start: Pending): Promise<Pending | null> {
  let pending: Pending | null = { ...start, batch: capImages(start.batch) };
  while (pending) {
    const left = await runStage(ctx, pending);
    if (left) return left;
    const next: PendingStage | null = NEXT[pending.stage];
    pending = next ? { batch: pending.batch, stage: next, index: 0 } : null;
  }
  return null;
}
