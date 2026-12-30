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

// The states the post list is tested in. The posts are made up.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const READY = JSON.parse(readFileSync(join(import.meta.dirname, "posts.example.json"), "utf8"));
export const STATES = [
  READY,
  { ...READY, openPost: READY.posts[0].id, board: "help", loadingMore: true },
  { ...READY, posts: [], hasMore: false },
  { status: "loading", posts: [] },
  { status: "failed", message: "503: back in a bit", posts: [] },
];
