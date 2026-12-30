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

// Bringing in a scanned Discord server: every channel and thread of the plan,
// a page of messages at a time, oldest first. The cursor only moves past a page
// that was handed over, so a broken tick reads that page again. (Messages that
// are in already are left alone.)
import { writeTick } from "../drain.js";
import { rewriteKnownLinks } from "../links.js";
import { emptyBatch, listOf, readPages } from "../source.js";
import { handOver, readResult } from "../hand-over.js";
import { effectOfRefusal } from "./client.js";
import { convertPage } from "./convert.js";
import { newestId, PAGE_SIZE, unlessGone } from "./scan.js";

export const newImportCursor = () => ({ started: false, unitIndex: 0, after: "0", open: null, done: false });

function contextOf(tick, plan, unit, optedOut) {
  const place = plan.places.find(({ sourceId }) => sourceId === unit.placeId);
  return {
    guildId: plan.guildId, placeId: unit.placeId, placeName: unit.isThread ? `${place?.name ?? unit.placeId} / ${unit.name}` : unit.name,
    users: tick.names, roles: plan.roleNames, channels: plan.channelNames, optedOut, optOutPolicy: tick.job.settings.optOutPolicy,
  };
}

/** The owner may name people who said no. Their ids turn up with their messages. */
function noteOptedOut(messages, names, optedOut) {
  for (const { author } of messages) {
    if ([author?.username, author?.global_name].some((name) => name && names.includes(name.toLowerCase()))) optedOut.add(author.id);
  }
}

export const readDiscordTick = (tick, client) => writeTick(tick, async (state) => {
  const { settings } = tick.job;
  const { plan } = state.scan;
  const optedOut = new Set(settings.optOutIds);
  const counts = { ...state.counts };
  const hand = handOver(tick);

  const { cursor, error } = await readPages(state.importCursor, async (before) => {
    if (!before.started) {
      await hand.over({ ...emptyBatch(), places: plan.places, missing: plan.placeMissing });
      return { ...before, started: true, done: !plan.units.length };
    }
    const unit = plan.units[before.unitIndex];
    const unitIndex = before.unitIndex + 1;
    const nextUnit = { ...before, unitIndex, after: "0", open: null, done: unitIndex >= plan.units.length };
    const answer = await unlessGone(() => client.get(`/channels/${unit.id}/messages`, { limit: PAGE_SIZE, after: before.after }), null);
    if (!answer) {
      await hand.over({ ...emptyBatch(), missing: [{ kind: "place", reason: "unsupported", sourceId: unit.id, place: unit.name, detail: "deleted during import" }] });
      return nextUnit;
    }
    const messages = listOf(answer);
    noteOptedOut(messages, settings.optOutNames, optedOut);
    const { batch, open } = convertPage(messages, contextOf(tick, plan, unit, optedOut), { open: before.open, isThread: unit.isThread, isLocked: unit.isLocked, gapHours: settings.gapHours });
    const linked = await rewriteKnownLinks(tick.db, tick.job.id, batch.posts);
    counts.linksRewritten += linked.rewritten;
    await hand.over({ ...batch, posts: linked.posts });
    counts.messages += messages.length;
    return messages.length < PAGE_SIZE ? nextUnit : { ...before, after: newestId(messages, before.after), open };
  });

  const now = { ...state, importCursor: cursor, pending: hand.left, waitingForBudget: tick.budgetHit, counts };
  return readResult(now, error, effectOfRefusal, cursor.done && !hand.left ? "links" : state.phase);
});
