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

// Heat colours (Discourse-parity A19): topic_views_heat_* for the view chip
// and topic_post_like_heat_* (likes per post in the thread) for the like
// count. A threshold of 0 is off, and all six start at 0, so cards look the
// same until staff set them. Pure: the caller passes the thresholds in.
import { siteSetting } from "./site-settings.js";

const LEVELS = ["low", "medium", "high"]         ;
                                                     
                                                                

// heatLevel(5, [1, 0, 4]) -> "high". The highest level whose threshold is
// on (> 0) and reached wins; "" when none is.
export function heatLevel(value         , thresholds                   )            {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  let level            = "";
  thresholds.forEach((threshold, index) => {
    if (threshold > 0 && number >= threshold) level = LEVELS[index] ?? "";
  });
  return level;
}

const read = (prefix            , doc                      )           =>
  LEVELS.map((level) => siteSetting(`${prefix}${level}`         , doc));

export function viewHeat(viewCount         , doc                       = globalThis.document)            {
  return heatLevel(viewCount, read("topic_views_heat_", doc));
}

// Likes per post: the root's likes over the thread's posts (root + replies).
export function likeHeat(likeCount         , replyCount         , doc                       = globalThis.document)            {
  const posts = 1 + Math.max(0, Number(replyCount) || 0);
  return heatLevel((Number(likeCount) || 0) / posts, read("topic_post_like_heat_", doc));
}

export function applyHeat(element         , level        )       {
  if (level) element.classList.add("heat-" + level);
}
