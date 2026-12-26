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

// What the checks share: the site, what earlier checks learned (a real thread
// to open, the home page's HTML), and the shape of a check.
import { NotChecked, SmokeFailure, type Client } from "./http.ts";
import type { Post, Stamp } from "./judge.ts";
import type { SmokeTarget } from "../types.ts";

export interface Context {
  readonly client: Client;
  readonly target: SmokeTarget;
  // Different on every run: goes into cursors, so an answer cached for
  // visitors of the old version can't stand in for the new one.
  readonly salt: number;
  // Found along the way; a check that needs one that is missing fails.
  homeHtml?: string;
  // The whole build stamp, "<version>@<commit>", as /api/version gives it.
  build?: string;
  threads: readonly Post[];
  // Beta, and two answers agree that it has no threads.
  empty?: boolean;
}

export const stampOf = ({ target, build }: Context): Stamp => ({ commit: target.commit, build });

export interface Check {
  readonly name: string;
  // Also part of the "light" smoke.
  readonly light?: true;
  // Resolves to a detail that is safe to print; throws when it isn't ok.
  readonly run: (context: Context) => Promise<string>;
}

// The thread the later checks open: the last one with replies. The feed is
// newest first, so the last is the least likely to sit in a cache.
export function thread(context: Context): Post {
  if (context.empty) throw new NotChecked("not checked: this forum is empty");
  const found = context.threads.findLast((post) => post.replyCount > 0) ?? context.threads.at(-1);
  if (!found) throw new SmokeFailure("not checked: no thread was found on the feed");
  return found;
}
