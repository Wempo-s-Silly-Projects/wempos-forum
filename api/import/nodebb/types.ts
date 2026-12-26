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

// The slices of NodeBB's read API objects the importer uses.
// Source: NodeBB public/openapi/components/schemas/{CategoryObject,
// TopicObject,PostObject,Pagination}.yaml (read 2026-12-26). Every field is
// optional where NodeBB may leave it out, so an odd object degrades to
// "missing", never a crash. NodeBB sends booleans as 0/1 in places.

export type Flag = boolean | number | null | undefined;

export interface NbConfig {
  siteTitle?: string;
  topicsPerPage?: number;
  postsPerPage?: number;
}

export interface NbCategory {
  cid: number;
  name?: string;
  slug?: string;
  parentCid?: number;
  /** Non-empty for a category that's only a link elsewhere. */
  link?: string;
  disabled?: Flag;
  topic_count?: number;
  post_count?: number;
  totalPostCount?: number;
  children?: NbCategory[];
}

export interface NbUser {
  uid?: number;
  username?: string;
  displayname?: string;
  userslug?: string;
}

export interface NbTopic {
  tid: number;
  cid?: number;
  uid?: number;
  title?: string;
  /** "12/my-topic". */
  slug?: string;
  mainPid?: number;
  postcount?: number;
  deleted?: Flag;
  scheduled?: Flag;
  pinned?: Flag;
  user?: NbUser;
}

export interface NbPagination {
  currentPage?: number;
  pageCount?: number;
}

export interface NbCategoryPage {
  cid?: number;
  name?: string;
  topics?: NbTopic[];
  pagination?: NbPagination;
  privileges?: Record<string, unknown>;
}

export interface NbPost {
  pid: number;
  tid?: number;
  uid?: number;
  /** Rendered HTML. */
  content?: string;
  /** Unix milliseconds. */
  timestamp?: number;
  /** Unix milliseconds, 0 = never edited. */
  edited?: number;
  deleted?: Flag;
  upvotes?: number;
  /** The post this one replies to. */
  toPid?: number | string | null;
  index?: number;
  user?: NbUser;
}

export interface NbTopicPage extends NbTopic {
  posts?: NbPost[];
  pagination?: NbPagination;
}

export function isOn(flag: Flag): boolean {
  return flag === true || (typeof flag === 'number' && flag !== 0);
}

/** "12/my-topic" -> "my-topic" (empty when there's no text part). */
export function slugText(slug: string | undefined): string {
  const s = slug ?? '';
  const i = s.indexOf('/');
  return i === -1 ? '' : s.slice(i + 1);
}
