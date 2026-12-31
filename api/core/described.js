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

// SQL for the descriptions of a post's pictures (api/picture-descriptions.js) and
// the words in them (api/picture-words.js; `there` is what its withWords hands out), in
// a file that imports nothing, so everything that reads posts can use it.

/** The descriptions on a post as a JSON list, for staff who read its words. `post` is that post's id in the query around it. */
export const descriptionsSql = (post) =>
  `(SELECT json_group_array(d.description) FROM attachments d WHERE d.post_id = ${post} AND d.description IS NOT NULL)`;
export const descriptionsIn = (list) => JSON.parse(list || "[]");

/** The same for the words in a post's pictures. */
export const pictureWordsSql = (post, there) => (there
  ? `(SELECT json_group_array(w.words) FROM attachments d CROSS JOIN attachment_words w ON w.attachment_id = d.id WHERE d.post_id = ${post})`
  : "NULL");

/** The words of a post with its descriptions and the words in its pictures under them, for whatever checks what members write. */
export const wordsSql = (post, there) =>
  `${post}.body || COALESCE((SELECT char(10) || group_concat(d.description, char(10)) FROM attachments d WHERE d.post_id = ${post}.id AND d.description IS NOT NULL), '')` +
  (there ? ` || COALESCE((SELECT char(10) || group_concat(w.words, char(10)) FROM attachments d CROSS JOIN attachment_words w ON w.attachment_id = d.id WHERE d.post_id = ${post}.id), '')` : "");
