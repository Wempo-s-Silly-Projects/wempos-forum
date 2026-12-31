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

// SQL for the descriptions of a post's pictures (api/picture-descriptions.js), in
// a file that imports nothing, so everything that reads posts can use it.

/** The descriptions on a post as a JSON list, for staff who read its words. `post` is that post's id in the query around it. */
export const descriptionsSql = (post) =>
  `(SELECT json_group_array(d.description) FROM attachments d WHERE d.post_id = ${post} AND d.description IS NOT NULL)`;
export const descriptionsIn = (list) => JSON.parse(list || "[]");

/** The words of a post with its descriptions under them, for whatever checks what members write. */
export const wordsSql = (post) =>
  `${post}.body || COALESCE((SELECT char(10) || group_concat(d.description, char(10)) FROM attachments d WHERE d.post_id = ${post}.id AND d.description IS NOT NULL), '')`;
