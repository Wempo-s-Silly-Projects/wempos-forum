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

// What the AI does once a member's words are stored: answer when it was
// tagged, and look whether staff should see them. All of it runs after the
// reply has gone out, so nobody waits for a model and none of it can fail a
// write. Every part checks its own switches; without Workers AI none run.
import { inBackground } from "../core/background.js";
import { HttpError } from "../core/errors.js";
import { answerUnderPost } from "../wemposclaude.js";
import { BOTS, WEMPOSCLAUDE, isTagged } from "./bots.js";
import { sortNew } from "./clef-sorter.js";
import { answerInConversation, isConversation } from "./mention-replies.js";
import { hasAi } from "./model.js";
import { reviewEdited, reviewNew } from "./post-review.js";
import { isAiResting } from "./quota.js";
import { botsStayQuietFor } from "./regions.js";

// Resting, or refused by a lock or slow mode: how it's meant to go, not an error.
const run = (ctx, label, work) => inBackground(ctx, label, () => work().catch((error) => {
  if (!isAiResting(error) && !(error instanceof HttpError)) throw error;
}));

function answerTags(env, request, ctx, message) {
  if (botsStayQuietFor(request)) return;
  if (isConversation(message.kind)) {
    const tagged = BOTS.filter((bot) => isTagged(bot, message.body));
    // One after the other, so their answers always come in the same order.
    tagged.reduce((earlier, bot) => run(ctx, "an AI answer in a conversation", async () => {
      await earlier;
      await answerInConversation(env, request, bot, message);
    }), null);
  } else if (isTagged(WEMPOSCLAUDE, message.body)) {
    run(ctx, "an AI answer under a post", () => answerUnderPost(env, request, ctx, message.id));
  }
}

/** For { kind: "post" | "chat" | "dm" | "group_dm", id, body }. Private messages are only read when they tag a bot. */
export function aiAfterWrite(env, request, ctx, message) {
  if (!hasAi(env)) return;
  answerTags(env, request, ctx, message);
  if (message.kind !== "post" && message.kind !== "chat") return;
  run(ctx, "an AI review", () => reviewNew(env, request, message));
  run(ctx, "sorting a new message", () => sortNew(env, request, message));
}

/** For a post whose text changed: { id, editorId }. */
export function aiAfterEdit(env, request, ctx, post) {
  if (hasAi(env)) run(ctx, "an AI review of an edit", () => reviewEdited(env, request, post));
}
