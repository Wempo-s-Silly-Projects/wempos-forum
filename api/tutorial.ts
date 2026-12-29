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

// Getting-started checklist (Discourse-parity C14; Discourse's
// discourse-narrative-bot, rebuilt for this forum with no Discourse code and,
// on purpose, NO bot): a member's own settings page ticks off five things to
// try as they do them. Nothing is posted, sent or stored; there is no bot
// account to message or impersonate (bots here stay report-only).
//   GET /api/me/tutorial  -> { steps: [{ id, done }], done, total }
// Own data only, signed in only. Every step is one indexed lookup that stops
// at the first row: idx_posts_author and idx_bookmarks_user_time cover the
// posts and bookmarks, and the profile is one users row. "Gave a like" is left
// out because reactions has no per-user index (that lookup would scan).
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead } from "./core/auth.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";

export const TUTORIAL_MODULE = "discourse-narrative-bot";
export const TUTORIAL_PATH = "/api/me/tutorial";
export const TUTORIAL_STEPS = Object.freeze(["bio", "avatar", "post", "reply", "bookmark"] as const);
export type TutorialStep = (typeof TUTORIAL_STEPS)[number];
export interface TutorialState { steps: { id: TutorialStep; done: boolean }[]; done: number; total: number }
const NO_STORE = { "Cache-Control": "no-store" };

export function tutorialState(done: Readonly<Record<TutorialStep, boolean>>): TutorialState {
  const steps = TUTORIAL_STEPS.map((id) => ({ id, done: done[id] === true }));
  return { steps, done: steps.filter((step) => step.done).length, total: steps.length };
}

export async function readTutorial(env: Env, userId: number): Promise<TutorialState> {
  const db = forumDb(env);
  const [profile, post, reply, bookmark] = await Promise.all([
    db.prepare("SELECT bio, avatar_mime FROM users WHERE id = ?").bind(userId).first<{ bio: string | null; avatar_mime: string | null }>(),
    db.prepare("SELECT 1 AS one FROM posts WHERE author_id = ? AND parent_id IS NULL AND visibility = 'public' LIMIT 1").bind(userId).first(),
    db.prepare("SELECT 1 AS one FROM posts WHERE author_id = ? AND parent_id IS NOT NULL AND visibility = 'public' LIMIT 1").bind(userId).first(),
    db.prepare("SELECT 1 AS one FROM bookmarks WHERE user_id = ? LIMIT 1").bind(userId).first(),
  ]);
  return tutorialState({
    bio: Boolean(profile?.bio && String(profile.bio).trim()),
    avatar: Boolean(profile?.avatar_mime),
    post: post !== null,
    reply: reply !== null,
    bookmark: bookmark !== null,
  });
}

export async function handleTutorialRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== TUTORIAL_PATH) return null;
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  const session = await requireSignedInRead(request, env);
  const userId = Number(session.user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "read", "tutorial:" + userId);
  return json(await readTutorial(env, userId), 200, NO_STORE);
}
