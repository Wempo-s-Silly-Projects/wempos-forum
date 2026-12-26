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

// Server-side spoiler masking: the worker uses the browser's own markdown
// core, so every output path hides exactly what the post page renders hidden.
import { maskSpoilers, maskedExcerpt } from "../../public/js/shared/markdown-core.js";

export { maskSpoilers, maskedExcerpt, SPOILER_MASK } from "../../public/js/shared/markdown-core.js";

const TITLE_CHARS = 100;

/** What a post is called where a title is needed: its first line with words on it. */
export function postTitle({ id, body }) {
  const line = maskSpoilers(body).split("\n").map((text) => text.trim()).find(Boolean);
  return line ? maskedExcerpt(line, TITLE_CHARS) : `Post #${id}`;
}
