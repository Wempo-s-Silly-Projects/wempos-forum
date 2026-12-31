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

// The states the post list is tested and drawn in, by name. The posts are made
// up (posts.made-up.json); the app's own code turned them into this. After a
// change in clients/core: see the top of core/examples/show_posts.rs.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const { words, states } = JSON.parse(readFileSync(join(import.meta.dirname, "posts.example.json"), "utf8"));
export const STATES = Object.fromEntries(Object.entries(states).map(([name, state]) => [name, { ...state, words: { ...words[state.language], ...state.words } }]));
