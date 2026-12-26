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

// The approved community emoji (name -> picture URL), with no imports so
// markdown can use it in the browser and in the Worker alike (in the Worker
// the map is simply empty). community-emoji.ts fills it.
export interface CommunityEmoji { name: string; url: string }

let known = new Map<string, string>();
const listeners = new Set<() => void>();

/** The picture for a community :name:, or null (markdown leaves the text). */
export const communityEmojiSrc = (name: string): string | null => known.get(name) ?? null;

/** Approved community emoji as a sorted list (the picker's group). */
export const communityEmojiList = (): CommunityEmoji[] =>
  [...known].map(([name, url]) => ({ name, url })).sort((a, b) => a.name.localeCompare(b.name));

/** Called when the approved set changes, so open pages can repaint. */
export function onCommunityEmojiChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Replaces the approved set; true when anything changed. */
export function setCommunityEmoji(list: readonly CommunityEmoji[]): boolean {
  const next = new Map(list.map((entry) => [entry.name, entry.url]));
  const changed = next.size !== known.size || [...next].some(([name, url]) => known.get(name) !== url);
  known = next;
  if (changed) for (const listener of listeners) listener();
  return changed;
}
