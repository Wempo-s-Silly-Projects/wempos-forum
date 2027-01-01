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

// What a visitor of an Invision forum could read. Not public source, so this
// follows its own documents and open converters:
//   3.x and up keep a row per forum in the permission index: perm_view (see
//   the forum), perm_2 (read topics), perm_6 (download files), each "*" or a
//   list. (https://invisioncommunity.com/news/invision-community/2562-ipboard-3-global-permissions
//   and MyBB Merge System, boards/ipb3 and ipb4 forumperms.php,
//   https://github.com/mybb/merge-system, read 2026-12-31)
//   In 3.x that list names permission masks and the guest group's g_perm_id
//   says which it has; since 4.0 it names groups.
//   2.x keeps the same lists of masks in the forum's own row, serialized in
//   permission_array (read_perms, show_perms, download_perms), older ones as
//   columns. None of the converters reads these, so this part still has to be
//   held against a real 2.x backup.
//   4 and up can also close the whole forums app to a group, in a "module" row
//   (https://invisioncommunity.com/docs/89_security-rules/member-permissions-r157,
//   read 2026-12-31).
// Anything a backup doesn't say counts as "no". So does a forum under one
// that guests couldn't see.
import { num, str } from "./common.js";

export const INVISION_PERMISSION_TABLES = { v2: ["groups"], v3: ["groups", "permission_index"], now: ["core_groups", "core_permission_index"] };
/** conf_global.php can name another group, but a backup doesn't have it. */
const GUEST_GROUP = "2";

/** Who may read what stands in these. Every open converter reads the delete
 *  times of 3.x and the one of a post in 4.x (WoltLab's IPB3xExporter.class.php
 *  and IPB4xExporter.class.php, https://github.com/WoltLab/com.woltlab.wcf.exporter;
 *  https://github.com/jahan-ggn/Invision-V4-Migration/blob/main/ipboard4.rb;
 *  read 2026-12-31). No public source says in which 2.x or 3.x they came, so a
 *  version without them is refused as well. A group's g_other_topics is gone
 *  from 4.x (all columns of a 4.7: https://ipbmafia.ru/topic/23277-videos/page/2/,
 *  read 2026-12-31), where only the forum's can_view_others says it. */
const FORUM = ["password", "min_posts_view", "can_view_others"];
const [IN_BIN, POST_IN_BIN] = ["tdelete_time", "pdelete_time"];
export function invisionColumns({ groups, forums, topics, posts }, era, hasDeleteTimes) {
  const { v2, v3, now } = INVISION_PERMISSION_TABLES;
  const index = era === v3 ? "permission_index" : "core_permission_index";
  const settings = era === v3 || era === now ? "core_sys_conf_settings" : "conf_settings";
  const isTimed = era === v3 || hasDeleteTimes;
  return {
    first: {
      have: { [forums]: FORUM, [topics]: ["approved", ...(isTimed && era !== now ? [IN_BIN] : [])], [settings]: ["conf_value"] },
      filled: {
        [groups]: ["g_id", "g_view_board", ...(era === now ? [] : ["g_other_topics", "g_perm_id"])], [forums]: ["id", "parent_id"], [topics]: ["tid", "forum_id"], [settings]: ["conf_key"],
        ...(era === v2 ? {} : { [index]: ["app", "perm_type", "perm_type_id"], core_modules: ["sys_module_id", "sys_module_application", "sys_module_key"] }),
      },
    },
    posts: { have: { [posts]: ["queued", ...(isTimed || era === now ? [POST_IN_BIN] : [])], forums_archive_posts: ["archive_queued"] } },
  };
}

const items = (list) => str(list).split(",").map((s) => s.trim()).filter(Boolean);
/** The serialized list called `name`: s:10:"read_perms";s:3:"2,4"; */
function fromArray(serialized, name) {
  return new RegExp(`"${name}";(?:s:\\d+:"([^"]*)"|N;|i:(\\d+);)`).exec(serialized)?.slice(1).find((s) => s !== undefined);
}

export class InvisionGuest {
  settings;
  forums;
  /** One of INVISION_PERMISSION_TABLES. */
  era = INVISION_PERMISSION_TABLES.v2;
  groups = new Map();
  index = new Map();
  modules = new Set();
  moduleRows = new Map();
  constructor(settings, forums) {
    this.settings = settings;
    this.forums = forums;
  }

  addGroup(row) {
    this.groups.set(str(row.g_id), { masks: items(row.g_perm_id), mayLook: num(row.g_view_board) !== 0, others: row.g_other_topics === undefined || num(row.g_other_topics) !== 0 });
  }

  addPermission(row) {
    const [app, type, id] = [str(row.app), str(row.perm_type), str(row.perm_type_id)];
    if (app === "forums" && type === "forum") this.index.set(id, { show: str(row.perm_view), read: str(row.perm_2), download: str(row.perm_6) });
    if (app === "core" && type === "module") this.moduleRows.set(id, str(row.perm_view));
  }

  addModule(row) {
    if (str(row.sys_module_application) === "forums" && str(row.sys_module_key) === "forums" && str(row.sys_module_area ?? "front") !== "admin") this.modules.add(str(row.sys_module_id));
  }

  /** What a forum's own row says; kept small, as the row holds much more. */
  forum(row) {
    const array = str(row.permission_array);
    const list = (name) => fromArray(array, name) ?? row[name];
    return {
      show: list("show_perms"), read: list("read_perms"), download: list("download_perms"), password: str(row.password),
      freeGroups: items(row.password_override), others: num(row.can_view_others) !== 0,
      // No number: nobody knows how many posts it took.
      minPosts: row.min_posts_view === null ? Infinity : num(row.min_posts_view),
    };
  }

  get id() {
    const named = this.settings.get("guest_group") ?? "";
    return /^\d+$/.test(named) && named !== "0" ? named : GUEST_GROUP;
  }

  matches(list) {
    const allowed = items(list);
    if (allowed.includes("*")) return true;
    const mine = this.era === INVISION_PERMISSION_TABLES.now ? [this.id] : this.groups.get(this.id)?.masks ?? [];
    return mine.some((mask) => allowed.includes(mask));
  }

  rights(id) {
    return this.era === INVISION_PERMISSION_TABLES.v2 ? this.forums.get(id)?.row : this.index.get(id);
  }

  /** Could a visitor open anything at all? */
  isIn() {
    const group = this.groups.get(this.id);
    if (!group?.mayLook || !group.others || num(this.settings.get("force_login")) !== 0) return false;
    return ![...this.modules].some((id) => this.moduleRows.has(id) && !this.matches(this.moduleRows.get(id)));
  }

  canRead(id, asParent) {
    const forum = this.forums.get(id)?.row;
    const rights = this.rights(id);
    if (!forum || !rights || !this.isIn()) return false;
    // 2.0 had no list of its own for seeing a forum.
    const show = rights.show ?? (this.era === INVISION_PERMISSION_TABLES.v2 ? rights.read : undefined);
    if (!this.matches(show)) return false;
    if (asParent) return true;
    return this.matches(rights.read) && forum.others && forum.minPosts <= 0 && (forum.password === "" || forum.freeGroups.includes(this.id));
  }

  /** 2.0 and 2.1 let whoever could read a topic have its files. */
  canDownload(id) {
    const rights = this.rights(id);
    return rights !== undefined && this.matches(rights.download ?? (this.era === INVISION_PERMISSION_TABLES.v2 ? rights.read : undefined));
  }
}
